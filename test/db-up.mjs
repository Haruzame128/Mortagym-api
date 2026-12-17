// Levanta una Postgres embebida local con el esquema de test (NUNCA toca el VPS).
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.TEST_PG_PORT || 54329)
const dataDir = path.join(dir, '.pgdata' + (process.env.TEST_PG_PORT ? '-' + PORT : ''))
export const TEST_DB = { host: '127.0.0.1', port: PORT, user: 'postgres', password: 'postgres', database: 'mortagym_test' }

export async function startTestDb({ fresh = true } = {}) {
  if (fresh) fs.rmSync(dataDir, { recursive: true, force: true })
  const server = new EmbeddedPostgres({ databaseDir: dataDir, user: TEST_DB.user, password: TEST_DB.password, port: TEST_DB.port, persistent: false })
  await server.initialise()
  await server.start()
  await server.createDatabase(TEST_DB.database)
  const c = new pg.Client(TEST_DB); await c.connect()
  await c.query(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'))
  await c.end()
  return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await startTestDb()
  console.log('READY', TEST_DB)
  process.on('SIGINT', async () => { await s.stop(); process.exit(0) })
  setInterval(() => {}, 1 << 30)
}
