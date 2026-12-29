import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { startApi, stopApi, api, q, tokenFor, reset, mkUser, AGENT_KEY } from './helpers.mjs'

let admin, recep, prof
const key = { 'x-agent-key': AGENT_KEY }
const verificar = (dni, extra = {}, headers = key) => api('POST', '/api/acceso/verificar', { body: { dni, ...extra }, headers })

// Crea un cliente con una suscripcion; fecha_s relativa al mes actual (CURRENT_DATE de la BD, zona Buenos Aires)
const mkCliente = async (dni, { activoU = true, activoC = true, pago = true, entradas = 4, mesOffset = 0, nombre = 'Cli ' + dni } = {}) => {
  const [{ id_usuario }] = await q(`INSERT INTO usuarios (dni_u,password_u,rol_u,activo_u) VALUES ($1,'x','Cliente',$2) RETURNING id_usuario`, [dni, activoU])
  const [{ id_cliente }] = await q(`INSERT INTO clientes (id_usuario,nomap_c,activo_c,venc_ficha_medica) VALUES ($1,$2,$3,CURRENT_DATE + 365) RETURNING id_cliente`, [id_usuario, nombre, activoC])
  const [d] = await q(`SELECT id_disciplina FROM disciplinas LIMIT 1`)
  const [a] = await q(`SELECT id_actividad FROM actividades LIMIT 1`)
  const [{ id_inscripto }] = await q(`INSERT INTO inscripcion (id_cliente,id_actividad,fecha_inscripcion) VALUES ($1,$2,CURRENT_DATE) RETURNING id_inscripto`, [id_cliente, a.id_actividad])
  const [s] = await q(`INSERT INTO suscripciones (id_inscripto,pago_s,tipo_pago_s,fecha_s,cantidad_dias,inasistencias_s,entradas_totales,entradas_restantes)
     VALUES ($1,$2,'efectivo',(date_trunc('month',CURRENT_DATE) + ($3 || ' month')::interval)::date + 5,2,0,8,$4) RETURNING id_suscripcion`, [id_inscripto, pago, String(mesOffset), entradas])
  return { id_cliente, id_suscripcion: s.id_suscripcion }
}

before(async () => {
  await startApi()
  await reset()
  admin = tokenFor(await mkUser('Administrador', 1), 'Administrador')
  recep = tokenFor(await mkUser('Recepcion', 2), 'Recepcion')
  prof = tokenFor(await mkUser('Profesor', 3), 'Profesor')
  const [p] = await q(`INSERT INTO precios (precio_1,precio_2,precio_3,precio_4,precio_5,precio_6,precio_dia) VALUES (1,1,1,1,1,1,1) RETURNING id_precio`)
  const [d] = await q(`INSERT INTO disciplinas (nombre_d,descripcion_d,id_precio) VALUES ('Musc','x',$1) RETURNING id_disciplina`, [p.id_precio])
  await q(`INSERT INTO actividades (id_disciplina,nombre_a,max_inasistencia) VALUES ($1,'Sala',3)`, [d.id_disciplina])
})
after(stopApi)

describe('acceso: AGENT_API_KEY', () => {
  test('sin header -> 401; clave incorrecta -> 401; clave correcta -> 200', async () => {
    assert.equal((await verificar('1', {}, {})).status, 401)
    assert.equal((await verificar('1', {}, { 'x-agent-key': 'otra' })).status, 401)
    assert.equal((await verificar('1', {}, { 'x-agent-key': 'test-ke' })).status, 401)
    assert.equal((await verificar('99999999')).status, 200)
  })
  test('un JWT de admin NO reemplaza a la clave de agente', async () => {
    const r = await api('POST', '/api/acceso/verificar', { token: admin, body: { dni: 1 } })
    assert.equal(r.status, 401)
  })
  test('los intentos con clave invalida no se registran ni consumen entradas', async () => {
    const before = (await q(`SELECT count(*)::int n FROM asistencia_cliente`))[0].n
    await verificar('555', {}, { 'x-agent-key': 'mala' })
    assert.equal((await q(`SELECT count(*)::int n FROM asistencia_cliente`))[0].n, before)
  })
})

describe('acceso: reglas de entrada', () => {
  test('dni inexistente -> no_encontrado y queda auditado (id_cliente null)', async () => {
    const r = await verificar('12345678')
    assert.equal(r.body.permitido, false); assert.equal(r.body.motivo, 'no_encontrado')
    const [a] = await q(`SELECT * FROM asistencia_cliente WHERE dni_ingresado=12345678`)
    assert.equal(a.id_cliente, null); assert.equal(a.permitido, false)
  })
  test('dni numerico (integer) y string equivalen', async () => {
    await mkCliente(30000001); await mkCliente(30000013)
    const a = await verificar(30000001); const b = await verificar('30000013')
    assert.equal(a.body.permitido, true); assert.equal(b.body.permitido, true)
  })
  test('ok: descuenta 1 entrada, devuelve restantes post-descuento y audita con id_suscripcion', async () => {
    const c = await mkCliente(30000002, { entradas: 4 })
    const r = await verificar('30000002')
    assert.equal(r.body.motivo, 'ok'); assert.equal(r.body.cliente.entradas_restantes, 3)
    const [s] = await q(`SELECT entradas_restantes FROM suscripciones WHERE id_suscripcion=$1`, [c.id_suscripcion])
    assert.equal(Number(s.entradas_restantes), 3)
    const [a] = await q(`SELECT * FROM asistencia_cliente WHERE id_cliente=$1`, [c.id_cliente])
    assert.equal(a.permitido, true); assert.equal(a.id_suscripcion, c.id_suscripcion); assert.equal(a.metodo, 'huella')
  })
  test('metodo pin se registra; cualquier otro valor cae en huella', async () => {
    const c = await mkCliente(30000003)
    await verificar('30000003', { metodo: 'pin' }); await verificar('30000003', { metodo: 'face' })
    const rows = await q(`SELECT metodo FROM asistencia_cliente WHERE id_cliente=$1 ORDER BY id_asistencia`, [c.id_cliente])
    assert.deepEqual(rows.map(r => r.metodo), ['pin', 'huella'])
  })
  test('llave: resuelve al dueño, descuenta, registra metodo llave y comparte la ventana de reingreso con la huella', async () => {
    const c = await mkCliente(30000030, { entradas: 4 })
    await q(`UPDATE clientes SET llave_acceso_c='47001C45CA' WHERE id_cliente=$1`, [c.id_cliente])
    const conLlave = (llave) => api('POST', '/api/acceso/verificar', { body: { llave }, headers: key })
    const r = await conLlave('47001C45CA')
    assert.equal(r.body.motivo, 'ok'); assert.equal(r.body.cliente.entradas_restantes, 3)
    assert.equal((await verificar('30000030')).body.motivo, 'reingreso')
    const rows = await q(`SELECT metodo FROM asistencia_cliente WHERE id_cliente=$1 ORDER BY id_asistencia`, [c.id_cliente])
    assert.deepEqual(rows.map(x => x.metodo), ['llave', 'huella'])
    const nadie = await conLlave('FFFF')
    assert.equal(nadie.status, 200); assert.equal(nadie.body.permitido, false); assert.equal(nadie.body.motivo, 'llave_no_registrada')
    assert.equal((await conLlave('')).status, 400)
    assert.equal((await api('POST', '/api/acceso/verificar', { body: { llave: '47001C45CA' } })).status, 401)
  })
  test('cuenta inactiva (usuario o cliente) -> inactivo', async () => {
    await mkCliente(30000004, { activoU: false }); await mkCliente(30000005, { activoC: false })
    assert.equal((await verificar('30000004')).body.motivo, 'inactivo')
    assert.equal((await verificar('30000005')).body.motivo, 'inactivo')
  })
  test('sin pago / sin entradas / mes anterior / sin suscripcion', async () => {
    await mkCliente(30000006, { pago: false }); await mkCliente(30000007, { entradas: 0 }); await mkCliente(30000008, { mesOffset: -1 })
    assert.equal((await verificar('30000006')).body.motivo, 'sin_pago')
    assert.equal((await verificar('30000007')).body.motivo, 'sin_entradas')
    assert.equal((await verificar('30000008')).body.motivo, 'vencida')
    const [{ id_usuario }] = await q(`INSERT INTO usuarios (dni_u,password_u,rol_u,activo_u) VALUES (30000009,'x','Cliente',true) RETURNING id_usuario`)
    await q(`INSERT INTO clientes (id_usuario,nomap_c,activo_c,venc_ficha_medica) VALUES ($1,'sin susc',true,CURRENT_DATE + 365)`, [id_usuario])
    assert.equal((await verificar('30000009')).body.motivo, 'sin_suscripcion')
  })
  test('ultima entrada: pasa de 1 a 0 y la siguiente se deniega', async () => {
    const c = await mkCliente(30000010, { entradas: 1 })
    assert.equal((await verificar('30000010')).body.permitido, true)
    // simula que pasó el tiempo de anti-passback
    await q(`UPDATE asistencia_cliente SET fecha_hora = now() - interval '1 hour' WHERE id_cliente=$1`, [c.id_cliente])
    assert.equal((await verificar('30000010')).body.motivo, 'sin_entradas')
  })
  test('reingreso: dentro de 5 min abre sin descontar; la ventana no se estira; pasado el tiempo descuenta normal', async () => {
    const c = await mkCliente(30000014, { entradas: 8 })
    assert.equal((await verificar('30000014')).body.motivo, 'ok')
    const r = await verificar('30000014')
    assert.equal(r.body.permitido, true); assert.equal(r.body.motivo, 'reingreso')
    // la entrada cobrada fue hace 4 min y hubo un reingreso recien: sigue siendo reingreso
    await q(`UPDATE asistencia_cliente SET fecha_hora = now() - interval '4 minutes' WHERE id_cliente=$1 AND motivo='ok'`, [c.id_cliente])
    assert.equal((await verificar('30000014')).body.motivo, 'reingreso')
    // la entrada cobrada fue hace 6 min: aunque haya reingresos recientes, se cobra de nuevo
    await q(`UPDATE asistencia_cliente SET fecha_hora = now() - interval '6 minutes' WHERE id_cliente=$1 AND motivo='ok'`, [c.id_cliente])
    assert.equal((await verificar('30000014')).body.motivo, 'ok')
    const [s] = await q(`SELECT entradas_restantes FROM suscripciones WHERE id_suscripcion=$1`, [c.id_suscripcion])
    assert.equal(Number(s.entradas_restantes), 6)
  })
  test('reingreso tras entrada manual de recepcion tampoco descuenta', async () => {
    const c = await mkCliente(30000015, { entradas: 8 })
    assert.equal((await api('POST', '/api/acceso/registrar-entrada', { token: recep, body: { id_suscripcion: c.id_suscripcion } })).status, 200)
    assert.equal((await verificar('30000015')).body.motivo, 'reingreso')
    const [s] = await q(`SELECT entradas_restantes FROM suscripciones WHERE id_suscripcion=$1`, [c.id_suscripcion])
    assert.equal(Number(s.entradas_restantes), 7)
  })
  test('validacion de body: sin dni / dni vacio -> 400', async () => {
    assert.equal((await api('POST', '/api/acceso/verificar', { body: {}, headers: key })).status, 400)
    assert.equal((await verificar('')).status, 400)
  })
  test('BUG: dni no numerico ("abc") o fuera de rango int4 deberia responder 4xx/denegar, no 500', async () => {
    for (const dni of ['abc', '99999999999']) {
      const r = await verificar(dni)
      assert.ok(r.status < 500, `dni=${dni} devolvio ${r.status}`)
    }
  })
  test('apto medico vencido -> no entra y no descuenta; vigente u hoy -> entra', async () => {
    const c = await mkCliente(30000011)
    await q(`UPDATE clientes SET venc_ficha_medica = CURRENT_DATE - 1 WHERE id_cliente=$1`, [c.id_cliente])
    const r = await verificar('30000011')
    assert.equal(r.body.permitido, false); assert.equal(r.body.motivo, 'apto_vencido')
    const [s] = await q(`SELECT entradas_restantes FROM suscripciones WHERE id_suscripcion=$1`, [c.id_suscripcion])
    assert.equal(Number(s.entradas_restantes), 4)
    await q(`UPDATE clientes SET venc_ficha_medica = CURRENT_DATE WHERE id_cliente=$1`, [c.id_cliente])
    assert.equal((await verificar('30000011')).body.motivo, 'ok')
  })
  test('sin apto medico cargado -> no entra y no descuenta', async () => {
    const c = await mkCliente(30000016)
    await q(`UPDATE clientes SET venc_ficha_medica = NULL WHERE id_cliente=$1`, [c.id_cliente])
    const r = await verificar('30000016')
    assert.equal(r.body.permitido, false); assert.equal(r.body.motivo, 'sin_apto')
    const [s] = await q(`SELECT entradas_restantes FROM suscripciones WHERE id_suscripcion=$1`, [c.id_suscripcion])
    assert.equal(Number(s.entradas_restantes), 4)
  })
  test('doble pasada seguida consume 1 sola entrada', async () => {
    const c = await mkCliente(30000012, { entradas: 8 })
    await verificar('30000012'); await verificar('30000012')
    const [s] = await q(`SELECT entradas_restantes FROM suscripciones WHERE id_suscripcion=$1`, [c.id_suscripcion])
    assert.equal(Number(s.entradas_restantes), 7, 'dos escaneos consecutivos descontaron 2 entradas')
  })
  test('concurrencia: con 1 entrada, 8 escaneos simultaneos (5 rondas) cobran solo 1 (el resto son reingresos) y no dejan entradas negativas', async () => {
    let peor = 1, minRest = 1
    for (let i = 0; i < 5; i++) {
      const dni = 30000100 + i
      const c = await mkCliente(dni, { entradas: 1 })
      const rs = await Promise.all(Array.from({ length: 8 }, () => verificar(String(dni))))
      peor = Math.max(peor, rs.filter(r => r.body.motivo === 'ok').length)
      assert.ok(rs.every(r => r.body.motivo === 'ok' || r.body.motivo === 'reingreso'), rs.map(r => r.body.motivo).join(','))
      const [s] = await q('SELECT entradas_restantes FROM suscripciones WHERE id_suscripcion=$1', [c.id_suscripcion])
      minRest = Math.min(minRest, Number(s.entradas_restantes))
    }
    assert.equal(peor, 1, 'max autorizados en una ronda=' + peor + ', min entradas_restantes=' + minRest)
    assert.ok(minRest >= 0, 'entradas_restantes=' + minRest)
  })
})

describe('acceso: historial y registrar-entrada', () => {
  test('historial: 401 sin token, 403 profesor, 200 recepcion', async () => {
    const [c] = await q(`SELECT id_cliente FROM clientes LIMIT 1`)
    assert.equal((await api('GET', `/api/acceso/historial/${c.id_cliente}`)).status, 401)
    assert.equal((await api('GET', `/api/acceso/historial/${c.id_cliente}`, { token: prof })).status, 403)
    assert.equal((await api('GET', `/api/acceso/historial/${c.id_cliente}`, { token: recep })).status, 200)
  })
  test('BUG: historial con id no numerico deberia ser 400, no 500', async () => {
    const r = await api('GET', '/api/acceso/historial/abc', { token: recep })
    assert.ok(r.status < 500, `devolvio ${r.status}`)
  })
  test('registrar-entrada: descuenta sin pasar de 0, 404 inexistente, 400 tipo invalido', async () => {
    const c = await mkCliente(30000020, { entradas: 1 })
    const a = await api('POST', '/api/acceso/registrar-entrada', { token: recep, body: { id_suscripcion: c.id_suscripcion } })
    const b = await api('POST', '/api/acceso/registrar-entrada', { token: recep, body: { id_suscripcion: c.id_suscripcion } })
    assert.equal(Number(a.body.entradas_restantes), 0); assert.equal(Number(b.body.entradas_restantes), 0)
    assert.equal((await api('POST', '/api/acceso/registrar-entrada', { token: recep, body: { id_suscripcion: 99999 } })).status, 404)
    assert.equal((await api('POST', '/api/acceso/registrar-entrada', { token: recep, body: { id_suscripcion: 'x' } })).status, 400)
  })
  test('RIESGO: registrar-entrada descuenta sin validar pago ni deja registro en asistencia_cliente (no auditable)', async () => {
    const c = await mkCliente(30000021, { entradas: 5, pago: false })
    await api('POST', '/api/acceso/registrar-entrada', { token: recep, body: { id_suscripcion: c.id_suscripcion } })
    const n = (await q(`SELECT count(*)::int n FROM asistencia_cliente WHERE id_cliente=$1`, [c.id_cliente]))[0].n
    assert.equal(n, 1, 'no hay auditoria de la entrada manual')
  })
})

describe('acceso: sin AGENT_API_KEY configurada', () => {
  test('sin AGENT_API_KEY se rechaza todo (503), no queda abierto', async () => {
    const { verificarClaveAgente } = await import('../../src/hooks/claveAgente.js')
    const antes = process.env.AGENT_API_KEY
    delete process.env.AGENT_API_KEY
    let code, pasó = false
    const reply = { code: (c) => { code = c; return reply }, send: () => reply }
    verificarClaveAgente({ headers: {}, log: { error() {} } }, reply, () => { pasó = true })
    process.env.AGENT_API_KEY = antes
    assert.equal(pasó, false); assert.equal(code, 503)
  })
})
