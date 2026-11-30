/**
 * Folder identity shared by the API, the mirror and the UI.
 *
 * The four standard aliases keep their meaning: they are resolved to the
 * provider's real mailbox name on demand (`[Gmail]/Sent Mail`, …). Any other
 * folder is stored as `c:` plus its URL-encoded IMAP name, so a custom name can
 * never collide with an alias and survives a URL round trip unchanged.
 */
export const SPECIAL_FOLDERS = ['inbox', 'sent', 'draft', 'spam'] as const
export type SpecialFolder = (typeof SPECIAL_FOLDERS)[number]

const CUSTOM_PREFIX = 'c:'

export function isSpecialFolder(folder: string): folder is SpecialFolder {
  return (SPECIAL_FOLDERS as readonly string[]).includes(folder)
}

export function customFolderKey(name: string): string {
  return `${CUSTOM_PREFIX}${encodeURIComponent(name)}`
}

/** The IMAP mailbox name behind a custom key, or null for a standard alias. */
export function customFolderName(folder: string): string | null {
  if (!folder.startsWith(CUSTOM_PREFIX)) {
    return null
  }
  try {
    return decodeURIComponent(folder.slice(CUSTOM_PREFIX.length))
  } catch {
    return null
  }
}

/** Control characters break IMAP commands and URL paths. */
export function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) {
      return true
    }
  }
  return false
}

/** A folder identifier the API accepts: a special alias or a canonical custom key. */
export function isFolderKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
    return false
  }
  if (isSpecialFolder(value)) {
    return true
  }
  const name = customFolderName(value)
  return name !== null && name.length > 0 && !hasControlChars(name)
}
