// Inscripción pública (formulario por link para que las familias carguen los
// datos de chicos — ej. el ingreso del jardín).
//
// - tutor_*: adulto responsable de un cliente menor. Es quien completa el
//   formulario y quien firma la ficha en papel. Opcionales: para adultos
//   quedan en NULL.
// - origen_c: de dónde vino el alta. NULL = alta normal desde admin/recepción;
//   si vino por el link público, la etiqueta configurada en
//   INSCRIPCION_PUBLICA_ORIGEN (ej. 'jardin'), para poder filtrarlos.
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
  await pool.query(`
    ALTER TABLE clientes
      ADD COLUMN IF NOT EXISTS tutor_nombre_c     varchar(255),
      ADD COLUMN IF NOT EXISTS tutor_dni_c        int4,
      ADD COLUMN IF NOT EXISTS tutor_parentesco_c varchar(50),
      ADD COLUMN IF NOT EXISTS origen_c           varchar(30)
  `)
  console.log('Columnas tutor_nombre_c, tutor_dni_c, tutor_parentesco_c y origen_c agregadas a clientes')
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => pool.end())
