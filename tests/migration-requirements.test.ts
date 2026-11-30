import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  describeRequirement,
  removedLater,
  requirementsFromSql,
} from '../scripts/migration-requirements.mjs'

describe('migration requirements', () => {
  it('reads added columns with their table', () => {
    expect(requirementsFromSql('ALTER TABLE imap_messages ADD COLUMN thread_key TEXT;')).toEqual([
      { kind: 'column', table: 'imap_messages', name: 'thread_key' },
    ])
  })

  it('reads created tables, with or without IF NOT EXISTS', () => {
    const sql = [
      'CREATE TABLE IF NOT EXISTS storage_cleanup_log (id TEXT);',
      'CREATE TABLE plain_table (id TEXT);',
    ].join('\n')

    expect(requirementsFromSql(sql)).toEqual([
      { kind: 'table', name: 'storage_cleanup_log' },
      { kind: 'table', name: 'plain_table' },
    ])
  })

  it('reads indexes and keeps track of unicity', () => {
    const sql = [
      'CREATE INDEX IF NOT EXISTS idx_a ON t (a);',
      'CREATE UNIQUE INDEX idx_b ON t (lower(email));',
    ].join('\n')

    expect(requirementsFromSql(sql)).toEqual([
      { kind: 'index', name: 'idx_a', unique: false, table: 't' },
      { kind: 'index', name: 'idx_b', unique: true, table: 't' },
    ])
  })

  it('is case insensitive and tolerant of line breaks', () => {
    const sql = `alter table accounts
      add column sent_copy_account_id TEXT;`

    expect(requirementsFromSql(sql)).toEqual([
      { kind: 'column', table: 'accounts', name: 'sent_copy_account_id' },
    ])
  })

  it('ignores everything that is not a schema object', () => {
    const sql = [
      '-- ALTER TABLE fake ADD COLUMN nope TEXT;',
      "UPDATE accounts SET display_name = 'x';",
      "DELETE FROM message_labels WHERE label_id = 'y';",
      'ALTER TABLE accounts ADD CONSTRAINT c CHECK (1);',
    ].join('\n')

    expect(requirementsFromSql(sql)).toEqual([])
  })

  it('finds every object of a realistic migration', () => {
    const sql = `CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
    ALTER TABLE messages ADD COLUMN thread_key TEXT;
    CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages (account_id, thread_key);`

    expect(requirementsFromSql(sql).map(describeRequirement)).toEqual([
      'table schema_migrations',
      'column messages.thread_key',
      'index idx_messages_thread',
    ])
  })

  it('marks a unique requirement in the description', () => {
    expect(describeRequirement({ kind: 'index', name: 'idx_email', unique: true })).toBe(
      'index idx_email (unique)',
    )
  })

  it('keeps the table out of an index description', () => {
    expect(describeRequirement({ kind: 'index', name: 'idx_a', unique: false, table: 't' })).toBe('index idx_a')
  })
})

describe('removedLater', () => {
  const table = { kind: 'table', name: 'forward_rules' }
  const index = { kind: 'index', name: 'idx_forward_log_rule', unique: false, table: 'forward_log' }
  const column = { kind: 'column', table: 'accounts', name: 'old_flag' }

  it('finds a table, index or column a later migration drops', () => {
    expect(removedLater(table, ['DROP TABLE IF EXISTS forward_rules;'])).toBe(true)
    expect(removedLater(index, ['DROP INDEX idx_forward_log_rule;'])).toBe(true)
    expect(removedLater(column, ['ALTER TABLE accounts DROP COLUMN old_flag;'])).toBe(true)
  })

  it('counts an index as dropped with its table', () => {
    expect(removedLater(index, ['DROP TABLE IF EXISTS forward_log;\nCREATE TABLE forward_log (id TEXT);'])).toBe(true)
  })

  it("doesn't match other objects, or names that only start the same", () => {
    expect(removedLater(table, ['DROP TABLE forward_rules_old;', 'CREATE TABLE forward_rules (id TEXT);'])).toBe(false)
    expect(removedLater(column, ['ALTER TABLE accounts DROP COLUMN old_flag_2;', 'ALTER TABLE other DROP COLUMN old_flag;'])).toBe(false)
    expect(removedLater(table, [])).toBe(false)
  })

  it("skips exactly 009's objects that 011 drops, in the real migrations", () => {
    const dir = join(process.cwd(), 'db', 'migrations')
    const files = readdirSync(dir).filter((file) => file.endsWith('.sql')).sort()
    const text = (file: string) => readFileSync(join(dir, file), 'utf8')
    const at = files.findIndex((file) => file.startsWith('009_'))
    const later = files.slice(at + 1).map(text)
    const skipped = requirementsFromSql(text(files[at]))
      .filter((item) => removedLater(item, later))
      .map(describeRequirement)
    expect(skipped).toEqual([
      'table forward_rules',
      'index idx_forward_rules_account',
      'table forward_log',
      'index idx_forward_log_unique (unique)',
      'index idx_forward_log_rule',
    ])
  })
})
