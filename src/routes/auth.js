import bcrypt from 'bcrypt'
import { query } from '../config/database.js'

// ── Límite de intentos fallidos ───────────────────────────────────────
// Por IP + DNI: tras MAX_FALLOS contraseñas incorrectas en VENTANA_MS, ese
// DNI queda bloqueado desde esa IP hasta que pase la ventana (aunque después
// pongan la clave correcta). Es por DNI y no solo por IP para no bloquear a
// todo el gimnasio si comparten la misma IP pública.
const MAX_FALLOS = Number(process.env.LOGIN_MAX_FALLOS || 10)
const VENTANA_MS = Number(process.env.LOGIN_BLOQUEO_MIN || 15) * 60 * 1000
const fallos = new Map() // clave -> { n, desde }

const claveIntento = (req, dni) => `${req.ip}|${dni}`
const bloqueado = (clave) => {
  const f = fallos.get(clave)
  if (!f) return false
  if (Date.now() - f.desde > VENTANA_MS) { fallos.delete(clave); return false }
  return f.n >= MAX_FALLOS
}
const registrarFallo = (clave) => {
  const f = fallos.get(clave)
  if (!f || Date.now() - f.desde > VENTANA_MS) fallos.set(clave, { n: 1, desde: Date.now() })
  else f.n++
  // limpieza simple para que el mapa no crezca sin límite
  if (fallos.size > 10000) {
    for (const [k, v] of fallos) if (Date.now() - v.desde > VENTANA_MS) fallos.delete(k)
  }
}

export default async function authRoutes(app) {

  // POST /api/auth/login
  app.post('/login', {
    schema: {
      body: {
        type: 'object',
        required: ['dni', 'contrasena'],
        properties: {
          dni:        { type: 'integer', minimum: 1, maximum: 2147483647 },
          contrasena: { type: 'string', minLength: 4, maxLength: 200 },
        }
      }
    }
  }, async (req, reply) => {
    const { dni, contrasena } = req.body

    const clave = claveIntento(req, dni)
    if (bloqueado(clave)) {
      return reply.code(429).send({ error: 'Demasiados intentos fallidos. Probá de nuevo en unos minutos.' })
    }

    const { rows } = await query(
      `SELECT u.id_usuario        AS id,
              u.dni_u             AS dni,
              u.password_u        AS password,
              u.rol_u             AS rol,
              u.activo_u          AS activo,
              COALESCE(c.nomap_c, p.nomap_p, u.nombre_u) AS nombre
       FROM usuarios u
       LEFT JOIN clientes   c ON c.id_usuario = u.id_usuario
       LEFT JOIN profesores p ON p.id_usuario = u.id_usuario
       WHERE u.dni_u = $1`,
      [dni]
    )
    const user = rows[0]
    // Primero la contraseña: así un DNI inactivo con clave equivocada da el
    // mismo 401 que cualquier otro (no revela que la cuenta existe).
    const valid = user ? await bcrypt.compare(contrasena, user.password) : false
    if (!valid) {
      registrarFallo(clave)
      return reply.code(401).send({ error: 'DNI o contraseña incorrectos' })
    }
    if (!user.activo) return reply.code(403).send({ error: 'Usuario inactivo' })
    fallos.delete(clave)

    const token = app.jwt.sign({
      id:     user.id,
      dni:    user.dni,
      nombre: user.nombre,
      rol:    user.rol,
    })

    return {
      token,
      user: {
        id:     user.id,
        dni:    user.dni,
        nombre: user.nombre,
        rol:    user.rol,
      }
    }
  })

  // GET /api/auth/me
  app.get('/me', {
    preHandler: [app.authenticate]
  }, async (req, reply) => {
    const { rows } = await query(
      `SELECT u.id_usuario AS id,
              u.dni_u      AS dni,
              u.rol_u      AS rol,
              u.activo_u   AS activo,
              COALESCE(c.nomap_c, p.nomap_p, u.nombre_u) AS nombre
       FROM usuarios u
       LEFT JOIN clientes   c ON c.id_usuario = u.id_usuario
       LEFT JOIN profesores p ON p.id_usuario = u.id_usuario
       WHERE u.id_usuario = $1`,
      [req.user.id]
    )
    if (!rows[0]) return reply.code(401).send({ error: 'Sesión no válida' })
    return rows[0]
  })
}