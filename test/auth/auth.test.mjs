// Tests de autenticación / JWT / permisos / roles / usuarios. Solo local (BD embebida, puerto 54331).
// Los tests con prefijo "BUG" describen el comportamiento CORRECTO esperado: fallan mientras el bug exista.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcrypt'
import pg from 'pg'

process.env.TEST_PG_PORT = '54331'
const { startTestDb, TEST_DB } = await import('../db-up.mjs')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const API = 'http://127.0.0.1:3101'
const SECRET = 'test-secret'
let pgServer, srv, db

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const hs256 = (payload, secret = SECRET) => {
  const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64(payload)
  return `${h}.${p}.${crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`
}
const now = () => Math.floor(Date.now() / 1000)

async function http(method, url, { token, body, headers = {}, raw } = {}) {
  const h = { ...headers }
  if (token) h.authorization = `Bearer ${token}`
  if (body !== undefined && !raw && method !== 'GET') h['content-type'] = 'application/json'
  const r = await fetch(API + url, { method, headers: h, body: method === 'GET' || method === 'HEAD' ? undefined : (raw ?? (body !== undefined ? JSON.stringify(body) : undefined)) })
  const t = await r.text()
  let json; try { json = JSON.parse(t) } catch { json = t }
  return { status: r.status, body: json, headers: r.headers }
}
const login = async (dni, contrasena) => http('POST', '/api/auth/login', { body: { dni, contrasena } })
const tok = async (dni, pw = 'clave1234') => (await login(dni, pw)).body.token

before(async () => {
  pgServer = await startTestDb()
  db = new pg.Client(TEST_DB); await db.connect()
  const hash = await bcrypt.hash('clave1234', 4)
  for (const [n, sis] of [['Administrador', true], ['Recepcion', true], ['Cliente', true], ['Profesor', true], ['Medico', true], ['Gestor', false], ['Inactivo', false]])
    await db.query(`INSERT INTO roles (nombre_rol, es_sistema, activo) VALUES ($1,$2,$3)`, [n, sis, n !== 'Inactivo'])
  for (const [c, m] of [['usuarios.ver', 'usuarios'], ['usuarios.gestionar', 'usuarios'], ['servicios.ver', 'servicios']])
    await db.query(`INSERT INTO permisos (clave, modulo) VALUES ($1,$2)`, [c, m])
  const grant = (rol, clave) => db.query(`INSERT INTO rol_permisos SELECT r.id_rol, p.id_permiso FROM roles r, permisos p WHERE r.nombre_rol=$1 AND p.clave=$2`, [rol, clave])
  for (const r of ['Administrador', 'Gestor']) { await grant(r, 'usuarios.ver'); await grant(r, 'usuarios.gestionar') }
  const users = [[1001, 'Administrador', true, 'Admin Uno'], [1002, 'Recepcion', true, 'Recep'], [1003, 'Cliente', true, 'Cli'],
    [1004, 'Profesor', true, 'Prof'], [1005, 'Gestor', true, 'Gestor'], [1006, 'Cliente', false, 'Cli Inactivo'], [1007, 'Administrador', true, 'Admin Dos']]
  for (const [dni, rol, act, nom] of users)
    await db.query(`INSERT INTO usuarios (dni_u, password_u, rol_u, activo_u, nombre_u) VALUES ($1,$2,$3,$4,$5)`, [dni, hash, rol, act, nom])
  await db.query(`INSERT INTO v_usuarios_admin (id_usuario, dni_u, rol_u, activo_u, nombre, cantidad_permisos) SELECT id_usuario, dni_u, rol_u, activo_u, nombre_u, 0 FROM usuarios`)

  srv = spawn(process.execPath, ['src/server.js'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, DB_HOST: '127.0.0.1', DB_PORT: '54331', DB_NAME: 'mortagym_test', DB_USER: 'postgres', DB_PASS: 'postgres',
      JWT_SECRET: SECRET, AGENT_API_KEY: 'test-key', CORS_ORIGIN: 'http://localhost:5173', PORT: '3101', HOST: '127.0.0.1' },
  })
  for (let i = 0; i < 60; i++) { try { if ((await fetch(API + '/health')).ok) return } catch {} await new Promise(r => setTimeout(r, 500)) }
  throw new Error('server no arrancó')
})

after(async () => {
  srv?.kill(); await db?.end().catch(() => {}); await pgServer?.stop().catch(() => {})
  await new Promise(r => setTimeout(r, 1500)); fs.rmSync(path.join(root, 'test', '.pgdata-54331'), { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
})

const id = async (dni) => (await db.query(`SELECT id_usuario FROM usuarios WHERE dni_u=$1`, [dni])).rows[0].id_usuario
const idRol = async (n) => (await db.query(`SELECT id_rol FROM roles WHERE nombre_rol=$1`, [n])).rows[0].id_rol
// fuerza recarga del cache de permisos del server (crear un rol invalida el cache)
let seq = 0
const invalidar = async () => http('POST', '/api/admin/roles', { token: await tok(1001), body: { nombre_rol: 'tmp-inv-' + (++seq) } })

// ---------------- LOGIN ----------------
test('login ok devuelve token y user, sin password', async () => {
  const r = await login(1001, 'clave1234')
  assert.equal(r.status, 200)
  assert.ok(r.body.token); assert.equal(r.body.user.rol, 'Administrador')
  assert.ok(!JSON.stringify(r.body).includes('password'))
})
test('login: password incorrecta y DNI inexistente dan 401 con el mismo mensaje', async () => {
  const a = await login(1001, 'mala-clave'), b = await login(9999999, 'clave1234')
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.deepEqual(a.body, b.body)
})
test('login: usuario inactivo no obtiene token', async () => {
  const r = await login(1006, 'clave1234'); assert.ok([401, 403].includes(r.status)); assert.ok(!r.body.token)
})
test('BUG(bajo): usuario inactivo con password INCORRECTA deberia dar 401 como cualquiera (no revelar estado)', async () => {
  const r = await login(1006, 'incorrecta-xx'); assert.equal(r.status, 401)
})
test('login: validacion de inputs -> 400', async () => {
  for (const body of [{}, { dni: 1001 }, { contrasena: 'abcd' }, { dni: 'abc', contrasena: 'clave1234' }, { dni: 1001, contrasena: 'abc' }, { dni: 1001, contrasena: { $ne: 1 } }])
    assert.equal((await http('POST', '/api/auth/login', { body })).status, 400, JSON.stringify(body))
})
test('login: cuerpo roto / content-type erroneo no dan 500', async () => {
  assert.ok((await http('POST', '/api/auth/login', { raw: '{bad', headers: { 'content-type': 'application/json' } })).status < 500)
  assert.ok((await http('POST', '/api/auth/login', { raw: 'dni=1', headers: { 'content-type': 'text/plain' } })).status < 500)
})
test('login: SQLi en contrasena no autentica', async () => {
  assert.equal((await login(1001, "' OR '1'='1")).status, 401)
})
test('BUG(medio): login con DNI fuera de rango int4 devuelve 4xx (no 500)', async () => {
  const r = await login(99999999999, 'clave1234'); assert.ok(r.status < 500, `status ${r.status}`)
})
test('login: contrasenas guardadas con bcrypt (no texto plano)', async () => {
  const { rows } = await db.query(`SELECT password_u FROM usuarios WHERE dni_u=1001`)
  assert.match(rows[0].password_u, /^\$2[aby]\$/)
})
test('login: limite de intentos (20 fallos seguidos terminan en 429; otro DNI no se ve afectado)', async () => {
  // DNI propio: el bloqueo es por IP + DNI y dura 15 minutos
  let got429 = false
  for (let i = 0; i < 20; i++) if ((await login(4242, 'x' + i + 'xxxx')).status === 429) got429 = true
  assert.ok(got429, 'no hay limite de intentos')
  assert.equal((await login(1001, 'clave1234')).status, 200, 'el bloqueo de un DNI no afecta a otro')
})

// ---------------- JWT ----------------
test('rutas protegidas sin token / token basura -> 401', async () => {
  for (const u of ['/api/auth/me', '/api/admin/usuarios', '/api/admin/roles', '/api/admin/permisos', '/api/perfil/me', '/api/admin/clientes'])
    assert.equal((await http('GET', u)).status, 401, u)
  assert.equal((await http('GET', '/api/auth/me', { token: 'abc.def.ghi' })).status, 401)
  assert.equal((await http('GET', '/api/auth/me', { headers: { authorization: 'Basic xxx' } })).status, 401)
})
test('JWT firmado con otro secreto -> 401', async () => {
  const t = hs256({ id: 1, rol: 'Administrador', iat: now() }, 'otro-secreto')
  assert.equal((await http('GET', '/api/admin/usuarios', { token: t })).status, 401)
})
test('JWT alg=none -> 401', async () => {
  const t = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: 1, rol: 'Administrador' })}.`
  assert.equal((await http('GET', '/api/admin/usuarios', { token: t })).status, 401)
})
test('JWT expirado -> 401', async () => {
  const t = hs256({ id: 1, rol: 'Administrador', iat: now() - 100, exp: now() - 10 })
  assert.equal((await http('GET', '/api/admin/usuarios', { token: t })).status, 401)
})
test('el token trae exp (8h)', async () => {
  const t = await tok(1001); const p = JSON.parse(Buffer.from(t.split('.')[1], 'base64url'))
  assert.equal(p.exp - p.iat, 8 * 3600)
})
test('BUG(medio): usuario desactivado conserva acceso con su token ya emitido', async () => {
  const t = await tok(1002)
  assert.equal((await http('GET', '/api/admin/clientes', { token: t })).status, 200)
  await db.query(`UPDATE usuarios SET activo_u=false WHERE dni_u=1002`)
  const r = await http('GET', '/api/admin/clientes', { token: t })
  await db.query(`UPDATE usuarios SET activo_u=true WHERE dni_u=1002`)
  assert.equal(r.status, 401, `token de usuario inactivo sigue valido (status ${r.status})`)
})
test('BUG(medio): cambio de rol no se refleja hasta que el token expira (rol sale del JWT)', async () => {
  const t = await tok(1004) // Profesor
  await db.query(`UPDATE usuarios SET rol_u='Cliente' WHERE dni_u=1004`)
  const r = await http('GET', '/api/profesor/perfil', { token: t })
  await db.query(`UPDATE usuarios SET rol_u='Profesor' WHERE dni_u=1004`)
  assert.equal(r.status, 403, `status ${r.status}`)
})
test('BUG(bajo): token de usuario inexistente -> /auth/me responde 401 (hoy 200 con cuerpo vacio)', async () => {
  const t = hs256({ id: 987654, dni: 1, rol: 'Administrador', iat: now(), exp: now() + 600 })
  const r = await http('GET', '/api/auth/me', { token: t }); assert.equal(r.status, 401, `status ${r.status}`)
})
test('el rol del token se ignora: manda el de la BD (un Cliente con rol Administrador en el token no entra)', async () => {
  const cli = await id(1003)
  for (const rol of ['Administrador', 'Superman', undefined]) {
    const t = hs256({ id: cli, ...(rol ? { rol } : {}), iat: now(), exp: now() + 600 })
    assert.equal((await http('GET', '/api/admin/usuarios', { token: t })).status, 403, `rol en token: ${rol}`)
  }
})
test('JWT con id no numerico -> 401 (no 500)', async () => {
  const t = hs256({ id: 'abc', rol: 'Administrador', iat: now(), exp: now() + 600 })
  assert.equal((await http('GET', '/api/admin/usuarios', { token: t })).status, 401)
})

// ---------------- ROLES / PERMISOS (acceso) ----------------
test('rol sin permiso (Recepcion/Cliente/Profesor) -> 403 en admin usuarios/roles/permisos', async () => {
  for (const dni of [1002, 1003, 1004]) {
    const t = await tok(dni)
    for (const [m, u] of [['GET', '/api/admin/usuarios'], ['GET', '/api/admin/roles'], ['GET', '/api/admin/permisos'], ['POST', '/api/admin/usuarios'], ['POST', '/api/admin/roles']])
      assert.equal((await http(m, u, { token: t, body: m === 'POST' ? (u.endsWith('roles') ? { nombre_rol: 'ZzRol' } : { dni: 8123, nombre: 'Zzz', rol: 'Recepcion' }) : undefined })).status, 403, `${dni} ${m} ${u}`)
  }
})
test('Cliente no accede a rutas de otros roles; Admin no accede a /perfil (solo Cliente)', async () => {
  const t = await tok(1003)
  for (const u of ['/api/admin/clientes', '/api/profesor/alumnos', '/api/medico/revisiones', '/api/nutricion/clientes', '/api/admin/ficha-config'])
    assert.equal((await http('GET', u, { token: t })).status, 403, u)
  assert.equal((await http('GET', '/api/perfil/me', { token: await tok(1001) })).status, 403)
})
test('Administrador lista permisos y roles (200)', async () => {
  const t = await tok(1001)
  const p = await http('GET', '/api/admin/permisos', { token: t }); assert.equal(p.status, 200); assert.ok(p.body.usuarios)
  assert.equal((await http('GET', '/api/admin/roles', { token: t })).status, 200)
})
test('authorize por nombre: Gestor (custom) no pasa donde se exige Administrador', async () => {
  assert.equal((await http('GET', '/api/admin/ficha-config', { token: await tok(1005) })).status, 403)
})
test('cache de permisos: quitar permiso a un rol via PATCH /roles surte efecto inmediato', async () => {
  const adm = await tok(1001), ges = await tok(1005)
  assert.equal((await http('GET', '/api/admin/usuarios', { token: ges })).status, 200)
  const rid = await idRol('Gestor')
  assert.equal((await http('PATCH', `/api/admin/roles/${rid}`, { token: adm, body: { permisos: ['servicios.ver'] } })).status, 200)
  assert.equal((await http('GET', '/api/admin/usuarios', { token: ges })).status, 403)
  await http('PATCH', `/api/admin/roles/${rid}`, { token: adm, body: { permisos: ['usuarios.ver', 'usuarios.gestionar'] } })
  assert.equal((await http('GET', '/api/admin/usuarios', { token: ges })).status, 200)
})
test('rol desactivado pierde sus permisos', async () => {
  await db.query(`UPDATE roles SET activo=false WHERE nombre_rol='Gestor'`)
  await invalidar()
  const r = await http('GET', '/api/admin/usuarios', { token: await tok(1005) })
  await db.query(`UPDATE roles SET activo=true WHERE nombre_rol='Gestor'`)
  await invalidar()
  assert.equal(r.status, 403)
})

// ---------------- ESCALADA DE PRIVILEGIOS ----------------
test('no se puede crear usuario con rol Cliente/Profesor/inexistente/inactivo desde admin', async () => {
  const t = await tok(1001)
  for (const rol of ['Cliente', 'Profesor', 'NoExiste', 'Inactivo'])
    assert.equal((await http('POST', '/api/admin/usuarios', { token: t, body: { dni: 5000 + rol.length, nombre: 'Zz', rol } })).status, 400, rol)
})
test('PATCH /usuarios/:id/rol: no cambiar el propio rol; rol invalido 400', async () => {
  const t = await tok(1001)
  assert.equal((await http('PATCH', `/api/admin/usuarios/${await id(1001)}/rol`, { token: t, body: { rol: 'Recepcion' } })).status, 400)
  assert.equal((await http('PATCH', `/api/admin/usuarios/${await id(1002)}/rol`, { token: t, body: { rol: 'Fantasma' } })).status, 400)
})
test('no puede desactivarse a si mismo', async () => {
  assert.equal((await http('PATCH', `/api/admin/usuarios/${await id(1001)}/estado`, { token: await tok(1001), body: { activo: false } })).status, 400)
})
test('mass-assignment: campos extra en alta de usuario/rol no se aplican', async () => {
  const t = await tok(1001)
  const r = await http('POST', '/api/admin/usuarios', { token: t, body: { dni: 7001, nombre: 'Mass', rol: 'Recepcion', contrasena: 'abcd1234', activo_u: false, password_u: 'plain', id_usuario: 99999 } })
  assert.equal(r.status, 201); assert.equal(r.body.activo_u, true); assert.notEqual(Number(r.body.id_usuario), 99999)
  const { rows: [u] } = await db.query(`SELECT password_u FROM usuarios WHERE dni_u=7001`); assert.match(u.password_u, /^\$2/)
  const ro = await http('POST', '/api/admin/roles', { token: t, body: { nombre_rol: 'RolMass', es_sistema: true } })
  assert.equal(ro.status, 201)
  assert.equal((await db.query(`SELECT es_sistema FROM roles WHERE nombre_rol='RolMass'`)).rows[0].es_sistema, false)
})
test('alta de usuario: duplicado 409, nombre corto / dni string / clave corta -> 400', async () => {
  const t = await tok(1001)
  assert.equal((await http('POST', '/api/admin/usuarios', { token: t, body: { dni: 1001, nombre: 'Dup', rol: 'Recepcion' } })).status, 409)
  assert.equal((await http('POST', '/api/admin/usuarios', { token: t, body: { dni: 7100, nombre: 'a', rol: 'Recepcion' } })).status, 400)
  assert.equal((await http('POST', '/api/admin/usuarios', { token: t, body: { dni: 'x', nombre: 'Abc', rol: 'Recepcion' } })).status, 400)
  assert.equal((await http('POST', '/api/admin/usuarios', { token: t, body: { dni: 7101, nombre: 'Abc', rol: 'Recepcion', contrasena: '123' } })).status, 400)
})
test('reset-password: hashea, login nuevo funciona y el viejo no', async () => {
  const t = await tok(1001), uid = await id(1007)
  const r = await http('POST', `/api/admin/usuarios/${uid}/reset-password`, { token: t, body: { contrasena: 'nuevaClave9' } })
  assert.equal(r.status, 200); assert.equal(r.body.contrasena_temporal, undefined)
  assert.equal((await login(1007, 'nuevaClave9')).status, 200); assert.equal((await login(1007, 'clave1234')).status, 401)
  await http('POST', `/api/admin/usuarios/${uid}/reset-password`, { token: t, body: { contrasena: 'clave1234' } })
})
test('BUG(alto): Gestor (usuarios.gestionar) NO deberia poder tomar la cuenta de un Administrador (reset-password)', async () => {
  const ges = await tok(1005), uid = await id(1007)
  const r = await http('POST', `/api/admin/usuarios/${uid}/reset-password`, { token: ges, body: { contrasena: 'takeover99' } })
  const ok = (await login(1007, 'takeover99')).status === 200
  await db.query(`UPDATE usuarios SET password_u=$1 WHERE dni_u=1007`, [await bcrypt.hash('clave1234', 4)])
  assert.ok(!ok && r.status === 403, `reset-password sobre Administrador => ${r.status}; login con clave impuesta: ${ok}`)
})
test('BUG(alto): Gestor puede crear Administradores (escalada de privilegios)', async () => {
  const r = await http('POST', '/api/admin/usuarios', { token: await tok(1005), body: { dni: 7200, nombre: 'Backdoor', rol: 'Administrador', contrasena: 'abcd1234' } })
  assert.equal(r.status, 403, `Gestor creo un Administrador (status ${r.status})`)
})
test('BUG(alto): Gestor puede auto-otorgarse permisos editando su propio rol (PATCH /roles/:id)', async () => {
  const rid = await idRol('Gestor')
  const x = await http('PATCH', `/api/admin/roles/${rid}`, { token: await tok(1005), body: { permisos: ['usuarios.ver', 'usuarios.gestionar', 'servicios.ver'] } })
  await db.query(`DELETE FROM rol_permisos WHERE id_rol=$1 AND id_permiso=(SELECT id_permiso FROM permisos WHERE clave='servicios.ver')`, [rid])
  await invalidar()
  assert.equal(x.status, 403, `Gestor modifico su propio rol (status ${x.status})`)
})
test('BUG(alto): se puede renombrar un rol de sistema (Administrador) -> rompe authorize("Administrador") / lockout', async () => {
  const rid = await idRol('Administrador')
  const x = await http('PATCH', `/api/admin/roles/${rid}`, { token: await tok(1001), body: { nombre_rol: 'AdminX' } })
  await db.query(`UPDATE roles SET nombre_rol='Administrador' WHERE id_rol=$1`, [rid])
  await invalidar()
  assert.equal(x.status, 409, `renombrar rol de sistema => ${x.status}`)
})
test('BUG(alto): se puede quitar usuarios.gestionar al rol Administrador (lockout; en el schema local faltan los triggers P0001)', async () => {
  const rid = await idRol('Administrador')
  const x = await http('PATCH', `/api/admin/roles/${rid}`, { token: await tok(1001), body: { permisos: [] } })
  await db.query(`INSERT INTO rol_permisos SELECT $1, id_permiso FROM permisos WHERE clave IN ('usuarios.ver','usuarios.gestionar') ON CONFLICT DO NOTHING`, [rid])
  await invalidar()
  assert.ok(x.status >= 400 && x.status < 500, `vaciar permisos de Administrador => ${x.status}`)
})
test('DELETE rol de sistema 409; rol con usuarios 409; rol custom vacio OK', async () => {
  const t = await tok(1001)
  assert.equal((await http('DELETE', `/api/admin/roles/${await idRol('Administrador')}`, { token: t })).status, 409)
  assert.equal((await http('DELETE', `/api/admin/roles/${await idRol('Gestor')}`, { token: t })).status, 409)
  assert.equal((await http('DELETE', `/api/admin/roles/${await idRol('RolMass')}`, { token: t })).status, 200)
})
test('roles: validacion (nombre corto/largo, duplicado 409, permisos no array)', async () => {
  const t = await tok(1001)
  assert.equal((await http('POST', '/api/admin/roles', { token: t, body: { nombre_rol: 'a' } })).status, 400)
  assert.equal((await http('POST', '/api/admin/roles', { token: t, body: { nombre_rol: 'x'.repeat(31) } })).status, 400)
  assert.equal((await http('POST', '/api/admin/roles', { token: t, body: { nombre_rol: 'Gestor' } })).status, 409)
})
test('BUG(bajo): IDs no numericos en /:id devuelven 4xx (hoy 500)', async () => {
  const t = await tok(1001)
  for (const [m, u, b] of [['GET', '/api/admin/usuarios/abc'], ['PATCH', '/api/admin/usuarios/abc', { nombre: 'Zzz' }], ['PATCH', '/api/admin/roles/abc', {}], ['DELETE', '/api/admin/roles/abc']]) {
    const r = await http(m, u, { token: t, body: b }); assert.ok(r.status < 500, `${m} ${u} => ${r.status}`)
  }
})
test('GET /usuarios: SQLi en buscar/rol no rompe (parametrizado)', async () => {
  const t = await tok(1001)
  const r = await http('GET', `/api/admin/usuarios?buscar=${encodeURIComponent("'; DROP TABLE usuarios;--")}&rol=${encodeURIComponent("x' OR '1'='1")}`, { token: t })
  assert.equal(r.status, 200); assert.equal(r.body.length, 0)
  assert.ok((await db.query(`SELECT 1 FROM usuarios`)).rowCount > 0)
})
test('respuestas de /usuarios no exponen hash de contrasena', async () => {
  const r = await http('GET', '/api/admin/usuarios', { token: await tok(1001) })
  assert.ok(!JSON.stringify(r.body).includes('$2b$'))
})

// ---------------- OTRAS RUTAS ----------------
test('BUG(medio): DELETE /reservas/musculacion/:id valida rol solo para Cliente; un Profesor llega a buscar la reserva (404) en vez de 403', async () => {
  const r = await http('DELETE', '/api/reservas/musculacion/999999', { token: await tok(1004) })
  assert.equal(r.status, 403, `Profesor => ${r.status}`)
})
test('agente: /api/acceso/verificar y exportar-huellas exigen x-agent-key', async () => {
  assert.equal((await http('POST', '/api/acceso/verificar', { body: { dni: 1003 } })).status, 401)
  assert.equal((await http('GET', '/api/clientes/exportar-huellas')).status, 401)
  assert.equal((await http('GET', '/api/clientes/exportar-huellas', { headers: { 'x-agent-key': 'mala' } })).status, 401)
  assert.equal((await http('GET', '/api/clientes/exportar-huellas', { headers: { 'x-agent-key': 'test-key' } })).status, 200)
})
test('BUG(bajo): CORS no deberia reflejar origenes ajenos con credentials (server.js usa origin:true, ignora CORS_ORIGIN)', async () => {
  const r = await http('GET', '/health', { headers: { origin: 'http://evil.example' } })
  assert.notEqual(r.headers.get('access-control-allow-origin'), 'http://evil.example')
})
test('errores 500 no filtran detalles internos', async () => {
  const r = await login(99999999999, 'clave1234')
  assert.ok(!/integer|out of range|select/i.test(JSON.stringify(r.body)), JSON.stringify(r.body))
})
