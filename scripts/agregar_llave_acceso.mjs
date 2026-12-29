// Llavero (tarjeta de proximidad) para abrir el molinete: un código por
// cliente, único. Es distinto del PIN (pin_acceso_c), que se tipea.
// También habilita 'llave' como método en asistencia_cliente.
// Se puede correr más de una vez.
import 'dotenv/config'
import { Pool } from 'pg'

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
})

async function main() {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query(`ALTER TABLE clientes ADD COLUMN IF NOT EXISTS llave_acceso_c VARCHAR(50)`)
    const { rows: [yaUnique] } = await db.query(`
      SELECT 1 FROM pg_constraint WHERE conname = 'clientes_llave_acceso_c_unique'
    `)
    if (!yaUnique) {
      await db.query(`ALTER TABLE clientes ADD CONSTRAINT clientes_llave_acceso_c_unique UNIQUE (llave_acceso_c)`)
    }
    await db.query(`ALTER TABLE asistencia_cliente DROP CONSTRAINT IF EXISTS asistencia_cliente_metodo_check`)
    await db.query(`ALTER TABLE asistencia_cliente ADD CONSTRAINT asistencia_cliente_metodo_check CHECK (metodo IN ('huella','pin','llave'))`)
    await db.query('COMMIT')
    console.log('Listo: clientes.llave_acceso_c y método "llave" en asistencia_cliente')
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => pool.end())
