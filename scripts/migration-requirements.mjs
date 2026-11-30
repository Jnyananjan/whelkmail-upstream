/**
 * Parse the objects a migration file creates.
 *
 * `scripts/migrate.mjs --mark-applied` uses this to check that the database
 * really contains what the migration would have created before recording it as
 * applied. Data changes (`UPDATE`, `DELETE`) cannot be verified this way and are
 * left to the operator.
 *
 * Pure on purpose: the parsing rules are unit tested without a database. It is a
 * scanner for our own migration style, not a SQL parser: comments are stripped,
 * quoted strings are not analysed.
 */
export function requirementsFromSql(text) {
  const sql = text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')

  // One pass so the requirements keep the order of the file.
  const pattern =
    /ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)|CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)|CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s+ON\s+(\w+)/gi

  const items = []
  for (const match of sql.matchAll(pattern)) {
    if (match[1]) {
      items.push({ kind: 'column', table: match[1], name: match[2] })
    } else if (match[3]) {
      items.push({ kind: 'table', name: match[3] })
    } else {
      // Unicity is part of the guarantee: a plain index with the same name is
      // not the same object.
      // The table matters too: dropping it takes the index with it.
      items.push({ kind: 'index', name: match[5], unique: Boolean(match[4]), table: match[6] })
    }
  }
  return items
}

/**
 * Whether a later migration removes the object again, given the text of every
 * migration after the one that creates it.
 *
 * Migration 009 creates `forward_rules`, and 011 drops it when forwarding moved
 * into filters (and drops and recreates `forward_log`, taking 009's indexes on
 * it). Such an object is rightly absent from a current schema, so
 * `--mark-applied` must not count it as missing. The same rule lives in
 * `server/adapters/db/migrate.ts` for SQLite.
 */
export function removedLater(item, laterTexts) {
  const dropped = new RegExp(`DROP\\s+(?:TABLE|INDEX|VIEW)\\s+(?:IF\\s+EXISTS\\s+)?${item.name}\\b`, 'i')
  const tableDropped =
    item.kind === 'index' && item.table
      ? new RegExp(`DROP\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?${item.table}\\b`, 'i')
      : null
  const columnDropped =
    item.kind === 'column'
      ? new RegExp(`ALTER\\s+TABLE\\s+${item.table}\\s+DROP\\s+COLUMN\\s+${item.name}\\b`, 'i')
      : null
  return laterTexts.some(
    (text) => dropped.test(text) || Boolean(tableDropped?.test(text)) || Boolean(columnDropped?.test(text)),
  )
}

/** Human readable form used in the error message. */
export function describeRequirement(item) {
  const kind = item.kind === 'index' ? 'index' : item.kind === 'table' ? 'table' : 'column'
  const prefix = item.kind === 'column' && item.table ? `${item.table}.` : ''
  const suffix = item.unique ? ' (unique)' : ''
  return `${kind} ${prefix}${item.name}${suffix}`
}
