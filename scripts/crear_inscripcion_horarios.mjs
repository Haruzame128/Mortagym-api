// Una inscripción = una actividad contratada (un solo período/cuota por mes),
// aunque el cliente vaya en varios horarios (ej. Musculación 3 días: Lunes 9,
// Miércoles 9 y Viernes 18). Los horarios elegidos van en inscripcion_horarios.
//
// Antes se creaba una inscripción POR HORARIO y cada una generaba su propia
// cuota y su propio cobro (3 días = 3 cobros del precio de 3 días).
//
// inscripcion.id_horario se conserva como "horario principal" (el primero)
// para no romper consultas viejas; la fuente de verdad es esta tabla.
//
// Idempotente: se puede correr más de una vez.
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
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`
      CREATE TABLE IF NOT EXISTS inscripcion_horarios (
        id_inscripto int8 NOT NULL REFERENCES inscripcion(id_inscripto) ON UPDATE CASCADE ON DELETE CASCADE,
        id_horario   int8 NOT NULL REFERENCES horarios(id_horario)      ON UPDATE CASCADE ON DELETE RESTRICT,
        PRIMARY KEY (id_inscripto, id_horario)
      )
    `)
    await client.query(`CREATE INDEX IF NOT EXISTS idx_inscripcion_horarios_horario ON inscripcion_horarios (id_horario)`)
    // Quien inserte una inscripción con id_horario (cargas por SQL, scripts de
    // migración) obtiene igual su fila en inscripcion_horarios.
    await client.query(`
      CREATE OR REPLACE FUNCTION sync_inscripcion_horario_principal() RETURNS trigger
      LANGUAGE plpgsql AS $fn$
      BEGIN
        IF NEW.id_horario IS NOT NULL THEN
          INSERT INTO inscripcion_horarios (id_inscripto, id_horario)
          VALUES (NEW.id_inscripto, NEW.id_horario) ON CONFLICT DO NOTHING;
        END IF;
        RETURN NEW;
      END $fn$
    `)
    await client.query(`DROP TRIGGER IF EXISTS trg_inscripcion_horario_principal ON inscripcion`)
    await client.query(`
      CREATE TRIGGER trg_inscripcion_horario_principal
      AFTER INSERT ON inscripcion
      FOR EACH ROW EXECUTE FUNCTION sync_inscripcion_horario_principal()
    `)
    // Inscripciones existentes con un horario: pasan a la tabla nueva.
    const { rowCount } = await client.query(`
      INSERT INTO inscripcion_horarios (id_inscripto, id_horario)
      SELECT id_inscripto, id_horario FROM inscripcion WHERE id_horario IS NOT NULL
      ON CONFLICT DO NOTHING
    `)
    await client.query('COMMIT')
    console.log(`Tabla inscripcion_horarios lista (${rowCount} horarios migrados de inscripcion.id_horario)`)
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => pool.end())
