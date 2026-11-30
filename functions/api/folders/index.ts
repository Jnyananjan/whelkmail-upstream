import { z } from 'zod'
import { getAccountRow } from '../../_lib/db'
import { hasControlChars } from '../../../shared/folders'
import type { Env } from '../../_lib/env'
import { fail, json, readJson } from '../../_lib/http'
import { createMailFolder, listMailFolders } from '../../_lib/mail/imap'
import { isSchemaError, schemaOutdated } from '../../_lib/schema'

const createSchema = z.object({
  accountId: z.string().min(1),
  name: z.string().min(1).max(255),
})

const RESERVED_NAMES = new Set([
  'inbox',
  'sent',
  'sent items',
  'sent mail',
  'draft',
  'drafts',
  'spam',
  'junk',
  'trash',
])

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const accountId = new URL(context.request.url).searchParams.get('accountId')
  if (!accountId) {
    return fail('accountId is required', 400, undefined, 'invalid_request')
  }
  try {
    const account = await getAccountRow(context.env, accountId)
    if (!account) {
      return fail('Account not found', 404, undefined, 'account_not_found')
    }
    if (account.kind !== 'imap') {
      return fail(
        'Folders are only available for IMAP accounts',
        400,
        undefined,
        'folders_unsupported',
      )
    }
    return json({ folders: await listMailFolders(context.env, account) })
  } catch (error) {
    if (isSchemaError(error)) {
      return schemaOutdated(error)
    }
    const message = error instanceof Error ? error.message : 'IMAP error'
    return fail('Cannot list folders', 502, message, 'folders_failed')
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const body = await readJson<unknown>(context.request)
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return fail(
      'Invalid request',
      400,
      parsed.error.issues.map((issue) => issue.message).join('; '),
      'invalid_request',
    )
  }
  const name = parsed.data.name.trim()
  if (!name || name.length > 255 || hasControlChars(name)) {
    return fail('Invalid folder name', 400, undefined, 'folder_name_invalid')
  }
  if (RESERVED_NAMES.has(name.toLowerCase())) {
    return fail(
      'This name is reserved for a special folder',
      400,
      undefined,
      'folder_name_reserved',
    )
  }

  try {
    const account = await getAccountRow(context.env, parsed.data.accountId)
    if (!account) {
      return fail('Account not found', 404, undefined, 'account_not_found')
    }
    if (account.kind !== 'imap') {
      return fail(
        'Folders are only available for IMAP accounts',
        400,
        undefined,
        'folders_unsupported',
      )
    }
    await createMailFolder(context.env, account, name)
    return json({ ok: true, name })
  } catch (error) {
    if (isSchemaError(error)) {
      return schemaOutdated(error)
    }
    const message = error instanceof Error ? error.message : 'IMAP error'
    return fail('Cannot create folder', 502, message, 'folder_create_failed')
  }
}
