import crypto from 'node:crypto'
import { query, pool } from '../config/database.js'
import { crearClienteBase, fichaMedicaSchema } from '../services/altaCliente.js'

// Inscripción pública por link (sin login): las familias cargan los datos de
// un chico (datos personales + adulto responsable + ficha médica) y queda dado
// de alta como cliente SIN disciplinas. Después recepción busca al cliente,
// descarga la ficha PDF y la hace firmar en papel.
//
// Configuración (.env):
//   INSCRIPCION_PUBLICA_TOKEN   secreto que va en el link (?t=...). Si no está
//                               seteado, el formulario está apagado (404).
//                               Cambiarlo invalida el link viejo.
//   INSCRIPCION_PUBLICA_HASTA   (opcional) YYYY-MM-DD, último día que acepta envíos.
//   INSCRIPCION_PUBLICA_ORIGEN  (opcional) etiqueta guardada en clientes.origen_c
//                               para filtrar después. Default 'publico'.
//
// Solo puede CREAR clientes: nunca lee ni modifica datos existentes.

const VENTANA_MS = 10 * 60 * 1000
const MAX_POR_VENTANA = Number(process.env.INSCRIPCION_PUBLICA_MAX_INTENTOS) || 15
const intentos = new Map() // ip -> [timestamps]

// Límite de envíos por IP en memoria (alcanza para un solo proceso). Si la API
// está detrás de un proxy sin trustProxy, todas las requests comparten IP y el
// límite pasa a ser global: con 15 cada 10 min sigue sobrando para el volumen
// esperado.
function excedeLimite(ip) {
  const ahora = Date.now()
  const lista = (intentos.get(ip) || []).filter(t => ahora - t < VENTANA_MS)
  lista.push(ahora)
  intentos.set(ip, lista)
  if (intentos.size > 5000) {
    for (const [k, v] of intentos) if (!v.some(t => ahora - t < VENTANA_MS)) intentos.delete(k)
  }
  return lista.length > MAX_POR_VENTANA
}

function tokenValido(t) {
  const esperado = process.env.INSCRIPCION_PUBLICA_TOKEN
  if (!esperado || typeof t !== 'string') return false
  const a = crypto.createHash('sha256').update(t).digest()
  const b = crypto.createHash('sha256').update(esperado).digest()
  return crypto.timingSafeEqual(a, b)
}

function hoyAR() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
}

function estaVencido() {
  const hasta = process.env.INSCRIPCION_PUBLICA_HASTA
  return !!hasta && hoyAR() > hasta
}

// Devuelve un error de respuesta o null si el link es válido.
function chequearLink(token) {
  if (!tokenValido(token)) return { code: 404, error: 'El link de inscripción no es válido' }
  if (estaVencido()) return { code: 410, error: 'La inscripción por este link ya cerró. Acercate a recepción.' }
  return null
}

const DNI = { type: 'integer', minimum: 1000000, maximum: 99999999 }
const TEXTO = (max) => ({ type: 'string', minLength: 1, maxLength: max, pattern: '\\S' })
const TELEFONO = { type: 'string', pattern: '^\\d{6,15}$' }

export default async function publicoRoutes(app) {

  // GET /api/publico/inscripcion/estado?t=... — para que el front avise de
  // entrada si el link no sirve, antes de que llenen todo el formulario.
  app.get('/inscripcion/estado', async (req, reply) => {
    const err = chequearLink(req.query?.t)
    if (err) return reply.code(err.code).send({ error: err.error })
    return { abierta: true }
  })

  // POST /api/publico/inscripcion
  app.post('/inscripcion', {
    bodyLimit: 64 * 1024,
    schema: {
      body: {
        type: 'object',
        required: ['token', 'dni', 'nombre_apellido', 'fecha_nac', 'telefono',
                   'tutor_nombre', 'tutor_dni', 'tutor_parentesco', 'declaracion'],
        properties: {
          token:            { type: 'string', maxLength: 200 },
          dni:              DNI,
          nombre_apellido:  TEXTO(255),
          fecha_nac:        { type: 'string', format: 'date' },
          direccion:        { type: 'string', maxLength: 255 },
          telefono:         TELEFONO,
          tel_emergencia:   { anyOf: [TELEFONO, { type: 'string', maxLength: 0 }] },
          tutor_nombre:     TEXTO(255),
          tutor_dni:        DNI,
          tutor_parentesco: TEXTO(50),
          declaracion:      { type: 'boolean', const: true },
          ficha_medica:     fichaMedicaSchema,
        }
      }
    }
  }, async (req, reply) => {
    if (excedeLimite(req.ip)) {
      return reply.code(429).send({ error: 'Demasiados intentos. Esperá unos minutos y volvé a probar.' })
    }

    const b = req.body
    const err = chequearLink(b.token)
    if (err) return reply.code(err.code).send({ error: err.error })

    if (b.fecha_nac > hoyAR() || b.fecha_nac < '1900-01-01') {
      return reply.code(400).send({ error: 'La fecha de nacimiento no es válida' })
    }
    if (b.dni === b.tutor_dni) {
      return reply.code(400).send({ error: 'El DNI del chico/a y el del adulto responsable no pueden ser iguales' })
    }

    // usuarios.dni_u no tiene UNIQUE garantizado: se chequea a mano.
    const { rows: existe } = await query(`SELECT 1 FROM usuarios WHERE dni_u = $1 LIMIT 1`, [b.dni])
    if (existe.length) {
      return reply.code(409).send({ error: 'Ya hay una persona registrada con ese DNI. Si creés que es un error, consultá en recepción.' })
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      // Campos armados explícitamente: el formulario público nunca puede
      // fijar contraseña, inscripciones ni vencimiento de apto médico.
      const { id_cliente } = await crearClienteBase(client, {
        dni: b.dni,
        nombre_apellido: b.nombre_apellido.trim(),
        fecha_nac: b.fecha_nac,
        direccion: b.direccion?.trim() || null,
        telefono: b.telefono,
        tel_emergencia: b.tel_emergencia || null,
        tutor_nombre: b.tutor_nombre.trim(),
        tutor_dni: b.tutor_dni,
        tutor_parentesco: b.tutor_parentesco.trim(),
        origen: (process.env.INSCRIPCION_PUBLICA_ORIGEN || 'publico').slice(0, 30),
        ficha_medica: b.ficha_medica || null,
      })
      await client.query('COMMIT')
      req.log.info({ id_cliente }, 'inscripción pública registrada')
      return reply.code(201).send({ ok: true, nombre_apellido: b.nombre_apellido.trim() })
    } catch (e) {
      await client.query('ROLLBACK')
      if (e.code === '23505') {
        return reply.code(409).send({ error: 'Ya hay una persona registrada con ese DNI. Si creés que es un error, consultá en recepción.' })
      }
      throw e
    } finally {
      client.release()
    }
  })
}
