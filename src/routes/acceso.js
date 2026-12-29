import { query, pool } from '../config/database.js'
// Lo llama el agente local de huellas (huella-agent-electron) después de
// identificar la huella y resolverla a un DNI — no hay ningún usuario
// logueado en la puerta, así que en vez de JWT se protege con la misma
// clave compartida que protege /api/clientes/exportar-huellas.
import { verificarClaveAgente } from '../hooks/claveAgente.js'

// Reingreso: si el mismo cliente tuvo una entrada COBRADA hace menos de estos
// segundos, el nuevo escaneo abre el molinete igual (a veces se quedan
// afuera) pero NO descuenta otra entrada. La ventana se cuenta desde la
// entrada cobrada, así que los reingresos no la van estirando.
const REINGRESO_SEG = Number(process.env.ACCESO_REINGRESO_SEG ?? 300)

// Espacio de nombres de los locks de Postgres (pg_advisory_xact_lock(ns, id))
const LOCK_ACCESO_CLIENTE = 1001

export default async function accesoRoutes(app) {

  // POST /api/acceso/verificar
  // Recibe { dni } (el agente local ya resolvió la huella a un DNI) o
  // { llave } (código del llavero leído por el molinete). Devuelve si el cliente puede ingresar y por qué, y descuenta 1
  // entrada si corresponde. Cada intento (autorizado o no) queda registrado
  // en asistencia_cliente para poder auditarlo.
  app.post('/verificar', {
    preHandler: verificarClaveAgente,
    schema: {
      body: {
        type: 'object',
        anyOf: [{ required: ['dni'] }, { required: ['llave'] }],
        properties: {
          dni: { type: ['string', 'integer'], minLength: 1 },
          llave: { type: 'string', pattern: '^[0-9A-Za-z]{1,50}$' },
          metodo: { type: 'string' },
        }
      }
    }
  }, async (req, reply) => {
    const { llave } = req.body
    let dniTexto
    if (llave !== undefined) {
      const { rows: [duenio] } = await query(`
        SELECT u.dni_u FROM clientes c
        JOIN usuarios u ON u.id_usuario = c.id_usuario
        WHERE c.llave_acceso_c = $1
      `, [llave])
      // Sin dueño no hay DNI que auditar (igual que una huella no reconocida)
      if (!duenio) {
        return reply.send({
          permitido: false,
          motivo: 'llave_no_registrada',
          mensaje: 'La llave no está asignada a ningún socio',
          cliente: null,
        })
      }
      dniTexto = String(duenio.dni_u)
    } else {
      dniTexto = String(req.body.dni).trim()
    }
    // dni_u es int4: algo que no sea un número válido no puede existir
    if (!/^\d{1,10}$/.test(dniTexto) || Number(dniTexto) > 2147483647) {
      return reply.code(400).send({ error: 'DNI inválido' })
    }
    const dni = Number(dniTexto)
    // Con qué se identificó esta vez. El ingreso por PIN todavía requiere
    // integrar un teclado, pero el campo ya se acepta y se registra.
    const metodo = llave !== undefined ? 'llave' : req.body.metodo === 'pin' ? 'pin' : 'huella'

    const db = await pool.connect()
    try {
      await db.query('BEGIN')

      const registrar = (resultado, id_cliente = null, id_suscripcion = null) =>
        db.query(`
          INSERT INTO asistencia_cliente (id_cliente, dni_ingresado, id_suscripcion, permitido, motivo, mensaje, metodo)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [id_cliente, dni, id_suscripcion, resultado.permitido, resultado.motivo, resultado.mensaje, metodo])

      const responder = async (resultado, id_cliente, id_suscripcion) => {
        await registrar(resultado, id_cliente, id_suscripcion)
        await db.query('COMMIT')
        return reply.send(resultado)
      }

      // 1 — Buscar usuario + cliente
      const { rows: [cliente] } = await db.query(`
        SELECT c.id_cliente, c.nomap_c, c.activo_c, c.venc_ficha_medica,
               u.dni_u, u.activo_u
        FROM clientes c
        JOIN usuarios u ON u.id_usuario = c.id_usuario
        WHERE u.dni_u = $1
      `, [dni])

      if (!cliente) {
        return responder({
          permitido: false,
          motivo: 'no_encontrado',
          mensaje: 'El cliente no existe en el sistema',
          cliente: null,
        })
      }

      // Un escaneo por cliente a la vez: dos lecturas simultáneas de la misma
      // huella no pueden descontar dos entradas ni pasar las dos con 1 entrada.
      await db.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCK_ACCESO_CLIENTE, Number(cliente.id_cliente)])

      const datosCliente = { nombre: cliente.nomap_c, dni: cliente.dni_u }

      if (!cliente.activo_u || !cliente.activo_c) {
        return responder({
          permitido: false,
          motivo: 'inactivo',
          mensaje: 'La cuenta del cliente está desactivada',
          cliente: datosCliente,
        }, cliente.id_cliente)
      }

      // Sin apto médico cargado o vencido -> no entra
      if (!cliente.venc_ficha_medica) {
        return responder({
          permitido: false,
          motivo: 'sin_apto',
          mensaje: 'No tiene apto médico cargado',
          cliente: datosCliente,
        }, cliente.id_cliente)
      }
      {
        const { rows: [{ vencido }] } = await db.query(
          `SELECT $1::date < CURRENT_DATE AS vencido`, [cliente.venc_ficha_medica])
        if (vencido) {
          return responder({
            permitido: false,
            motivo: 'apto_vencido',
            mensaje: 'El apto médico está vencido',
            cliente: datosCliente,
          }, cliente.id_cliente)
        }
      }

      // Reingreso: entrada cobrada hace poco -> abre sin descontar de nuevo
      if (REINGRESO_SEG > 0) {
        const { rows: [reciente] } = await db.query(`
          SELECT id_suscripcion FROM asistencia_cliente
          WHERE id_cliente = $1 AND permitido = true AND motivo IN ('ok', 'manual')
            AND fecha_hora > now() - ($2 || ' seconds')::interval
          ORDER BY fecha_hora DESC
          LIMIT 1
        `, [cliente.id_cliente, String(REINGRESO_SEG)])
        if (reciente) {
          return responder({
            permitido: true,
            motivo: 'reingreso',
            mensaje: 'Reingreso: ya había entrado hace instantes, no se descontó otra entrada',
            cliente: datosCliente,
          }, cliente.id_cliente, reciente.id_suscripcion)
        }
      }

      // 2 — Suscripción válida: paga, con entradas y del mes y año actuales.
      // Se descuenta en el mismo UPDATE (atómico): solo si todavía quedan.
      const { rows: [suscActiva] } = await db.query(`
        UPDATE suscripciones s
        SET entradas_restantes = s.entradas_restantes - 1
        WHERE s.id_suscripcion = (
          SELECT s2.id_suscripcion
          FROM suscripciones s2
          JOIN inscripcion i ON i.id_inscripto = s2.id_inscripto
          WHERE i.id_cliente = $1
            AND s2.pago_s = true
            AND s2.entradas_restantes > 0
            AND date_trunc('month', s2.fecha_s) = date_trunc('month', CURRENT_DATE)
          ORDER BY s2.fecha_s DESC, s2.id_suscripcion DESC
          LIMIT 1
        )
        AND s.entradas_restantes > 0
        RETURNING s.id_suscripcion, s.entradas_restantes, s.entradas_totales
      `, [cliente.id_cliente])

      if (!suscActiva) {
        // Buscar la última suscripción para dar el motivo específico
        const { rows: [cualquiera] } = await db.query(`
          SELECT s.pago_s, s.entradas_restantes,
                 date_trunc('month', s.fecha_s) = date_trunc('month', CURRENT_DATE) AS mismo_mes
          FROM suscripciones s
          JOIN inscripcion i ON i.id_inscripto = s.id_inscripto
          WHERE i.id_cliente = $1
          ORDER BY s.fecha_s DESC, s.id_suscripcion DESC
          LIMIT 1
        `, [cliente.id_cliente])

        let motivo = 'sin_suscripcion'
        let mensaje = 'No tiene ninguna suscripción registrada'
        if (cualquiera) {
          if (!cualquiera.mismo_mes) {
            motivo = 'vencida'
            mensaje = 'La suscripción del mes anterior no fue renovada'
          } else if (!cualquiera.pago_s) {
            motivo = 'sin_pago'
            mensaje = 'La suscripción no está paga'
          } else if (Number(cualquiera.entradas_restantes) <= 0) {
            motivo = 'sin_entradas'
            mensaje = 'No le quedan entradas disponibles este mes'
          }
        }
        return responder({ permitido: false, motivo, mensaje, cliente: datosCliente }, cliente.id_cliente)
      }

      // 3 — Acceso permitido
      const { rows: actividades } = await db.query(`
        SELECT d.nombre_d || ' — ' || a.nombre_a AS actividad
        FROM suscripciones s
        JOIN inscripcion i ON i.id_inscripto  = s.id_inscripto
        JOIN actividades a ON a.id_actividad  = i.id_actividad
        JOIN disciplinas d ON d.id_disciplina = a.id_disciplina
        WHERE i.id_cliente = $1 AND s.pago_s = true AND s.entradas_restantes > 0
          AND date_trunc('month', s.fecha_s) = date_trunc('month', CURRENT_DATE)
           OR s.id_suscripcion = $2
        ORDER BY s.fecha_s DESC
      `, [cliente.id_cliente, suscActiva.id_suscripcion])

      return responder({
        permitido: true,
        motivo: 'ok',
        mensaje: 'Acceso autorizado',
        cliente: {
          ...datosCliente,
          actividades: [...new Set(actividades.map(a => a.actividad))],
          entradas_restantes: Number(suscActiva.entradas_restantes), // post-descuento
          entradas_totales:   Number(suscActiva.entradas_totales),
        },
      }, cliente.id_cliente, suscActiva.id_suscripcion)
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      db.release()
    }
  })


  // GET /api/acceso/historial/:id_cliente — últimos ingresos de un cliente
  app.get('/historial/:id_cliente', {
    preHandler: [app.authenticate, app.authorize('Administrador', 'Recepcion')],
    schema: { params: { type: 'object', properties: { id_cliente: { type: 'integer', minimum: 1 } } } },
  }, async (req) => {
    const { rows } = await query(`
      SELECT id_asistencia, fecha_hora, permitido, motivo, mensaje, metodo
      FROM asistencia_cliente
      WHERE id_cliente = $1
      ORDER BY fecha_hora DESC
      LIMIT 50
    `, [req.params.id_cliente])
    return rows
  })


  // POST /api/acceso/registrar-entrada — ingreso cargado a mano por recepción
  // (ej. no le toma la huella). Descuenta 1 entrada sin bajar de 0 y queda
  // registrado en asistencia_cliente (motivo 'manual') para poder auditarlo.
  app.post('/registrar-entrada', {
    preHandler: [app.authenticate, app.authorize('Administrador', 'Recepcion')],
    schema: {
      body: {
        type: 'object',
        required: ['id_suscripcion'],
        properties: {
          id_suscripcion: { type: 'integer', minimum: 1 },
        }
      }
    }
  }, async (req, reply) => {
    const { id_suscripcion } = req.body

    const { rows: [updated] } = await query(`
      WITH upd AS (
        UPDATE suscripciones
        SET entradas_restantes = GREATEST(entradas_restantes - 1, 0)
        WHERE id_suscripcion = $1
        RETURNING id_suscripcion, entradas_restantes, id_inscripto
      ), aud AS (
        INSERT INTO asistencia_cliente (id_cliente, dni_ingresado, id_suscripcion, permitido, motivo, mensaje, metodo)
        SELECT c.id_cliente, u.dni_u, upd.id_suscripcion, true, 'manual',
               'Ingreso registrado a mano por el usuario ' || $2::text, 'huella'
        FROM upd
        JOIN inscripcion i ON i.id_inscripto = upd.id_inscripto
        JOIN clientes c    ON c.id_cliente   = i.id_cliente
        JOIN usuarios u    ON u.id_usuario   = c.id_usuario
      )
      SELECT id_suscripcion, entradas_restantes FROM upd
    `, [id_suscripcion, String(req.user.id)])

    if (!updated) return reply.code(404).send({ error: 'Suscripción no encontrada' })
    return updated
  })
}
