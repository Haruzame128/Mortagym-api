// Inscripción pública por link (POST /api/publico/inscripcion).
// Requiere la BD embebida levantada: TEST_PG_PORT=54332 node test/db-up.mjs
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setup, api } from './helpers.mjs'

const TOKEN = 'link-secreto-de-prueba'
let S
before(async () => {
  S = await setup({ catalogo: false, env: { INSCRIPCION_PUBLICA_TOKEN: TOKEN, INSCRIPCION_PUBLICA_ORIGEN: 'jardin',
    INSCRIPCION_PUBLICA_MAX_INTENTOS: '30' } })
})
after(async () => { await S.close() })

const P = '/api/publico/inscripcion'
let n = 0
const valido = (extra = {}) => {
  n++
  return {
    token: TOKEN, dni: 50000000 + n, nombre_apellido: `Nene ${n}`, fecha_nac: '2021-05-10',
    telefono: '3815551234', tutor_nombre: 'Mamá Prueba', tutor_dni: 30000000 + n, tutor_parentesco: 'Madre',
    declaracion: true, ...extra,
  }
}

test('estado: token válido abre, inválido o ausente 404', async () => {
  assert.equal((await api('GET', `${P}/estado?t=${TOKEN}`)).status, 200)
  assert.equal((await api('GET', `${P}/estado?t=otro`)).status, 404)
  assert.equal((await api('GET', `${P}/estado`)).status, 404)
})

test('alta: crea usuario Cliente + cliente con tutor, origen y ficha, sin inscripciones', async () => {
  const body = valido({ ficha_medica: { alergico: true, alergicoDetalle: 'Penicilina', altura: 1.1 } })
  const r = await api('POST', P, { body })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const { rows: [c] } = await S.c.query(`
    SELECT c.*, u.rol_u, u.activo_u FROM clientes c JOIN usuarios u USING (id_usuario) WHERE u.dni_u = $1`, [body.dni])
  assert.equal(c.rol_u, 'Cliente')
  assert.equal(c.nomap_c, body.nombre_apellido)
  assert.equal(c.tutor_nombre_c, 'Mamá Prueba')
  assert.equal(c.tutor_dni_c, body.tutor_dni)
  assert.equal(c.tutor_parentesco_c, 'Madre')
  assert.equal(c.origen_c, 'jardin')
  assert.equal(c.venc_ficha_medica, null)
  const { rows: [f] } = await S.c.query(`SELECT alergico, alergico_det FROM ficha_medica WHERE id_cliente = $1`, [c.id_cliente])
  assert.deepEqual(f, { alergico: true, alergico_det: 'Penicilina' })
  const { rows: [i] } = await S.c.query(`SELECT count(*)::int n FROM inscripcion WHERE id_cliente = $1`, [c.id_cliente])
  assert.equal(i.n, 0)
  // la respuesta no devuelve ids internos
  assert.equal(r.body.id_cliente, undefined)
})

test('alta: el admin lo ve en el listado con origen', async () => {
  const body = valido()
  assert.equal((await api('POST', P, { body })).status, 201)
  const lista = await api('GET', '/api/admin/clientes', { token: S.admin })
  const fila = lista.body.find(c => c.dni_u === body.dni)
  assert.equal(fila.origen_c, 'jardin')
})

test('seguridad: token inválido 404 y no crea nada', async () => {
  const body = valido({ token: 'otro' })
  assert.equal((await api('POST', P, { body })).status, 404)
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM usuarios WHERE dni_u = $1`, [body.dni])
  assert.equal(rows[0].n, 0)
})

test('seguridad: ignora contrasena / inscripciones / venc_ficha_medica enviados de más', async () => {
  const body = valido({ contrasena: 'hackeo', venc_ficha_medica: '2099-01-01', inscripciones: [{ id_actividad: 1 }], origen: 'x' })
  assert.equal((await api('POST', P, { body })).status, 201)
  // la contraseña es el DNI, no la enviada
  assert.equal((await api('POST', '/api/auth/login', { body: { dni: body.dni, contrasena: 'hackeo' } })).status, 401)
  assert.equal((await api('POST', '/api/auth/login', { body: { dni: body.dni, contrasena: String(body.dni) } })).status, 200)
  const { rows: [c] } = await S.c.query(`SELECT c.venc_ficha_medica, c.origen_c FROM clientes c JOIN usuarios u USING (id_usuario) WHERE u.dni_u = $1`, [body.dni])
  assert.deepEqual(c, { venc_ficha_medica: null, origen_c: 'jardin' })
})

test('validación: campos obligatorios, declaración, teléfono, DNIs, fecha', async () => {
  for (const campo of ['dni', 'nombre_apellido', 'fecha_nac', 'telefono', 'tutor_nombre', 'tutor_dni', 'tutor_parentesco', 'declaracion']) {
    const body = valido(); delete body[campo]
    assert.equal((await api('POST', P, { body })).status, 400, `falta ${campo}`)
  }
  assert.equal((await api('POST', P, { body: valido({ declaracion: false }) })).status, 400)
  assert.equal((await api('POST', P, { body: valido({ nombre_apellido: '   ' }) })).status, 400)
  assert.equal((await api('POST', P, { body: valido({ telefono: '12-34' }) })).status, 400)
  assert.equal((await api('POST', P, { body: valido({ tel_emergencia: 'abc' }) })).status, 400)
  assert.equal((await api('POST', P, { body: valido({ tel_emergencia: '' }) })).status, 201)
  assert.equal((await api('POST', P, { body: valido({ dni: 123 }) })).status, 400)
  assert.equal((await api('POST', P, { body: valido({ fecha_nac: '2999-01-01' }) })).status, 400)
  const b = valido(); b.tutor_dni = b.dni
  assert.equal((await api('POST', P, { body: b })).status, 400)
})

test('DNI ya registrado -> 409 y no duplica', async () => {
  const body = valido()
  assert.equal((await api('POST', P, { body })).status, 201)
  const r = await api('POST', P, { body: { ...body, nombre_apellido: 'Otro' } })
  assert.equal(r.status, 409)
  // también choca con usuarios no-cliente (el admin tiene DNI 1... fuera de rango; probamos con un staff de DNI válido)
  await S.c.query(`INSERT INTO usuarios (dni_u, password_u, rol_u, activo_u) VALUES (40111222, 'x', 'Recepcion', true)`)
  assert.equal((await api('POST', P, { body: valido({ dni: 40111222 }) })).status, 409)
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM usuarios WHERE dni_u = $1`, [body.dni])
  assert.equal(rows[0].n, 1)
})

test('admin: PUT guarda datos del tutor', async () => {
  const body = valido()
  await api('POST', P, { body })
  const { rows: [c] } = await S.c.query(`SELECT c.id_cliente FROM clientes c JOIN usuarios u USING (id_usuario) WHERE u.dni_u = $1`, [body.dni])
  const r = await api('PUT', `/api/admin/clientes/${c.id_cliente}`, { token: S.admin, body: { tutor_parentesco: 'Padre' } })
  assert.equal(r.status, 200)
  assert.equal(r.body.tutor_parentesco_c, 'Padre')
  assert.equal(r.body.tutor_nombre_c, 'Mamá Prueba')
})

test('rate limit: superar el máximo de envíos en la ventana -> 429', async () => {
  let ultimo
  for (let i = 0; i < 40; i++) ultimo = (await api('POST', P, { body: valido({ token: 'x' }) })).status
  assert.equal(ultimo, 429)
})
