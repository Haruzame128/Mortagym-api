
import { query } from '../config/database.js'
import { mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { leerSubida, guardarSubida, borrarSubida, TIPOS_IMAGEN } from '../services/subidas.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const UPLOADS_DIR = join(__dirname, '..', '..', 'uploads', 'servicios')
const ERROR_IMAGEN = 'La imagen debe ser JPEG, PNG, WEBP o GIF'
const MAX_TEXTO = 255 // columnas varchar(255)
const CAMPOS_TEXTO = ['nombre', 'descripcion', 'extra', 'redes']

mkdirSync(UPLOADS_DIR, { recursive: true })

const errorHttp = (statusCode, message) => Object.assign(new Error(message), { statusCode })

// Lee el formulario multipart. La imagen queda en memoria (validada por
// contenido) y se escribe a disco recién cuando la ruta termina de validar.
async function leerFormulario(req) {
  if (!req.isMultipart()) throw errorHttp(400, 'El formulario debe enviarse como multipart/form-data')
  const campos = {}
  let imagen = null
  for await (const part of req.parts()) {
    if (part.type === 'file') {
      if (part.fieldname === 'imagen') imagen = await leerSubida(part, TIPOS_IMAGEN, ERROR_IMAGEN)
      else await part.toBuffer() // se descarta cualquier otro archivo
    } else if (CAMPOS_TEXTO.includes(part.fieldname) || part.fieldname === 'activo') {
      campos[part.fieldname] = String(part.value ?? '')
    }
  }
  for (const c of CAMPOS_TEXTO) {
    if (campos[c] !== undefined && campos[c].length > MAX_TEXTO) {
      throw errorHttp(400, `El campo ${c} no puede superar ${MAX_TEXTO} caracteres`)
    }
  }
  if (campos.nombre !== undefined) campos.nombre = campos.nombre.trim()
  return { campos, imagen }
}

export default async function serviciosRoutes(app) {

  const ver = { preHandler: [app.authenticate, app.requierePermiso('servicios.ver')] }
  const gestionar = { preHandler: [app.authenticate, app.requierePermiso('servicios.gestionar')] }

  // GET /api/servicios — público, lo usa el Home
  app.get('/', async () => {
    const { rows } = await query(`
      SELECT id_servicio, nombre_s, descripcion_s, extra_s, redes_s, imagen_s
      FROM servicios
      WHERE activo_s = true
      ORDER BY id_servicio
    `)
    return rows
  })

  // GET /api/servicios/admin — todos (activos e inactivos) para el panel admin
  app.get('/admin', ver, async () => {
    const { rows } = await query(`
      SELECT id_servicio, nombre_s, descripcion_s, extra_s, redes_s, imagen_s, activo_s
      FROM servicios
      ORDER BY id_servicio
    `)
    return rows
  })

  // POST /api/servicios
  app.post('/', gestionar, async (req, reply) => {
    const { campos, imagen } = await leerFormulario(req)
    if (!campos.nombre) return reply.code(400).send({ error: 'El nombre es obligatorio' })

    const guardada = imagen ? await guardarSubida(imagen, UPLOADS_DIR, 'servicios') : null
    try {
      const { rows: [s] } = await query(
        `INSERT INTO servicios (nombre_s, descripcion_s, extra_s, redes_s, imagen_s, activo_s)
         VALUES ($1, $2, $3, $4, $5, true) RETURNING *`,
        [campos.nombre, campos.descripcion ?? '', campos.extra || null, campos.redes || null, guardada?.url ?? null]
      )
      return reply.code(201).send(s)
    } catch (e) {
      await borrarSubida(guardada)
      throw e
    }
  })

  // PUT /api/servicios/:id
  app.put('/:id', {
    ...gestionar,
    schema: { params: { type: 'object', properties: { id: { type: 'integer', minimum: 1 } } } },
  }, async (req, reply) => {
    const { campos, imagen } = await leerFormulario(req)
    if (campos.nombre === '') return reply.code(400).send({ error: 'El nombre no puede quedar vacío' })
    const activo = campos.activo === undefined ? undefined : campos.activo === 'true'

    const guardada = imagen ? await guardarSubida(imagen, UPLOADS_DIR, 'servicios') : null
    try {
      const { rows: [s] } = await query(
        `UPDATE servicios SET
          nombre_s      = COALESCE($1, nombre_s),
          descripcion_s = COALESCE($2, descripcion_s),
          extra_s       = COALESCE($3, extra_s),
          redes_s       = COALESCE($4, redes_s),
          imagen_s      = COALESCE($5, imagen_s),
          activo_s      = COALESCE($6, activo_s)
         WHERE id_servicio = $7 RETURNING *`,
        [campos.nombre, campos.descripcion, campos.extra, campos.redes, guardada?.url, activo, req.params.id]
      )
      if (!s) {
        await borrarSubida(guardada)
        return reply.code(404).send({ error: 'Servicio no encontrado' })
      }
      return s
    } catch (e) {
      await borrarSubida(guardada)
      throw e
    }
  })
}
