import { query } from '../../config/database.js'

// Redondeo a centavos (half-up; el EPSILON evita que 10.005 quede en 10.00)
const redondear2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

export default async function movimientosRoutes(app) {

  const admin = { preHandler: [app.authenticate, app.authorize('Administrador', 'Recepcion')] }

  // Coincide con los CHECK de la tabla movimientos (tipo_m, medio_pago_m).
  const TIPO_M = ['Ingreso', 'Egreso']
  const MEDIO_PAGO_M = ['Efectivo', 'Debito', 'Transferencia', 'Credito', 'Otro']

  const esRecepcion = (req) => req.user.rol === 'Recepcion'
  const paramsId = { type: 'object', properties: { id: { type: 'integer', minimum: 1 } } }

  // La categoría tiene que existir y ser del mismo tipo que el movimiento
  // (un Egreso en una categoría de Ingreso descuadra los reportes).
  const validarCategoria = async (reply, id_categoria, tipo_m) => {
    const { rows: [cat] } = await query(
      `SELECT tipo_cm FROM categorias_movimiento WHERE id_categoria = $1`, [id_categoria])
    if (!cat) { reply.code(400).send({ error: 'La categoría no existe' }); return false }
    if (tipo_m && cat.tipo_cm !== tipo_m) {
      reply.code(400).send({ error: `La categoría es de tipo ${cat.tipo_cm}, no ${tipo_m}` }); return false
    }
    return true
  }

  // Reglas para editar/anular un movimiento existente:
  //  - Recepción solo toca lo que cargó ella;
  //  - los Automáticos (cuotas, sueldos, matrículas) no se editan, y solo un
  //    Administrador los anula (vienen de otra pantalla y quedarían desfasados).
  // Devuelve el movimiento o null si ya respondió el error.
  const movimientoEditable = async (req, reply, { anular = false } = {}) => {
    const { rows: [mov] } = await query(
      `SELECT id_movimiento, id_usuario, origen_m, tipo_m, id_categoria FROM movimientos
       WHERE id_movimiento = $1 AND anulado_m = false`, [req.params.id])
    if (!mov) { reply.code(404).send({ error: 'Movimiento no encontrado' }); return null }
    if (esRecepcion(req) && Number(mov.id_usuario) !== Number(req.user.id)) {
      reply.code(403).send({ error: 'Solo podés modificar los movimientos que cargaste vos' }); return null
    }
    if (mov.origen_m === 'Automatico') {
      if (!anular) {
        reply.code(409).send({ error: 'Los movimientos automáticos (cuotas, sueldos, matrículas) no se editan' }); return null
      }
      if (esRecepcion(req)) {
        reply.code(403).send({ error: 'Solo un Administrador puede anular un movimiento automático' }); return null
      }
    }
    return mov
  }

  // GET /api/admin/movimientos — Listar todos los movimientos
  app.get('/', admin, async (req) => {
    const { tipo, fecha_desde, fecha_hasta, categoria } = req.query
    let sql = `
      SELECT m.id_movimiento, m.tipo_m, m.monto_m, m.descripcion_m,
             m.medio_pago_m, m.fecha_m, m.origen_m, m.anulado_m,
             m.creado_en, m.id_usuario,
             cm.nombre_cm AS categoria,
             COALESCE(c.nomap_c, prof.nomap_p, u.nombre_u, 'Sistema') AS usuario_nombre,
             u.dni_u
      FROM movimientos m
      JOIN categorias_movimiento cm ON cm.id_categoria = m.id_categoria
      LEFT JOIN clientes c ON c.id_cliente = (
        SELECT id_cliente FROM inscripcion WHERE id_inscripto = m.id_inscripto LIMIT 1
      )
      LEFT JOIN usuarios u ON u.id_usuario = m.id_usuario
      LEFT JOIN profesores prof ON prof.id_usuario = u.id_usuario
      WHERE m.anulado_m = false
    `
    const params = []

    // Recepción solo ve lo que cargó ella misma; Administrador ve todo.
    if (req.user.rol === 'Recepcion') {
      sql += ` AND m.id_usuario = $${params.length + 1}`
      params.push(req.user.id)
    }

    if (tipo) {
      sql += ` AND m.tipo_m = $${params.length + 1}`
      params.push(tipo)
    }

    if (categoria) {
      sql += ` AND cm.nombre_cm = $${params.length + 1}`
      params.push(categoria)
    }

    if (fecha_desde) {
      sql += ` AND m.fecha_m >= $${params.length + 1}`
      params.push(fecha_desde)
    }

    if (fecha_hasta) {
      sql += ` AND m.fecha_m <= $${params.length + 1}`
      params.push(fecha_hasta)
    }

    sql += ` ORDER BY m.fecha_m DESC, m.creado_en DESC`

    const { rows } = await query(sql, params)
    return rows
  })

  // GET /api/admin/movimientos/resumen — Resumen de ingresos/egresos
  app.get('/resumen', admin, async (req) => {
    const { fecha_desde, fecha_hasta } = req.query
    let sql = `
      SELECT
        m.tipo_m,
        cm.nombre_cm AS categoria,
        SUM(m.monto_m) AS total,
        COUNT(*) AS cantidad
      FROM movimientos m
      JOIN categorias_movimiento cm ON cm.id_categoria = m.id_categoria
      WHERE m.anulado_m = false
    `
    const params = []

    // Igual que el listado: Recepción solo ve los totales de lo que cargó
    if (esRecepcion(req)) {
      sql += ` AND m.id_usuario = $${params.length + 1}`
      params.push(req.user.id)
    }

    if (fecha_desde) {
      sql += ` AND m.fecha_m >= $${params.length + 1}`
      params.push(fecha_desde)
    }

    if (fecha_hasta) {
      sql += ` AND m.fecha_m <= $${params.length + 1}`
      params.push(fecha_hasta)
    }

    sql += ` GROUP BY m.tipo_m, cm.nombre_cm ORDER BY m.tipo_m, cm.nombre_cm`

    const { rows } = await query(sql, params)

    // Sumar floats acumula error (0.1 + 0.2 = 0.30000000000000004): los
    // montos son de 2 decimales, así que se redondea el resultado a centavos.
    const ingresos = redondear2(rows
      .filter(r => r.tipo_m === 'Ingreso')
      .reduce((sum, r) => sum + parseFloat(r.total || 0), 0))

    const egresos = redondear2(rows
      .filter(r => r.tipo_m === 'Egreso')
      .reduce((sum, r) => sum + parseFloat(r.total || 0), 0))

    return {
      ingresos,
      egresos,
      balance: redondear2(ingresos - egresos),
      detalles: rows
    }
  })

  // GET /api/admin/movimientos/balance-mensual?anio=2026 — Balance por mes
  // Devuelve siempre los 12 meses del año (enero → diciembre, en español),
  // con 0 en los meses sin movimientos. Sin `anio`, usa el año actual.
  // Los nombres se arman acá y no con to_char(..., 'Mon') porque ese
  // depende del idioma de PostgreSQL (salía en inglés).
  const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

  app.get('/balance-mensual', admin, async (req) => {
    const anio = Number(req.query.anio) || new Date().getFullYear()
    const soloPropios = esRecepcion(req)

    const { rows } = await query(`
      SELECT
        EXTRACT(MONTH FROM m.fecha_m)::int AS mes_num,
        m.tipo_m,
        SUM(m.monto_m) AS total
      FROM movimientos m
      WHERE m.anulado_m = false
        AND EXTRACT(YEAR FROM m.fecha_m) = $1
        ${soloPropios ? 'AND m.id_usuario = $2' : ''}
      GROUP BY EXTRACT(MONTH FROM m.fecha_m), m.tipo_m
    `, soloPropios ? [anio, req.user.id] : [anio])

    // Cada entrada lleva su año: el gráfico es de un solo año, pero así no
    // hay forma de confundir "Mar" de un año con el de otro.
    const balances = MESES_CORTOS.map((mes, i) => ({ mes, mes_num: i + 1, anio, ingresos: 0, egresos: 0 }))
    rows.forEach(row => {
      const balance = balances[row.mes_num - 1]
      if (!balance) return
      if (row.tipo_m === 'Ingreso') {
        balance.ingresos = redondear2(balance.ingresos + parseFloat(row.total))
      } else {
        balance.egresos = redondear2(balance.egresos + parseFloat(row.total))
      }
    })

    return balances
  })

  // GET /api/admin/movimientos/categorias — Listar categorías
  app.get('/categorias', admin, async () => {
    const { rows } = await query(`
      SELECT id_categoria, nombre_cm, tipo_cm, activo_cm
      FROM categorias_movimiento
      ORDER BY tipo_cm, nombre_cm
    `)
    return rows
  })

  // POST /api/admin/movimientos — Crear movimiento
  app.post('/', {
    ...admin,
    schema: {
      body: {
        type: 'object',
        required: ['id_categoria', 'tipo_m', 'monto_m'],
        properties: {
          id_categoria: { type: 'integer' },
          tipo_m: { type: 'string', enum: TIPO_M },
          monto_m: { type: 'number', exclusiveMinimum: 0 },
          descripcion_m: { type: ['string', 'null'] },
          medio_pago_m: { type: 'string', enum: MEDIO_PAGO_M },
          fecha_m: { type: 'string', format: 'date' },
        }
      }
    }
  }, async (req, reply) => {
    const { id_categoria, tipo_m, monto_m, descripcion_m, medio_pago_m, fecha_m } = req.body
    if (!(await validarCategoria(reply, id_categoria, tipo_m))) return reply

    const { rows: [movimiento] } = await query(`
      INSERT INTO movimientos (
        id_categoria, id_usuario, tipo_m, monto_m, descripcion_m,
        medio_pago_m, fecha_m, origen_m
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'Manual')
      RETURNING id_movimiento, id_categoria, tipo_m, monto_m, descripcion_m,
                medio_pago_m, fecha_m, creado_en
    `, [
      id_categoria,
      req.user.id,
      tipo_m,
      monto_m,
      descripcion_m || null,
      medio_pago_m || 'Efectivo',
      fecha_m || new Date().toISOString().split('T')[0]
    ])

    return reply.code(201).send(movimiento)
  })

  // PUT /api/admin/movimientos/:id — Actualizar movimiento
  app.put('/:id', {
    ...admin,
    schema: {
      params: paramsId,
      body: {
        type: 'object',
        properties: {
          id_categoria: { type: 'integer' },
          tipo_m: { type: 'string', enum: TIPO_M },
          monto_m: { type: 'number', exclusiveMinimum: 0 },
          descripcion_m: { type: ['string', 'null'] },
          medio_pago_m: { type: 'string', enum: MEDIO_PAGO_M },
        }
      }
    }
  }, async (req, reply) => {
    const { id } = req.params
    const { id_categoria, tipo_m, monto_m, descripcion_m, medio_pago_m } = req.body

    const actual = await movimientoEditable(req, reply)
    if (!actual) return reply
    if (id_categoria !== undefined || tipo_m !== undefined) {
      const ok = await validarCategoria(reply, id_categoria ?? actual.id_categoria, tipo_m ?? actual.tipo_m)
      if (!ok) return reply
    }

    const updates = []
    const params = [id]
    let paramIndex = 2

    if (id_categoria !== undefined) {
      updates.push(`id_categoria = $${paramIndex}`)
      params.push(id_categoria)
      paramIndex++
    }

    if (tipo_m !== undefined) {
      updates.push(`tipo_m = $${paramIndex}`)
      params.push(tipo_m)
      paramIndex++
    }

    if (monto_m !== undefined) {
      updates.push(`monto_m = $${paramIndex}`)
      params.push(monto_m)
      paramIndex++
    }

    if (descripcion_m !== undefined) {
      updates.push(`descripcion_m = $${paramIndex}`)
      params.push(descripcion_m || null)
      paramIndex++
    }

    if (medio_pago_m !== undefined) {
      updates.push(`medio_pago_m = $${paramIndex}`)
      params.push(medio_pago_m)
      paramIndex++
    }

    if (updates.length === 0) {
      return reply.code(400).send({ error: 'No hay campos para actualizar' })
    }

    const { rows } = await query(`
      UPDATE movimientos
      SET ${updates.join(', ')}
      WHERE id_movimiento = $1 AND anulado_m = false
      RETURNING id_movimiento, id_categoria, tipo_m, monto_m, descripcion_m,
                medio_pago_m, fecha_m
    `, params)

    if (!rows[0]) {
      return reply.code(404).send({ error: 'Movimiento no encontrado' })
    }

    return rows[0]
  })

  // DELETE /api/admin/movimientos/:id — Anular movimiento (soft delete)
  app.delete('/:id', { ...admin, schema: { params: paramsId } }, async (req, reply) => {
    const { id } = req.params
    if (!(await movimientoEditable(req, reply, { anular: true }))) return reply

    const { rows } = await query(`
      UPDATE movimientos
      SET anulado_m = true
      WHERE id_movimiento = $1 AND anulado_m = false
      RETURNING id_movimiento
    `, [id])

    if (!rows[0]) {
      return reply.code(404).send({ error: 'Movimiento no encontrado' })
    }

    return { mensaje: 'Movimiento anulado correctamente' }
  })
}
