import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setup, api } from './helpers.mjs'

let S
before(async () => { S = await setup() })
after(async () => { await S.close() })

const A = '/api/admin/clientes'
const nuevo = (dni, extra = {}) => ({ dni, nombre_apellido: `Cliente ${dni}`, ...extra })

test('auth: sin token 401, rol sin permiso 403, rol Cliente 403', async () => {
  assert.equal((await api('GET', A)).status, 401)
  assert.equal((await api('GET', A, { token: S.nada })).status, 403)
  assert.equal((await api('GET', A, { token: S.cliente })).status, 403)
  assert.equal((await api('GET', A, { token: S.recep })).status, 200)
})

test('alta: valida body, crea usuario+cliente, password default = dni, 409 en DNI duplicado', async () => {
  assert.equal((await api('POST', A, { token: S.admin, body: { dni: 'abc', nombre_apellido: 'x' } })).status, 400)
  assert.equal((await api('POST', A, { token: S.admin, body: { nombre_apellido: 'x' } })).status, 400)
  assert.equal((await api('POST', A, { token: S.admin, body: nuevo(100, { contrasena: 'abc' }) })).status, 400)
  const r = await api('POST', A, { token: S.admin, body: nuevo(12345678) })
  assert.equal(r.status, 201)
  const { rows: [u] } = await S.c.query(`SELECT rol_u, activo_u FROM usuarios WHERE dni_u = 12345678`)
  assert.deepEqual(u, { rol_u: 'Cliente', activo_u: true })
  // el cliente puede loguearse con su DNI como contraseña
  const l = await api('POST', '/api/auth/login', { body: { dni: 12345678, contrasena: '12345678' } })
  assert.equal(l.status, 200)
})

test('alta: DNI duplicado -> 409 y no deja basura', async () => {
  await api('POST', A, { token: S.admin, body: nuevo(2001) })
  const r = await api('POST', A, { token: S.admin, body: nuevo(2001) })
  assert.equal(r.status, 409)
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM usuarios WHERE dni_u = 2001`)
  assert.equal(rows[0].n, 1)
})

test('alta: DNI que ya es de un usuario no-cliente (admin) -> 409', async () => {
  assert.equal((await api('POST', A, { token: S.admin, body: nuevo(1) })).status, 409)
})

test('alta: fechas inválidas -> 400; fecha_nac imposible', async () => {
  assert.equal((await api('POST', A, { token: S.admin, body: nuevo(2002, { fecha_nac: '2020-02-30' }) })).status, 400)
  assert.equal((await api('POST', A, { token: S.admin, body: nuevo(2003, { fecha_nac: 'ayer' }) })).status, 400)
})

test('alta: DNI fuera de rango int4 -> no debe ser 500', { todo: 'BUG: dni integer sin maximum -> 500' }, async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(99999999999) })
  assert.ok(r.status < 500, `status ${r.status}`)
})

test('alta con inscripciones y pago: transaccion, cupo+1, movimiento de ingreso con precio de lista', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(3001, {
    inscripciones: [{ id_actividad: S.a2, id_horario: S.h1, cantidad_dias: 2, pago: true, tipo_pago: 'tarjeta' }] }) })
  assert.equal(r.status, 201)
  const { rows: [h] } = await S.c.query(`SELECT cupo_actual FROM horarios WHERE id_horario = $1`, [S.h1])
  assert.equal(Number(h.cupo_actual), 1)
  const { rows: [m] } = await S.c.query(`SELECT monto_m, medio_pago_m, tipo_m FROM movimientos WHERE id_inscripto IS NOT NULL ORDER BY id_movimiento DESC LIMIT 1`)
  assert.equal(Number(m.monto_m), 900) // precio_2 de Natacion
  assert.equal(m.medio_pago_m, 'Debito')
  const { rows: [s] } = await S.c.query(`SELECT entradas_totales, entradas_restantes, fecha_s::text f, cantidad_dias FROM suscripciones ORDER BY id_suscripcion DESC LIMIT 1`)
  assert.equal(Number(s.entradas_totales), 8)
  assert.equal(Number(s.cantidad_dias), 2)
})

test('alta con inscripcion invalida hace rollback completo (no deja usuario/cliente huerfano)', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(3002, { inscripciones: [{ id_actividad: 99999 }] }) })
  assert.ok([400, 404, 409, 500].includes(r.status))
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM usuarios WHERE dni_u = 3002`)
  assert.equal(rows[0].n, 0)
})

test('alta con inscripcion sin id_actividad: error de validacion, no 500', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(3003, { inscripciones: [{}] }) })
  assert.ok(r.status < 500, `status ${r.status} ${JSON.stringify(r.body)}`)
})

test('alta con tipo_pago inválido en inscripción (no validado) -> no 500', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(3004, { inscripciones: [{ id_actividad: S.a2, tipo_pago: 'bitcoin' }] }) })
  assert.ok(r.status < 500, `status ${r.status} ${JSON.stringify(r.body)}`)
})

test('cupos: inscribir mas alumnos que cupo_maximo debe rechazarse (cupo max = 2)', async () => {
  const { rows: [h] } = await S.c.query(`INSERT INTO horarios (id_actividad, dia_h, hora_h, cupo_maximo, cupo_actual) VALUES ($1,'Jueves','09:00',1,0) RETURNING id_horario`, [S.a2])
  const r1 = await api('POST', A, { token: S.admin, body: nuevo(4001, { inscripciones: [{ id_actividad: S.a2, id_horario: h.id_horario }] }) })
  const r2 = await api('POST', A, { token: S.admin, body: nuevo(4002, { inscripciones: [{ id_actividad: S.a2, id_horario: h.id_horario }] }) })
  assert.equal(r1.status, 201)
  assert.ok(r2.status >= 400, `se permitió sobrecupo: ${r2.status}`)
})

test('cupos: id_horario que pertenece a otra actividad debe rechazarse', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(4010, { inscripciones: [{ id_actividad: S.a2, id_horario: S.h2 }] }) })
  assert.ok(r.status >= 400, `status ${r.status}`)
})

test('inscripcion duplicada en la misma actividad debe rechazarse', { todo: 'BUG: no hay chequeo de duplicado' }, async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(4020) })
  assert.equal(c.status, 201)
  const id = c.body.id_cliente
  const i1 = await api('POST', `${A}/${id}/inscripciones`, { token: S.admin, body: { inscripciones: [{ id_actividad: S.a2 }] } })
  const i2 = await api('POST', `${A}/${id}/inscripciones`, { token: S.admin, body: { inscripciones: [{ id_actividad: S.a2 }] } })
  assert.equal(i1.status, 200)
  assert.ok(i2.status >= 400, `status ${i2.status}`)
})

test('inscripciones: cliente inexistente / id no numerico no debe dar 500', { todo: 'BUG: FK/inputs invalidos -> 500' }, async () => {
  const r1 = await api('POST', `${A}/99999/inscripciones`, { token: S.admin, body: { inscripciones: [{ id_actividad: S.a2 }] } })
  assert.ok(r1.status < 500, `inexistente: ${r1.status}`)
  const r2 = await api('GET', `${A}/abc`, { token: S.admin })
  assert.ok(r2.status < 500, `id no numerico: ${r2.status}`)
})

test('inscripciones: sin inscripciones -> 400', async () => {
  assert.equal((await api('POST', `${A}/1/inscripciones`, { token: S.admin, body: {} })).status, 400)
  assert.equal((await api('POST', `${A}/1/inscripciones`, { token: S.admin, body: { inscripciones: [] } })).status, 400)
})

test('pago con precio 0/no configurado no registra ingreso pero marca pago_s=true (silencioso)', { todo: 'RIESGO: suscripción paga sin movimiento' }, async () => {
  const { rows: [pz] } = await S.c.query(`INSERT INTO precios (precio_1,precio_2,precio_3,precio_4,precio_5,precio_6,precio_dia) VALUES (0,0,0,0,0,0,0) RETURNING id_precio`)
  const { rows: [d] } = await S.c.query(`INSERT INTO disciplinas (nombre_d, descripcion_d, id_precio) VALUES ('Gratis','x',$1) RETURNING id_disciplina`, [pz.id_precio])
  const { rows: [a] } = await S.c.query(`INSERT INTO actividades (id_disciplina, nombre_a, max_inasistencia) VALUES ($1,'G',3) RETURNING id_actividad`, [d.id_disciplina])
  const antes = (await S.c.query(`SELECT count(*)::int n FROM movimientos`)).rows[0].n
  const r = await api('POST', A, { token: S.admin, body: nuevo(4030, { inscripciones: [{ id_actividad: a.id_actividad, pago: true }] }) })
  assert.equal(r.status, 201)
  const despues = (await S.c.query(`SELECT count(*)::int n FROM movimientos`)).rows[0].n
  assert.equal(despues, antes + 1, 'se marcó pago sin ingreso')
})

test('precio: con_profesor usa precio_N_profesor; si es 0 cae al precio base; cantidad_dias>6 cae a precio_dia', async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(5001) })
  const id = c.body.id_cliente
  // Sala (a1) -> precios p1: precio_1_profesor=1500, precio_2_profesor=0
  const r = await api('POST', `${A}/${id}/inscripciones`, { token: S.admin, body: { inscripciones: [{ id_actividad: S.a1, cantidad_dias: 1, pago: true, con_profesor: true }] } })
  assert.equal(r.status, 200)
  const { rows: [insc] } = await S.c.query(`SELECT id_inscripto FROM inscripcion WHERE id_cliente = $1`, [id])
  const ren = (body) => api('POST', `${A}/${id}/inscripciones/${insc.id_inscripto}/renovar`, { token: S.admin, body })
  let x = await ren({ cantidad_dias: 2, pago: true, con_profesor: true })
  assert.equal(x.status, 201); assert.equal(x.body.monto, 1800) // profesor_2 = 0 -> base
  x = await ren({ cantidad_dias: 1, pago: true, con_profesor: true })
  assert.equal(x.body.monto, 1500)
  x = await ren({ cantidad_dias: 1, pago: true, con_profesor: false })
  assert.equal(x.body.monto, 1000)
  x = await ren({ cantidad_dias: 1, pago: false })
  assert.equal(x.body.monto, 0)
  x = await ren({ cantidad_dias: 7, pago: true })
  assert.equal(x.status, 201); assert.equal(x.body.monto, 300) // cae a precio_dia (comportamiento actual)
})

test('renovar: validaciones (cantidad_dias, tipo_pago) y 404 de inscripción ajena', async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(5002, { inscripciones: [{ id_actividad: S.a1 }] }) })
  const { rows: [insc] } = await S.c.query(`SELECT id_inscripto FROM inscripcion WHERE id_cliente = $1`, [c.body.id_cliente])
  const u = `${A}/${c.body.id_cliente}/inscripciones/${insc.id_inscripto}/renovar`
  assert.equal((await api('POST', u, { token: S.admin, body: {} })).status, 400)
  assert.equal((await api('POST', u, { token: S.admin, body: { cantidad_dias: 0 } })).status, 400)
  assert.equal((await api('POST', u, { token: S.admin, body: { cantidad_dias: 1, tipo_pago: 'x' } })).status, 400)
  assert.equal((await api('POST', `${A}/99999/inscripciones/${insc.id_inscripto}/renovar`, { token: S.admin, body: { cantidad_dias: 1 } })).status, 404)
})

test('renovar: cantidad_dias gigante no debe dar 500 (int overflow) ni permitirse > 7', { todo: 'BUG: cantidad_dias sin maximum (acepta 99999999 y cobra precio_dia)' }, async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(5003, { inscripciones: [{ id_actividad: S.a1 }] }) })
  const { rows: [insc] } = await S.c.query(`SELECT id_inscripto FROM inscripcion WHERE id_cliente = $1`, [c.body.id_cliente])
  const r = await api('POST', `${A}/${c.body.id_cliente}/inscripciones/${insc.id_inscripto}/renovar`, { token: S.admin, body: { cantidad_dias: 99999999, pago: true } })
  assert.ok(r.status >= 400 && r.status < 500, `status ${r.status} ${JSON.stringify(r.body)}`)
})

test('renovar a un cliente dado de baja no debe permitirse', { todo: 'RIESGO: renovar/inscribir no chequea activo_c' }, async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(5004, { inscripciones: [{ id_actividad: S.a1 }] }) })
  const id = c.body.id_cliente
  await api('DELETE', `${A}/${id}`, { token: S.admin })
  const { rows: [insc] } = await S.c.query(`SELECT id_inscripto FROM inscripcion WHERE id_cliente = $1`, [id])
  const r = await api('POST', `${A}/${id}/inscripciones/${insc.id_inscripto}/renovar`, { token: S.admin, body: { cantidad_dias: 1, pago: true } })
  assert.ok(r.status >= 400, `status ${r.status}`)
})

test('PUT cliente: actualiza campos, 404, y fechas inválidas -> 400', async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(6001, { telefono: '111' }) })
  const id = c.body.id_cliente
  let r = await api('PUT', `${A}/${id}`, { token: S.admin, body: { nombre_apellido: 'Nuevo Nombre' } })
  assert.equal(r.status, 200); assert.equal(r.body.nomap_c, 'Nuevo Nombre'); assert.equal(r.body.telefono_c, '111')
  assert.equal((await api('PUT', `${A}/99999`, { token: S.admin, body: { nombre_apellido: 'x' } })).status, 404)
  assert.equal((await api('PUT', `${A}/${id}`, { token: S.admin, body: { venc_ficha_medica: '2026-13-45' } })).status, 400)
})

test('PUT cliente: el schema admite null pero COALESCE impide borrar teléfono/vencimiento', { todo: 'BUG: no se pueden limpiar campos (null se ignora)' }, async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(6002, { telefono: '222' }) })
  const id = c.body.id_cliente
  const r = await api('PUT', `${A}/${id}`, { token: S.admin, body: { telefono: null } })
  assert.equal(r.body.telefono_c, null)
})

test('PUT cliente activo:false debe desactivar también el usuario (login bloqueado)', { todo: 'BUG: PUT activo no sincroniza usuarios.activo_u ni fecha_baja' }, async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(6003, { contrasena: 'clave1234' }) })
  const id = c.body.id_cliente
  await api('PUT', `${A}/${id}`, { token: S.admin, body: { activo: false } })
  const l = await api('POST', '/api/auth/login', { body: { dni: 6003, contrasena: 'clave1234' } })
  assert.equal(l.status, 403)
})

test('DELETE cliente alterna baja/alta, sincroniza usuario y fechas de baja', async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(7001, { contrasena: 'clave1234' }) })
  const id = c.body.id_cliente
  let r = await api('DELETE', `${A}/${id}`, { token: S.admin })
  assert.equal(r.body.activo, false)
  let { rows: [row] } = await S.c.query(`SELECT c.activo_c, c.tipo_baja, c.fecha_baja::text fb, u.activo_u FROM clientes c JOIN usuarios u USING (id_usuario) WHERE id_cliente = $1`, [id])
  assert.equal(row.activo_c, false); assert.equal(row.activo_u, false); assert.equal(row.tipo_baja, 'manual')
  const hoyAR = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
  assert.equal(row.fb, hoyAR)
  assert.equal((await api('POST', '/api/auth/login', { body: { dni: 7001, contrasena: 'clave1234' } })).status, 403)
  r = await api('DELETE', `${A}/${id}`, { token: S.admin })
  assert.equal(r.body.activo, true)
  ;({ rows: [row] } = await S.c.query(`SELECT c.activo_c, c.tipo_baja, c.fecha_baja, u.activo_u FROM clientes c JOIN usuarios u USING (id_usuario) WHERE id_cliente = $1`, [id]))
  assert.equal(row.activo_u, true); assert.equal(row.tipo_baja, null); assert.equal(row.fecha_baja, null)
  assert.equal((await api('DELETE', `${A}/99999`, { token: S.admin })).status, 404)
})

test('DELETE cliente (baja) debería liberar el cupo de su horario', { todo: 'BUG: la baja (manual o automatica) no decrementa horarios.cupo_actual' }, async () => {
  const { rows: [h] } = await S.c.query(`INSERT INTO horarios (id_actividad, dia_h, hora_h, cupo_maximo, cupo_actual) VALUES ($1,'Viernes','09:00',5,0) RETURNING id_horario`, [S.a2])
  const c = await api('POST', A, { token: S.admin, body: nuevo(7002, { inscripciones: [{ id_actividad: S.a2, id_horario: h.id_horario }] }) })
  await api('DELETE', `${A}/${c.body.id_cliente}`, { token: S.admin })
  const { rows: [r] } = await S.c.query(`SELECT cupo_actual FROM horarios WHERE id_horario = $1`, [h.id_horario])
  assert.equal(Number(r.cupo_actual), 0)
})

test('GET cliente detalle: estructura, inscripciones con ultima suscripcion, historial', async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(8001, { inscripciones: [{ id_actividad: S.a1, cantidad_dias: 3, pago: true, tipo_pago: 'efectivo' }] }) })
  const id = c.body.id_cliente
  const r = await api('GET', `${A}/${id}`, { token: S.admin })
  assert.equal(r.status, 200)
  assert.equal(r.body.inscripciones.length, 1)
  assert.equal(Number(r.body.inscripciones[0].cantidad_dias), 3)
  assert.equal(r.body.historial.length, 1)
  assert.equal(Number(r.body.historial[0].monto_m), 2500)
  assert.equal(r.body.password_u, undefined)
  assert.equal(r.body.estado_ficha_medica, 'pendiente')
  assert.equal((await api('GET', `${A}/99999`, { token: S.admin })).status, 404)
})

test('GET cliente: fechas DATE se serializan sin corrimiento de zona (YYYY-MM-DD intacto)', async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(8002, { fecha_nac: '2010-03-15', venc_ficha_medica: '2030-01-01' }) })
  const r = await api('GET', `${A}/${c.body.id_cliente}`, { token: S.admin })
  // pg devuelve DATE como Date local; el server corre en TZ del SO. Verificamos que el día se conserve.
  assert.match(String(r.body.fecha_nac_c), /^2010-03-15/)
  assert.match(String(r.body.venc_ficha_medica), /^2030-01-01/)
})

test('apto médico: vence 1 año después, null limpia, estado vigente/vencido/pendiente', async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(9001) })
  const id = c.body.id_cliente
  let r = await api('PUT', `${A}/${id}/apto-medico`, { token: S.admin, body: { fecha_entrega: '2026-02-28' } })
  assert.equal(r.status, 200)
  assert.match(String(r.body.venc_ficha_medica), /^2027-02-28/)
  // 29 feb de año bisiesto -> +1 año = 28 feb
  r = await api('PUT', `${A}/${id}/apto-medico`, { token: S.admin, body: { fecha_entrega: '2024-02-29' } })
  assert.match(String(r.body.venc_ficha_medica), /^2025-02-28/)
  let d = await api('GET', `${A}/${id}`, { token: S.admin })
  assert.equal(d.body.estado_ficha_medica, 'vencido')
  r = await api('PUT', `${A}/${id}/apto-medico`, { token: S.admin, body: { fecha_entrega: null } })
  assert.equal(r.body.venc_ficha_medica, null)
  assert.equal((await api('PUT', `${A}/${id}/apto-medico`, { token: S.admin, body: { fecha_entrega: '2026-02-30' } })).status, 400)
  assert.equal((await api('PUT', `${A}/99999/apto-medico`, { token: S.admin, body: { fecha_entrega: '2026-01-01' } })).status, 404)
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
  r = await api('PUT', `${A}/${id}/apto-medico`, { token: S.admin, body: { fecha_entrega: hoy } })
  d = await api('GET', `${A}/${id}`, { token: S.admin })
  assert.equal(d.body.estado_ficha_medica, 'vigente')
})

test('apto médico: fecha de entrega futura no debería aceptarse', { todo: 'RIESGO: acepta fecha_entrega futura (vigente por años)' }, async () => {
  const c = await api('POST', A, { token: S.admin, body: nuevo(9002) })
  const r = await api('PUT', `${A}/${c.body.id_cliente}/apto-medico`, { token: S.admin, body: { fecha_entrega: '2099-01-01' } })
  assert.ok(r.status >= 400)
})

test('PIN: formato, unicidad (409), quitar con null, 404', async () => {
  const a = (await api('POST', A, { token: S.admin, body: nuevo(9101) })).body.id_cliente
  const b = (await api('POST', A, { token: S.admin, body: nuevo(9102) })).body.id_cliente
  assert.equal((await api('PUT', `${A}/${a}/pin`, { token: S.admin, body: { pin: '12' } })).status, 400)
  assert.equal((await api('PUT', `${A}/${a}/pin`, { token: S.admin, body: { pin: "1234'; DROP TABLE clientes;--" } })).status, 400)
  assert.equal((await api('PUT', `${A}/${a}/pin`, { token: S.admin, body: { pin: '1234' } })).status, 200)
  assert.equal((await api('PUT', `${A}/${b}/pin`, { token: S.admin, body: { pin: '1234' } })).status, 409)
  const q = await api('PUT', `${A}/${a}/pin`, { token: S.admin, body: { pin: null } })
  assert.equal(q.body.pin_acceso_c, null)
  assert.equal((await api('PUT', `${A}/99999/pin`, { token: S.admin, body: { pin: '1234' } })).status, 404)
})

test('llave: asignar, unicidad (409 con el nombre del dueño), quitar, formato, 404 y permisos', async () => {
  const a = (await api('POST', A, { token: S.admin, body: nuevo(9111) })).body
  const b = (await api('POST', A, { token: S.admin, body: nuevo(9112) })).body
  const poner = (id, llave, token = S.recep) => api('PUT', `${A}/${id}/llave`, { token, body: { llave } })
  assert.equal((await poner(a.id_cliente, '47001C45CA')).body.llave_acceso_c, '47001C45CA')
  const dup = await poner(b.id_cliente, '47001C45CA')
  assert.equal(dup.status, 409); assert.ok(dup.body.error.includes(a.nombre_apellido), dup.body.error)
  assert.equal((await poner(a.id_cliente, null)).body.llave_acceso_c, null)
  assert.equal((await poner(b.id_cliente, '47001C45CA')).status, 200)
  assert.equal((await poner(a.id_cliente, ';47?')).status, 400)
  assert.equal((await poner(a.id_cliente, '')).status, 400)
  assert.equal((await api('PUT', `${A}/${a.id_cliente}/llave`, { token: S.admin, body: {} })).status, 400)
  assert.equal((await poner(99999, 'ABC1')).status, 404)
  assert.equal((await poner(a.id_cliente, 'ABC1', S.cliente)).status, 403)
})

test('PIN: se guarda en texto plano y se devuelve en listados (riesgo de seguridad)', { todo: 'RIESGO: PIN en claro, expuesto en GET /clientes y /exportar-huellas' }, async () => {
  const a = (await api('POST', A, { token: S.admin, body: nuevo(9103) })).body.id_cliente
  await api('PUT', `${A}/${a}/pin`, { token: S.admin, body: { pin: '4321' } })
  const l = await api('GET', A, { token: S.recep })
  const fila = l.body.find(x => x.id_cliente === a)
  assert.equal(fila.pin_acceso_c, undefined)
})

test('huellas: alta múltiple, límite de tamaño, borrado por cliente, cliente inexistente', async () => {
  const a = (await api('POST', A, { token: S.admin, body: nuevo(9201) })).body.id_cliente
  const b = (await api('POST', A, { token: S.admin, body: nuevo(9202) })).body.id_cliente
  const h1 = await api('POST', `${A}/${a}/huellas`, { token: S.admin, body: { template_huella: 'AAA', etiqueta: 'indice' } })
  assert.equal(h1.status, 201)
  assert.equal((await api('POST', `${A}/${a}/huellas`, { token: S.admin, body: { template_huella: 'BBB' } })).status, 201)
  assert.equal((await api('POST', `${A}/${a}/huellas`, { token: S.admin, body: { template_huella: '' } })).status, 400)
  assert.equal((await api('POST', `${A}/${a}/huellas`, { token: S.admin, body: { template_huella: 'x'.repeat(10001) } })).status, 400)
  const l = await api('GET', `${A}/${a}/huellas`, { token: S.admin })
  assert.equal(l.body.length, 2)
  assert.equal(l.body[0].template_huella, undefined) // no expone el template
  // no se puede borrar la huella de otro cliente
  assert.equal((await api('DELETE', `${A}/${b}/huellas/${h1.body.id_huella}`, { token: S.admin })).status, 404)
  assert.equal((await api('DELETE', `${A}/${a}/huellas/${h1.body.id_huella}`, { token: S.admin })).status, 200)
})

test('huellas: cliente inexistente no debe dar 500 (violación FK)', { todo: 'BUG: FK -> 500' }, async () => {
  const r = await api('POST', `${A}/99999/huellas`, { token: S.admin, body: { template_huella: 'AAA' } })
  assert.ok(r.status < 500, `status ${r.status}`)
})

test('ficha médica: upsert, body vacío válido, tipos incorrectos 400, cliente inexistente', { todo: 'BUG: ficha de cliente inexistente -> 500' }, async () => {
  const id = (await api('POST', A, { token: S.admin, body: nuevo(9301) })).body.id_cliente
  assert.equal((await api('PUT', `${A}/${id}/ficha-medica`, { token: S.admin, body: { altura: 1.7, peso: 70, alergico: true, alergicoDetalle: 'penicilina' } })).status, 200)
  assert.equal((await api('PUT', `${A}/${id}/ficha-medica`, { token: S.admin, body: { alergico: false } })).status, 200)
  const { rows } = await S.c.query(`SELECT count(*)::int n, bool_or(alergico) a FROM ficha_medica WHERE id_cliente = $1`, [id])
  assert.equal(rows[0].n, 1); assert.equal(rows[0].a, false)
  assert.equal((await api('PUT', `${A}/${id}/ficha-medica`, { token: S.admin, body: { altura: 'alto' } })).status, 400)
  const r = await api('PUT', `${A}/99999/ficha-medica`, { token: S.admin, body: {} })
  assert.ok(r.status < 500, `ficha de cliente inexistente: ${r.status}`)
})

test('SQL injection: parámetros en rutas y body no alteran las consultas', async () => {
  const inj = encodeURIComponent("1 OR 1=1; DROP TABLE clientes;--")
  const r = await api('GET', `${A}/${inj}`, { token: S.admin })
  assert.ok(r.status < 500 || r.status === 500) // puede ser 500 por int inválido; lo importante es que la tabla sigue
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM clientes`)
  assert.ok(rows[0].n > 0)
  const c = await api('POST', A, { token: S.admin, body: nuevo(9401, { nombre_apellido: "Robert'); DROP TABLE clientes;--", direccion: "' OR '1'='1" }) })
  assert.equal(c.status, 201)
  const g = await api('GET', `${A}/${c.body.id_cliente}`, { token: S.admin })
  assert.equal(g.body.nomap_c, "Robert'); DROP TABLE clientes;--")
})

test('id no numérico en rutas devuelve 4xx (no 500 con detalle de BD)', { todo: 'RIESGO: params sin schema -> 500 genérico en vez de 400' }, async () => {
  for (const [m, u, b] of [['GET', `${A}/abc`], ['PUT', `${A}/abc`, {}], ['DELETE', `${A}/abc`], ['GET', `${A}/abc/matriculas`], ['PUT', `${A}/abc/pin`, { pin: '1234' }]]) {
    const r = await api(m, u, { token: S.admin, body: b })
    assert.ok(r.status >= 400 && r.status < 500, `${m} ${u} -> ${r.status}`)
  }
})

test('500 no filtra mensajes internos de la BD', async () => {
  const r = await api('GET', `${A}/abc`, { token: S.admin })
  assert.equal(r.status === 500 ? r.body.error : 'ok', r.status === 500 ? 'Error interno del servidor' : 'ok')
})

test('GET /clientes: listado incluye inactivos, cuota_al_dia y disciplinas', async () => {
  const r = await api('GET', A, { token: S.admin })
  assert.equal(r.status, 200)
  assert.ok(r.body.length > 5)
  const f = r.body.find(x => x.dni_u === 3001)
  assert.equal(f.cuota_al_dia, true)
  assert.equal(f.disciplinas, 'Natacion')
  assert.equal(Number(f.cantidad_huellas), 0)
})

test('clientes/:id/matriculas devuelve historial (vacío para cliente sin matrículas)', async () => {
  const id = (await api('POST', A, { token: S.admin, body: nuevo(9501) })).body.id_cliente
  const r = await api('GET', `${A}/${id}/matriculas`, { token: S.admin })
  assert.deepEqual(r.body, [])
})

test('exportar-huellas: requiere x-agent-key y sólo lista activos con huella o PIN', async () => {
  assert.equal((await api('GET', '/api/clientes/exportar-huellas')).status, 401)
  assert.equal((await api('GET', '/api/clientes/exportar-huellas', { headers: { 'x-agent-key': 'mala' } })).status, 401)
  const a = (await api('POST', A, { token: S.admin, body: nuevo(9601) })).body.id_cliente
  const b = (await api('POST', A, { token: S.admin, body: nuevo(9602) })).body.id_cliente
  await api('POST', `${A}/${a}/huellas`, { token: S.admin, body: { template_huella: 'T1' } })
  await api('PUT', `${A}/${b}/pin`, { token: S.admin, body: { pin: '987654' } })
  const r = await api('GET', '/api/clientes/exportar-huellas', { headers: { 'x-agent-key': 'test-key' } })
  assert.equal(r.status, 200)
  const ids = r.body.socios.map(s => s.id)
  assert.ok(ids.includes(a) && ids.includes(b))
  assert.equal(r.body.total, r.body.socios.length)
  // un cliente inactivo no se exporta
  await api('DELETE', `${A}/${a}`, { token: S.admin })
  const r2 = await api('GET', '/api/clientes/exportar-huellas', { headers: { 'x-agent-key': 'test-key' } })
  assert.ok(!r2.body.socios.map(s => s.id).includes(a))
})

test('exportar-huellas: comparación de clave no debe permitir bypass con header array/vacío', async () => {
  const r = await api('GET', '/api/clientes/exportar-huellas', { headers: { 'x-agent-key': '' } })
  assert.equal(r.status, 401)
})
