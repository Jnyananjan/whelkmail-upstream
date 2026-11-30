import { describe, expect, it } from 'vitest'
import {
  customFolderKey,
  customFolderName,
  hasControlChars,
  isFolderKey,
  isSpecialFolder,
} from '../shared/folders'
import { imapMessageId, parseImapMessageId } from '../functions/_lib/mail/ids'

describe('folder keys', () => {
  it('round-trips a custom IMAP name', () => {
    const name = 'Elaborate 2026/Orders'
    const key = customFolderKey(name)
    expect(key).toBe(`c:${encodeURIComponent(name)}`)
    expect(customFolderName(key)).toBe(name)
  })

  it('keeps aliases separate from custom folders', () => {
    expect(customFolderName('inbox')).toBeNull()
    expect(customFolderName('not-a-custom-key')).toBeNull()
    expect(isSpecialFolder('draft')).toBe(true)
    expect(isSpecialFolder(customFolderKey('draft'))).toBe(false)
  })

  it('rejects empty, oversized and control-character folders', () => {
    expect(isFolderKey('')).toBe(false)
    expect(isFolderKey('a'.repeat(513))).toBe(false)
    expect(isFolderKey('bad\nname')).toBe(false)
    expect(isFolderKey(customFolderKey('fine'))).toBe(true)
    expect(hasControlChars('fine')).toBe(false)
  })

  it('encodes a custom folder in a mirror message id', () => {
    const folder = customFolderKey('Elaborate 2026')
    expect(parseImapMessageId(imapMessageId('acc-1', folder, 42))).toEqual({
      accountId: 'acc-1',
      folder,
      uid: 42,
    })
  })
})
