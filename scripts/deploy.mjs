import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveWorkerName } from './worker-name.mjs'

let name
try {
  name = resolveWorkerName()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}

const wrangler = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js')
if (!existsSync(wrangler)) {
  console.error('Wrangler is not installed. Run npm install first.')
  process.exit(1)
}

const extraArgs = process.argv.slice(2)
const args = [
  wrangler,
  'deploy',
  ...(name ? ['--name', name] : []),
  ...extraArgs,
]
const result = spawnSync(process.execPath, args, { stdio: 'inherit' })

if (result.error) {
  console.error(result.error.message)
  process.exit(1)
}
if ((result.status ?? 1) !== 0) {
  process.exit(result.status ?? 1)
}

// Ensure D1 tables exist on fresh deployments (db/schema.sql uses IF NOT EXISTS).
if (!extraArgs.includes('--dry-run') && existsSync(join(process.cwd(), 'db', 'schema.sql'))) {
  const database = process.env.WHELKMAIL_D1_NAME ?? 'mail-client'
  const dbResult = spawnSync(
    process.execPath,
    [wrangler, 'd1', 'execute', database, '--remote', '--file=./db/schema.sql'],
    { stdio: 'inherit' },
  )
  if (dbResult.error) {
    console.error(dbResult.error.message)
    process.exit(1)
  }
  if ((dbResult.status ?? 1) !== 0) {
    process.exit(dbResult.status ?? 1)
  }
}
