
import { query, pool } from '../../config/database.js'
import { mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { leerSubida, guardarSubida, borrarSubida, TIPOS_IMAGEN } from '../../services/subidas.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const UPLOADS_DIR      = join(__dirname, '..', '..', '..', 'uploads', 'disciplinas')
const UPLOADS_IMG_DIR  = join(__dirname, '..', '..', '..', 'uploads', 'disciplinas_imagenes')
const ERROR_IMAGEN = 'La imagen debe ser JPEG, PNG, WEBP o GIF'
// La imagen se valida por contenido y queda en memoria; se escribe a disco
// recién cuando la ruta validó el resto (así no quedan archivos huérfanos).
const leerImagen = (part) => leerSubida(part, TIPOS_IMAGEN, ERROR_IMAGEN)

mkdirSync(UPLOADS_DIR,     { recursive: true })
mkdirSync(UPLOADS_IMG_DIR, { recursive: true })

// UPDATE de precios compartido entre PUT /:id/precios y PUT /:id — evita
// mantener el mismo listado de columnas/parámetros duplicado en dos lugares.
const actualizarPrecios = (run, idPrecio, precios) => run(
  `UPDATE precios SET
    precio_1   = COALESCE($1,  precio_1),   precio_2   = COALESCE($2,  precio_2),
    precio_3   = COALESCE($3,  precio_3),   precio_4   = COALESCE($4,  precio_4),
    precio_5   = COALESCE($5,  precio_5),   precio_6   = COALESCE($6,  precio_6),
    precio_dia = COALESCE($7,  precio_dia),
    precio_1_debito   = COALESCE($8,  precio_1_debito),
    precio_2_debito   = COALESCE($9,  precio_2_debito),
    precio_3_debito   = COALESCE($10, precio_3_debito),
    precio_4_debito   = COALESCE($11, precio_4_debito),
    precio_5_debito   = COALESCE($12, precio_5_debito),
    precio_6_debito   = COALESCE($13, precio_6_debito),
    precio_dia_debito = COALESCE($14, precio_dia_debito),
    precio_1_profesor = COALESCE($15, precio_1_profesor),
    precio_2_profesor = COALESCE($16, precio_2_profesor),
    precio_3_profesor = COALESCE($17, precio_3_profesor),
    precio_4_profesor = COALESCE($18, precio_4_profesor),
    precio_5_profesor = COALESCE($19, precio_5_profesor),
    precio_6_profesor = COALESCE($20, precio_6_profesor)
   WHERE id_precio = $21`,
  [
    precios.precio_1, precios.precio_2, precios.precio_3,
    precios.precio_4, precios.precio_5, precios.precio_6, precios.precio_dia,
    precios.precio_1_debito, precios.precio_2_debito, precios.precio_3_debito,
    precios.precio_4_debito, precios.precio_5_debito, precios.precio_6_debito,
    precios.precio_dia_debito,
    precios.precio_1_profesor, precios.precio_2_profesor, precios.precio_3_profesor,
    precios.precio_4_profesor, precios.precio_5_profesor, precios.precio_6_profesor,
    idPrecio,
  ]
)

export default async function disciplinasRoutes(app) {

  const ver = { preHandler: [app.authenticate, app.requierePermiso('disciplinas.ver')] }
  const gestionar = { preHandler: [app.authenticate, app.requierePermiso('disciplinas.gestionar')] }

  // ── GET /api/admin/disciplinas — panel admin ─────────────────────
  app.get('/', ver, async () => {
    const { rows } = await query(`
      SELECT d.id_disciplina, d.nombre_d, d.descripcion_d, d.activo_d, d.imagen_d, d.tipo_d,
             d.usa_precio_profesor,
             p.id_precio, p.precio_1, p.precio_2, p.precio_3,
             p.precio_4, p.precio_5, p.precio_6, p.precio_dia,
             p.precio_1_debito, p.precio_2_debito, p.precio_3_debito,
             p.precio_4_debito, p.precio_5_debito, p.precio_6_debito,
             p.precio_dia_debito,
             p.precio_1_profesor, p.precio_2_profesor, p.precio_3_profesor,
             p.precio_4_profesor, p.precio_5_profesor, p.precio_6_profesor
      FROM disciplinas d
      JOIN precios p ON p.id_precio = d.id_precio
      ORDER BY d.nombre_d
    `)
    return rows
  })

  // ── GET /api/admin/disciplinas/publico — página Actividades ──────
  // Devuelve disciplinas activas con actividades, imágenes y precios
  app.get('/publico', async () => {
    // Disciplinas activas con precios
    const { rows: disciplinas } = await query(`
      SELECT d.id_disciplina, d.nombre_d, d.descripcion_d, d.imagen_d, d.tipo_d,
             d.requiere_matricula,
             p.precio_1, p.precio_2, p.precio_3,
             p.precio_4, p.precio_5, p.precio_6, p.precio_dia,
             p.precio_1_debito, p.precio_2_debito, p.precio_3_debito,
             p.precio_4_debito, p.precio_5_debito, p.precio_6_debito,
             p.precio_dia_debito
      FROM disciplinas d
      JOIN precios p ON p.id_precio = d.id_precio
      WHERE d.activo_d = true
      ORDER BY d.nombre_d
    `)

    // Actividades por disciplina con sus precios
    const { rows: actividades } = await query(`
      SELECT a.id_actividad, a.id_disciplina, a.nombre_a, a.descripcion_a,
             p.precio_1, p.precio_2, p.precio_3, p.precio_4, p.precio_5, p.precio_6,
             p.precio_1_debito, p.precio_2_debito, p.precio_3_debito,
             p.precio_4_debito, p.precio_5_debito, p.precio_6_debito,
             p.precio_1_profesor, p.precio_2_profesor, p.precio_3_profesor,
             p.precio_4_profesor, p.precio_5_profesor, p.precio_6_profesor,
             p.precio_dia, p.precio_dia_debito
      FROM actividades a
      LEFT JOIN precios p ON p.id_precio = a.id_precio
      ORDER BY a.nombre_a
    `)

    // Imágenes por disciplina
    const { rows: imagenes } = await query(`
      SELECT id_imagen, id_disciplina, imagen, orden
      FROM disciplinas_imagenes
      ORDER BY id_disciplina, orden
    `)

    // Armar respuesta combinada
    const resultado = disciplinas.map(d => ({
      ...d,
      actividades: actividades.filter(a => a.id_disciplina === d.id_disciplina),
      imagenes:    imagenes.filter(i => i.id_disciplina === d.id_disciplina),
    }))

    return resultado
  })

  // ── POST /api/admin/disciplinas ──────────────────────────────────
  app.post('/', gestionar, async (req, reply) => {
    const parts = req.parts()
    let nombre = '', descripcion = '', precios = {}
    let imagen = null
    let preciosInvalidos = false

    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname === 'imagen') imagen = await leerImagen(part)
        else await part.toBuffer()
      } else {
        const val = part.value
        if (part.fieldname === 'nombre')      nombre      = val
        if (part.fieldname === 'descripcion') descripcion = val
        if (part.fieldname === 'precios') {
          try { precios = JSON.parse(val) } catch { preciosInvalidos = true }
        }
      }
    }

    if (!nombre) return reply.code(400).send({ error: 'El nombre es obligatorio' })
    if (preciosInvalidos) return reply.code(400).send({ error: 'precios debe ser un JSON válido' })

    const guardada = imagen ? await guardarSubida(imagen, UPLOADS_DIR, 'disciplinas') : null
    const imagen_d = guardada?.url ?? null
    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      const { rows: [precio] } = await client.query(
        `INSERT INTO precios (precio_1, precio_2, precio_3, precio_4, precio_5, precio_6, precio_dia,
                              precio_1_debito, precio_2_debito, precio_3_debito, precio_4_debito,
                              precio_5_debito, precio_6_debito, precio_dia_debito)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id_precio`,
        [
          precios.precio_1        || 0, precios.precio_2        || 0, precios.precio_3        || 0,
          precios.precio_4        || 0, precios.precio_5        || 0, precios.precio_6        || 0,
          precios.precio_dia      || 0,
          precios.precio_1_debito || 0, precios.precio_2_debito || 0, precios.precio_3_debito || 0,
          precios.precio_4_debito || 0, precios.precio_5_debito || 0, precios.precio_6_debito || 0,
          precios.precio_dia_debito || 0,
        ]
      )

      const { rows: [disc] } = await client.query(
        `INSERT INTO disciplinas (nombre_d, descripcion_d, imagen_d, activo_d, id_precio)
         VALUES ($1, $2, $3, true, $4) RETURNING id_disciplina`,
        [nombre, descripcion, imagen_d, precio.id_precio]
      )

      await client.query('COMMIT')
      return reply.code(201).send({ id_disciplina: disc.id_disciplina, nombre, imagen_d })
    } catch (e) {
      await client.query('ROLLBACK')
      await borrarSubida(guardada)
      throw e
    } finally {
      client.release()
    }
  })

  // ── PUT /api/admin/disciplinas/:id/precios ───────────────────────
  const precioProp = { type: 'number', minimum: 0 }
  app.put('/:id/precios', {
    preHandler: [app.authenticate, app.requierePermiso('precios.gestionar')],
    schema: {
      body: {
        type: 'object',
        required: ['precios'],
        properties: {
          usa_precio_profesor: { type: 'boolean' },
          precios: {
            type: 'object',
            properties: {
              precio_1: precioProp, precio_2: precioProp, precio_3: precioProp,
              precio_4: precioProp, precio_5: precioProp, precio_6: precioProp,
              precio_dia: precioProp,
              precio_1_debito: precioProp, precio_2_debito: precioProp, precio_3_debito: precioProp,
              precio_4_debito: precioProp, precio_5_debito: precioProp, precio_6_debito: precioProp,
              precio_dia_debito: precioProp,
              precio_1_profesor: precioProp, precio_2_profesor: precioProp, precio_3_profesor: precioProp,
              precio_4_profesor: precioProp, precio_5_profesor: precioProp, precio_6_profesor: precioProp,
            }
          }
        }
      }
    }
  }, async (req, reply) => {
    const { precios, usa_precio_profesor } = req.body

    const { rows: [disc] } = await query(
      `SELECT id_precio FROM disciplinas WHERE id_disciplina = $1`, [req.params.id]
    )
    if (!disc) return reply.code(404).send({ error: 'Disciplina no encontrada' })

    await actualizarPrecios(query, disc.id_precio, precios)
    if (usa_precio_profesor !== undefined) {
      await query(
        `UPDATE disciplinas SET usa_precio_profesor = $1 WHERE id_disciplina = $2`,
        [usa_precio_profesor, req.params.id]
      )
    }
    return { message: 'Precios actualizados' }
  })

  // ── PUT /api/admin/disciplinas/:id/activo ────────────────────────
  app.put('/:id/activo', gestionar, async (req, reply) => {
    const { activo } = req.body
    if (activo === undefined) return reply.code(400).send({ error: 'activo es requerido' })

    const { rows: [disc] } = await query(
      `UPDATE disciplinas SET activo_d = $1 WHERE id_disciplina = $2 RETURNING activo_d`,
      [activo, req.params.id]
    )
    if (!disc) return reply.code(404).send({ error: 'Disciplina no encontrada' })
    return { activo_d: disc.activo_d }
  })

  // ── PUT /api/admin/disciplinas/:id ───────────────────────────────
  app.put('/:id', gestionar, async (req, reply) => {
    const parts = req.parts()
    let nombre, descripcion, activo, precios
    let imagen = null
    let preciosInvalidos = false

    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname === 'imagen') imagen = await leerImagen(part)
        else await part.toBuffer()
      } else {
        const val = part.value
        if (part.fieldname === 'nombre')      nombre      = val
        if (part.fieldname === 'descripcion') descripcion = val
        if (part.fieldname === 'activo')      activo      = val === 'true'
        if (part.fieldname === 'precios') {
          try { precios = JSON.parse(val) } catch { preciosInvalidos = true }
        }
      }
    }

    if (preciosInvalidos) return reply.code(400).send({ error: 'precios debe ser un JSON válido' })

    const guardada = imagen ? await guardarSubida(imagen, UPLOADS_DIR, 'disciplinas') : null
    const imagen_d = guardada?.url
    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      const { rows: [disc] } = await client.query(
        `UPDATE disciplinas SET
          nombre_d      = COALESCE($1, nombre_d),
          descripcion_d = COALESCE($2, descripcion_d),
          imagen_d      = COALESCE($3, imagen_d),
          activo_d      = COALESCE($4, activo_d)
         WHERE id_disciplina = $5 RETURNING id_precio`,
        [nombre, descripcion, imagen_d, activo, req.params.id]
      )
      if (!disc) {
        await client.query('ROLLBACK')
        await borrarSubida(guardada)
        return reply.code(404).send({ error: 'Disciplina no encontrada' })
      }

      if (precios) {
        await actualizarPrecios((sql, params) => client.query(sql, params), disc.id_precio, precios)
      }

      await client.query('COMMIT')
      return { message: 'Disciplina actualizada' }
    } catch (e) {
      await client.query('ROLLBACK')
      await borrarSubida(guardada)
      throw e
    } finally {
      client.release()
    }
  })

  // ── GET /api/admin/disciplinas/:id/imagenes ─────────────────────
  app.get('/:id/imagenes', ver, async (req) => {
    const { rows } = await query(
      `SELECT id_imagen, imagen, orden FROM disciplinas_imagenes
       WHERE id_disciplina = $1 ORDER BY orden`,
      [req.params.id]
    )
    return rows
  })

  // ── POST /api/admin/disciplinas/:id/imagenes ─────────────────────
  app.post('/:id/imagenes', {
    ...gestionar,
    schema: { params: { type: 'object', properties: { id: { type: 'integer', minimum: 1 } } } },
  }, async (req, reply) => {
    const parts = req.parts()
    let orden = 0
    let imagen = null

    for await (const part of parts) {
      if (part.type === 'file') {
        if (part.fieldname === 'imagen') imagen = await leerImagen(part)
        else await part.toBuffer()
      } else {
        if (part.fieldname === 'orden') orden = parseInt(part.value) || 0
      }
    }

    if (!imagen) return reply.code(400).send({ error: 'Imagen requerida' })

    const { rows: [existe] } = await query(
      `SELECT 1 FROM disciplinas WHERE id_disciplina = $1`, [req.params.id]
    )
    if (!existe) return reply.code(404).send({ error: 'Disciplina no encontrada' })

    const guardada = await guardarSubida(imagen, UPLOADS_IMG_DIR, 'disciplinas_imagenes')
    try {
      const { rows: [img] } = await query(
        `INSERT INTO disciplinas_imagenes (id_disciplina, imagen, orden)
         VALUES ($1, $2, $3) RETURNING *`,
        [req.params.id, guardada.url, orden]
      )
      return reply.code(201).send(img)
    } catch (e) {
      await borrarSubida(guardada)
      throw e
    }
  })

  // ── DELETE /api/admin/disciplinas/:id/imagenes/:imgId ────────────
  app.delete('/:id/imagenes/:imgId', gestionar, async (req, reply) => {
    const { rows: [img] } = await query(
      `DELETE FROM disciplinas_imagenes WHERE id_imagen = $1 AND id_disciplina = $2 RETURNING *`,
      [req.params.imgId, req.params.id]
    )
    if (!img) return reply.code(404).send({ error: 'Imagen no encontrada' })
    return { message: 'Imagen eliminada' }
  })
}