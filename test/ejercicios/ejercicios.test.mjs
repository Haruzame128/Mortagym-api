// Area: ejercicios/categorias/ficha-config/horarios/reservas/servicios/nutricion/medico.
// Requiere: TEST_PG_PORT=54334 node test/db-up.mjs corriendo. Puerto API 3104.
// Los tests que afirman el comportamiento CORRECTO fallan cuando hay un bug (ver reporte).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { api, q, fd, tok, jwt, setup, teardown, UP, BASE } from './helpers.mjs'

before(setup)
after(teardown)

// ---------- Categorias / ejercicios ----------
test('permisos: sin token 401, rol sin permiso 403', async () => {
  assert.equal((await api('GET', '/api/admin/ejercicios')).status, 401)
  assert.equal((await api('GET', '/api/admin/ejercicios', { token: tok.cli })).status, 403)
  assert.equal((await api('POST', '/api/admin/ejercicios', { token: tok.pro, body: { nombre: 'x', id_categoria: 1 } })).status, 403)
  assert.equal((await api('POST', '/api/admin/categorias-ejercicio', { token: tok.rec, body: { nombre: 'x' } })).status, 403)
  assert.equal((await api('DELETE', '/api/admin/categorias-ejercicio/1', { token: tok.pro })).status, 403)
  assert.equal((await api('GET', '/api/admin/ejercicios', { token: tok.pro })).status, 200)
})

test('categoria CRUD + duplicado 409', async () => {
  const c = await api('POST', '/api/admin/categorias-ejercicio', { token: tok.adm, body: { nombre: 'Pecho' } })
  assert.equal(c.status, 201)
  assert.equal((await api('POST', '/api/admin/categorias-ejercicio', { token: tok.adm, body: { nombre: 'Pecho' } })).status, 409)
  assert.equal((await api('POST', '/api/admin/categorias-ejercicio', { token: tok.adm, body: {} })).status, 400)
  const l = await api('GET', '/api/admin/categorias-ejercicio', { token: tok.adm })
  assert.ok(l.body.some(x => x.nombre_categoria === 'Pecho'))
})

test('categoria: nombre vacio/espacios rechazado', async () => {
  const r1 = await api('POST', '/api/admin/categorias-ejercicio', { token: tok.adm, body: { nombre: '' } })
  const r2 = await api('POST', '/api/admin/categorias-ejercicio', { token: tok.adm, body: { nombre: '   ' } })
  console.log('categoria vacia:', r1.status, 'espacios:', r2.status)
  assert.ok(r1.status >= 400 && r2.status >= 400)
})

test('categoria: nombre >50 chars no da 500', async () => {
  const r3 = await api('POST', '/api/admin/categorias-ejercicio', { token: tok.adm, body: { nombre: 'x'.repeat(60) } })
  console.log('>50:', r3.status)
  assert.ok(r3.status < 500)
})

test('ejercicio: nombre solo espacios rechazado', async () => {
  const e0 = await api('POST', '/api/admin/ejercicios', { token: tok.adm, body: { nombre: '  ', id_categoria: 1 } })
  console.log('ejercicio espacios:', e0.status)
  assert.ok(e0.status >= 400)
})

test('ejercicio: categoria inexistente no da 500', async () => {
  const e1 = await api('POST', '/api/admin/ejercicios', { token: tok.adm, body: { nombre: 'Press', id_categoria: 9999 } })
  console.log('categoria inexistente:', e1.status)
  assert.ok(e1.status < 500)
})

test('ejercicio nombre > 255 chars no da 500', async () => {
  const r = await api('POST', '/api/admin/ejercicios', { token: tok.adm, body: { nombre: 'x'.repeat(300), id_categoria: 1 } })
  assert.ok(r.status < 500, 'status ' + r.status)
})

test('ejercicio PUT: id inexistente 404', async () => {
  assert.equal((await api('PUT', '/api/admin/ejercicios/99999', { token: tok.adm, body: { nombre: 'x' } })).status, 404)
})
test('ejercicio PUT: id no numerico no da 500', async () => {
  const a = await api('PUT', '/api/admin/ejercicios/abc', { token: tok.adm, body: { nombre: 'x' } })
  assert.ok(a.status < 500, 'id no numerico -> ' + a.status)
})
test('ejercicio PUT: sin body no da 500', async () => {
  const c = await api('PUT', '/api/admin/ejercicios/1', { token: tok.adm })
  assert.ok(c.status < 500, 'PUT sin body -> ' + c.status)
})

test('ejercicio PUT: categoria inexistente / nombre objeto no dan 500', async () => {
  await q(`INSERT INTO ejercicios(nombre_e,id_categoria) VALUES ('Aux',1)`)
  const { rows: [e] } = await q(`SELECT id_ejercicio FROM ejercicios WHERE nombre_e='Aux'`)
  const a = await api('PUT', `/api/admin/ejercicios/${e.id_ejercicio}`, { token: tok.adm, body: { id_categoria: 9999 } })
  assert.ok(a.status < 500, 'categoria inexistente -> ' + a.status)
  const b = await api('PUT', `/api/admin/ejercicios/${e.id_ejercicio}`, { token: tok.adm, body: { nombre: { x: 1 } } })
  assert.ok(b.status < 500, 'nombre objeto -> ' + b.status)
})

test('activo: 400 sin campo, 404', async () => {
  assert.equal((await api('PUT', '/api/admin/ejercicios/1/activo', { token: tok.adm, body: {} })).status, 400)
  assert.equal((await api('PUT', '/api/admin/ejercicios/99999/activo', { token: tok.adm, body: { activo: false } })).status, 404)
})
test('activo: valor no booleano no da 500', async () => {
  const r = await api('PUT', '/api/admin/ejercicios/1/activo', { token: tok.adm, body: { activo: 'nope' } })
  assert.ok(r.status < 500, 'activo no booleano -> ' + r.status)
})

test('eliminar ejercicio usado en rutina => desactiva; no usado => borra', async () => {
  const { rows: [c] } = await q(`INSERT INTO categorias_ejercicio(nombre_categoria) VALUES ('CatDel1') RETURNING id_categoria`)
  const { rows: [eu] } = await q(`INSERT INTO ejercicios(nombre_e,id_categoria) VALUES ('Usado',$1) RETURNING id_ejercicio`, [c.id_categoria])
  const { rows: [en] } = await q(`INSERT INTO ejercicios(nombre_e,id_categoria) VALUES ('Libre',$1) RETURNING id_ejercicio`, [c.id_categoria])
  await q(`INSERT INTO rutinas(dia_r,id_ejercicio,series_r,repeticiones_r,peso_r) VALUES (1,$1,3,10,20)`, [eu.id_ejercicio])
  const d1 = await api('DELETE', `/api/admin/ejercicios/${eu.id_ejercicio}`, { token: tok.adm })
  assert.equal(d1.status, 200); assert.equal(d1.body.desactivado, true)
  assert.equal((await q(`SELECT activo_e FROM ejercicios WHERE id_ejercicio=$1`, [eu.id_ejercicio])).rows[0].activo_e, false)
  const d2 = await api('DELETE', `/api/admin/ejercicios/${en.id_ejercicio}`, { token: tok.adm })
  assert.equal(d2.body.eliminado, true)
  assert.equal((await q(`SELECT 1 FROM ejercicios WHERE id_ejercicio=$1`, [en.id_ejercicio])).rowCount, 0)
})

test('DELETE ejercicio inexistente => 404', async () => {
  const a = await api('DELETE', '/api/admin/ejercicios/99999', { token: tok.adm })
  console.log('DELETE ejercicio inexistente ->', a.status, JSON.stringify(a.body))
  assert.equal(a.status, 404)
})

test('eliminar categoria: vacia, libres, usados (409, parcial), inexistente', async () => {
  const mk = async (n) => (await q(`INSERT INTO categorias_ejercicio(nombre_categoria) VALUES ($1) RETURNING id_categoria`, [n])).rows[0].id_categoria
  const vac = await mk('Vacia')
  assert.equal((await api('DELETE', `/api/admin/categorias-ejercicio/${vac}`, { token: tok.adm })).status, 200)
  const lib = await mk('ConLibres')
  await q(`INSERT INTO ejercicios(nombre_e,id_categoria) VALUES ('a',$1),('b',$1)`, [lib])
  const r = await api('DELETE', `/api/admin/categorias-ejercicio/${lib}`, { token: tok.adm })
  assert.equal(r.status, 200); assert.equal(r.body.eliminados, 2)
  assert.equal((await q(`SELECT 1 FROM ejercicios WHERE id_categoria=$1`, [lib])).rowCount, 0)

  const uso = await mk('ConUsado')
  const { rows: [e1] } = await q(`INSERT INTO ejercicios(nombre_e,id_categoria) VALUES ('u',$1) RETURNING id_ejercicio`, [uso])
  await q(`INSERT INTO ejercicios(nombre_e,id_categoria) VALUES ('l',$1)`, [uso])
  await q(`INSERT INTO rutinas(dia_r,id_ejercicio,series_r,repeticiones_r,peso_r) VALUES (1,$1,3,10,20)`, [e1.id_ejercicio])
  const r2 = await api('DELETE', `/api/admin/categorias-ejercicio/${uso}`, { token: tok.adm })
  assert.equal(r2.status, 409); assert.equal(r2.body.desactivados, 1); assert.equal(r2.body.eliminados, 1)
  assert.equal((await q(`SELECT 1 FROM categorias_ejercicio WHERE id_categoria=$1`, [uso])).rowCount, 1)
  assert.equal((await q(`SELECT activo_e FROM ejercicios WHERE id_ejercicio=$1`, [e1.id_ejercicio])).rows[0].activo_e, false)
  assert.equal((await q(`SELECT 1 FROM rutinas WHERE id_ejercicio=$1`, [e1.id_ejercicio])).rowCount, 1)
  // quedo solo el ejercicio usado (el libre se borro pese al 409: no atomico)
  const { rows } = await q(`SELECT nombre_e FROM ejercicios WHERE id_categoria=$1`, [uso])
  assert.deepEqual(rows.map(x => x.nombre_e), ['u'])
  assert.equal((await api('DELETE', `/api/admin/categorias-ejercicio/${uso}`, { token: tok.adm })).status, 409)
})

test('DELETE categoria inexistente => 404', async () => {
  const r4 = await api('DELETE', '/api/admin/categorias-ejercicio/99999', { token: tok.adm })
  console.log('DELETE categoria inexistente ->', r4.status)
  assert.equal(r4.status, 404)
})
test('DELETE categoria id no numerico no da 500', async () => {
  const r5 = await api('DELETE', '/api/admin/categorias-ejercicio/abc', { token: tok.adm })
  assert.ok(r5.status < 500, 'id no numerico -> ' + r5.status)
})

test('GET ejercicios lista con categoria', async () => {
  const r = await api('GET', '/api/admin/ejercicios', { token: tok.adm })
  assert.equal(r.status, 200); assert.ok(r.body.every(e => 'categoria_e' in e))
})

// ---------- ficha-config ----------
test('ficha-config permisos y validacion', async () => {
  assert.equal((await api('GET', '/api/admin/ficha-config', { token: tok.rec })).status, 200)
  assert.equal((await api('GET', '/api/admin/ficha-config', { token: tok.cli })).status, 403)
  assert.equal((await api('PUT', '/api/admin/ficha-config', { token: tok.rec, body: { nombre_gimnasio: 'a', direccion: 'b', cuit: 'c', condiciones: 'd' } })).status, 403)
  assert.equal((await api('PUT', '/api/admin/ficha-config', { token: tok.adm, body: { nombre_gimnasio: '', direccion: 'b', cuit: 'c', condiciones: 'd' } })).status, 400)
  assert.equal((await api('PUT', '/api/admin/ficha-config', { token: tok.adm, body: { nombre_gimnasio: 'N', direccion: 'b', cuit: 'c', condiciones: 'd' } })).body.nombre_gimnasio, 'N')
})
test('ficha-config: nombre >150 chars no da 500', async () => {
  const big = await api('PUT', '/api/admin/ficha-config', { token: tok.adm, body: { nombre_gimnasio: 'x'.repeat(200), direccion: 'b', cuit: 'c', condiciones: 'd' } })
  assert.ok(big.status < 500, 'status ' + big.status)
})

// ---------- horarios admin ----------
test('horarios admin: permisos, CRUD, validaciones de schema', async () => {
  assert.equal((await api('GET', '/api/admin/horarios', { token: tok.cli })).status, 403)
  assert.equal((await api('POST', '/api/admin/horarios', { token: tok.rec, body: { id_actividad: 1, dia: 'Lunes', hora: '10:00', cupo_maximo: 2 } })).status, 403)
  const c = await api('POST', '/api/admin/horarios', { token: tok.adm, body: { id_actividad: 1, dia: 'Lunes', hora: '10:00', cupo_maximo: 2 } })
  assert.equal(c.status, 201)
  assert.equal((await api('POST', '/api/admin/horarios', { token: tok.adm, body: { id_actividad: 1, dia: 'Domingo', hora: '10:00', cupo_maximo: 2 } })).status, 400)
  assert.equal((await api('POST', '/api/admin/horarios', { token: tok.adm, body: { id_actividad: 1, dia: 'Lunes', hora: '10:00', cupo_maximo: 0 } })).status, 400)
  const up = await api('PUT', `/api/admin/horarios/${c.body.id_horario}`, { token: tok.adm, body: { cupo_maximo: 5 } })
  assert.equal(up.status, 200)
})
test('horarios: hora invalida no da 500', async () => {
  const bh = await api('POST', '/api/admin/horarios', { token: tok.adm, body: { id_actividad: 1, dia: 'Lunes', hora: '99:99', cupo_maximo: 2 } })
  assert.ok(bh.status < 500, 'hora invalida -> ' + bh.status)
})
test('horarios: actividad inexistente no da 500', async () => {
  const ba = await api('POST', '/api/admin/horarios', { token: tok.adm, body: { id_actividad: 777, dia: 'Martes', hora: '10:00', cupo_maximo: 2 } })
  assert.ok(ba.status < 500, 'actividad inexistente -> ' + ba.status)
})
test('horarios: duplicado dia/hora (sin profesor) rechazado', async () => {
  const dup = await api('POST', '/api/admin/horarios', { token: tok.adm, body: { id_actividad: 1, dia: 'Lunes', hora: '10:00', cupo_maximo: 2 } })
  assert.equal(dup.status, 400)
})

test('horarios PUT parcial no desasigna profesor', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Martes','11:00',2,0) RETURNING id_horario`)
  const { rows: [u] } = await q(`INSERT INTO usuarios(dni_u,password_u,rol_u,activo_u) VALUES (5555,'x','Profesor',true) RETURNING id_usuario`)
  const { rows: [p] } = await q(`INSERT INTO profesores(id_usuario,nomap_p,huella_p,activo_p) VALUES ($1,'Prof','h',true) RETURNING id_profesor`, [u.id_usuario])
  await q(`UPDATE horarios SET id_profesor=$1 WHERE id_horario=$2`, [p.id_profesor, h.id_horario])
  const r = await api('PUT', `/api/admin/horarios/${h.id_horario}`, { token: tok.adm, body: { cupo_maximo: 3 } })
  console.log('PUT parcial -> id_profesor:', r.body.id_profesor)
  assert.equal(String(r.body.id_profesor), String(p.id_profesor))
})

test('horarios PUT: cupo_actual > cupo_maximo rechazado', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Jueves','11:00',2,0) RETURNING id_horario`)
  const r = await api('PUT', `/api/admin/horarios/${h.id_horario}`, { token: tok.adm, body: { cupo_actual: 50 } })
  console.log('cupo_actual 50 con max 2 ->', r.status)
  assert.ok(r.status >= 400)
})

test('horarios PUT: bajar cupo_maximo por debajo de cupo_actual rechazado', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Jueves','12:00',5,4) RETURNING id_horario`)
  const r = await api('PUT', `/api/admin/horarios/${h.id_horario}`, { token: tok.adm, body: { cupo_maximo: 1 } })
  console.log('cupo_maximo 1 con actual 4 ->', r.status)
  assert.ok(r.status >= 400)
})

test('horarios DELETE inexistente => 404', async () => {
  const d = await api('DELETE', '/api/admin/horarios/99999', { token: tok.adm })
  console.log('DELETE horario inexistente ->', d.status)
  assert.equal(d.status, 404)
})

test('coprofesores: horario inexistente 404, titular 400, inexistente no 500', async () => {
  assert.equal((await api('PUT', '/api/admin/horarios/99999/coprofesores', { token: tok.adm, body: { id_profesores: [] } })).status, 404)
  const { rows: [h] } = await q(`SELECT id_horario, id_profesor FROM horarios WHERE dia_h='Martes' AND hora_h='11:00'`)
  assert.equal((await api('PUT', `/api/admin/horarios/${h.id_horario}/coprofesores`, { token: tok.adm, body: { id_profesores: [Number(h.id_profesor)] } })).status, 400)
  const bad = await api('PUT', `/api/admin/horarios/${h.id_horario}/coprofesores`, { token: tok.adm, body: { id_profesores: [9999] } })
  assert.ok(bad.status < 500, 'coprofesor inexistente -> ' + bad.status)
})

test('coprofesores: fallo no pierde los coprofesores previos (atomicidad)', async () => {
  const { rows: [h] } = await q(`SELECT id_horario FROM horarios WHERE dia_h='Martes' AND hora_h='11:00'`)
  const { rows: [u] } = await q(`INSERT INTO usuarios(dni_u,password_u,rol_u,activo_u) VALUES (5556,'x','Profesor',true) RETURNING id_usuario`)
  const { rows: [p2] } = await q(`INSERT INTO profesores(id_usuario,nomap_p,huella_p,activo_p) VALUES ($1,'Prof2','h',true) RETURNING id_profesor`, [u.id_usuario])
  assert.equal((await api('PUT', `/api/admin/horarios/${h.id_horario}/coprofesores`, { token: tok.adm, body: { id_profesores: [Number(p2.id_profesor)] } })).status, 200)
  await api('PUT', `/api/admin/horarios/${h.id_horario}/coprofesores`, { token: tok.adm, body: { id_profesores: [Number(p2.id_profesor), 9999] } })
  const n = (await q(`SELECT 1 FROM horario_profesores WHERE id_horario=$1`, [h.id_horario])).rowCount
  assert.equal(n, 1, 'se perdieron los coprofesores previos tras un reemplazo fallido (DELETE+INSERT sin transaccion)')
})

test('horarios: borrar con reservas las borra en cascada (documenta)', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Viernes','09:00',2,1) RETURNING id_horario`)
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes LIMIT 1`)
  await q(`INSERT INTO reserva_musculacion(id_cliente,id_horario) VALUES ($1,$2)`, [c.id_cliente, h.id_horario])
  assert.equal((await api('DELETE', `/api/admin/horarios/${h.id_horario}`, { token: tok.adm })).status, 200)
  assert.equal((await q(`SELECT 1 FROM reserva_musculacion WHERE id_horario=$1`, [h.id_horario])).rowCount, 0)
})

test('horarios publico', async () => {
  const r = await api('GET', '/api/horarios')
  assert.equal(r.status, 200); assert.ok(Array.isArray(r.body))
  assert.equal((await api('GET', '/api/horarios/disciplinas')).status, 200)
})

// ---------- reservas ----------
let hmus
test('reservas musculacion: cupo, duplicado, cancelar', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Sabado','08:00',1,0) RETURNING id_horario`)
  hmus = Number(h.id_horario)
  assert.equal((await api('POST', '/api/reservas/musculacion', { body: { id_horario: hmus } })).status, 401)
  assert.equal((await api('POST', '/api/reservas/musculacion', { token: tok.med, body: { id_horario: hmus } })).status, 403)
  const a = await api('POST', '/api/reservas/musculacion', { token: tok.cli, body: { id_horario: hmus } })
  assert.equal(a.status, 201)
  const b = await api('POST', '/api/reservas/musculacion', { token: tok.cli2, body: { id_horario: hmus } })
  assert.equal(b.status, 409)
  await q(`UPDATE horarios SET cupo_maximo=5 WHERE id_horario=$1`, [hmus])
  assert.equal((await api('POST', '/api/reservas/musculacion', { token: tok.cli, body: { id_horario: hmus } })).status, 409)
  assert.equal((await api('DELETE', `/api/reservas/musculacion/${a.body.id_reserva_musculacion}`, { token: tok.cli2 })).status, 403)
  assert.equal((await api('DELETE', `/api/reservas/musculacion/${a.body.id_reserva_musculacion}`, { token: tok.cli })).status, 200)
  assert.equal(Number((await q(`SELECT cupo_actual FROM horarios WHERE id_horario=$1`, [hmus])).rows[0].cupo_actual), 0)
  assert.equal((await api('DELETE', `/api/reservas/musculacion/${a.body.id_reserva_musculacion}`, { token: tok.cli })).status, 404)
})

test('reservas: horario inexistente => 404 y el pool no se agota (transaccion abierta)', async () => {
  for (let i = 0; i < 12; i++) {
    const r = await api('POST', '/api/reservas/musculacion', { token: tok.cli, body: { id_horario: 424242 } })
    assert.equal(r.status, 404, 'iteracion ' + i)
  }
  const ok = await api('GET', '/api/reservas/musculacion/disponibles?dia=Lunes', { token: tok.cli })
  assert.equal(ok.status, 200)
  const { rows } = await q(`SELECT count(*)::int n FROM pg_stat_activity WHERE datname='mortagym_test' AND state='idle in transaction'`)
  console.log('conexiones idle in transaction tras 404:', rows[0].n)
  assert.equal(rows[0].n, 0, 'conexion devuelta al pool con BEGIN sin cerrar')
})

test('reservas: usuario Cliente sin ficha => 403 y sin transaccion colgada', async () => {
  const { rows: [u] } = await q(`INSERT INTO usuarios(dni_u,password_u,rol_u,activo_u) VALUES (7777,'x','Cliente',true) RETURNING id_usuario`)
  const t = jwt({ id: String(u.id_usuario), rol: 'Cliente' })
  for (let i = 0; i < 3; i++) assert.equal((await api('POST', '/api/reservas/musculacion', { token: t, body: { id_horario: hmus } })).status, 403)
  const { rows } = await q(`SELECT count(*)::int n FROM pg_stat_activity WHERE datname='mortagym_test' AND state='idle in transaction'`)
  assert.equal(rows[0].n, 0)
})

test('reservas: admin requiere id_cliente', async () => {
  assert.equal((await api('POST', '/api/reservas/musculacion', { token: tok.adm, body: { id_horario: hmus } })).status, 400)
})
test('reservas: admin con id_cliente inexistente no da 500', async () => {
  const r = await api('POST', '/api/reservas/musculacion', { token: tok.adm, body: { id_horario: hmus, id_cliente: 99999 } })
  assert.ok(r.status < 500, 'id_cliente inexistente -> ' + r.status)
})

test('reservas: cliente no puede reservar por otro (id_cliente ignorado)', async () => {
  const { rows: [c2] } = await q(`SELECT id_cliente FROM clientes WHERE nomap_c='Cliente cli2'`)
  const { rows: [hh] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Sabado','13:00',5,0) RETURNING id_horario`)
  const r = await api('POST', '/api/reservas/musculacion', { token: tok.cli, body: { id_horario: Number(hh.id_horario), id_cliente: Number(c2.id_cliente) } })
  assert.equal(r.status, 201)
  assert.notEqual(String(r.body.id_cliente), String(c2.id_cliente))
})

test('reservas: carrera concurrente no sobrepasa cupo', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Sabado','09:00',1,0) RETURNING id_horario`)
  const rs = await Promise.all([tok.cli, tok.cli2].map(t => api('POST', '/api/reservas/musculacion', { token: t, body: { id_horario: Number(h.id_horario) } })))
  assert.equal(rs.filter(r => r.status === 201).length, 1)
  assert.equal(Number((await q(`SELECT cupo_actual FROM horarios WHERE id_horario=$1`, [h.id_horario])).rows[0].cupo_actual), 1)
})

test('reservas: doble reserva concurrente del mismo cliente => una sola', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Sabado','10:00',5,0) RETURNING id_horario`)
  const rs = await Promise.all([1, 2].map(() => api('POST', '/api/reservas/musculacion', { token: tok.cli2, body: { id_horario: Number(h.id_horario) } })))
  assert.equal(rs.filter(r => r.status === 201).length, 1)
})

test('reservas: disponibles valida dia; cancelar id no numerico no 500', async () => {
  assert.equal((await api('GET', '/api/reservas/musculacion/disponibles', { token: tok.cli })).status, 400)
  assert.equal((await api('GET', '/api/reservas/musculacion/disponibles?dia=Domingo', { token: tok.cli })).status, 400)
  const r = await api('DELETE', '/api/reservas/musculacion/abc', { token: tok.cli })
  assert.ok(r.status < 500, 'id no numerico -> ' + r.status)
})

test('reservas: cancelar con cupo_actual desfasado no queda negativo', async () => {
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Sabado','11:00',5,0) RETURNING id_horario`)
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes WHERE nomap_c='Cliente cli'`)
  const { rows: [r] } = await q(`INSERT INTO reserva_musculacion(id_cliente,id_horario) VALUES ($1,$2) RETURNING id_reserva_musculacion`, [c.id_cliente, h.id_horario])
  await api('DELETE', `/api/reservas/musculacion/${r.id_reserva_musculacion}`, { token: tok.cli })
  const cupo = Number((await q(`SELECT cupo_actual FROM horarios WHERE id_horario=$1`, [h.id_horario])).rows[0].cupo_actual)
  console.log('cupo_actual tras cancelar:', cupo)
  assert.ok(cupo >= 0)
})

test('reservas: rol no-Cliente ajeno (Nutricionista) no puede cancelar reserva ajena', async () => {
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes WHERE nomap_c='Cliente cli2'`)
  const { rows: [h] } = await q(`INSERT INTO horarios(id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES (1,'Sabado','12:00',5,1) RETURNING id_horario`)
  const { rows: [r] } = await q(`INSERT INTO reserva_musculacion(id_cliente,id_horario) VALUES ($1,$2) RETURNING id_reserva_musculacion`, [c.id_cliente, h.id_horario])
  const x = await api('DELETE', `/api/reservas/musculacion/${r.id_reserva_musculacion}`, { token: tok.nut })
  console.log('Nutricionista cancela reserva ajena ->', x.status)
  assert.equal(x.status, 403)
})

test('inscripciones: permisos y alcance', async () => {
  assert.equal((await api('POST', '/api/reservas/inscripciones', { token: tok.cli, body: { id_cliente: 1, id_actividad: 1 } })).status, 403)
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes ORDER BY id_cliente LIMIT 1`)
  const r = await api('POST', '/api/reservas/inscripciones', { token: tok.rec, body: { id_cliente: Number(c.id_cliente), id_actividad: 1 } })
  assert.equal(r.status, 201)
  const l = await api('GET', '/api/reservas/inscripciones', { token: tok.cli2 })
  assert.equal(l.status, 200); assert.equal(l.body.length, 0)
})
test('inscripciones: cliente inexistente no da 500', async () => {
  const bad = await api('POST', '/api/reservas/inscripciones', { token: tok.rec, body: { id_cliente: 99999, id_actividad: 1 } })
  assert.ok(bad.status < 500, 'cliente inexistente -> ' + bad.status)
})
test('inscripciones: duplicada => 409 (en este schema de test no hay UNIQUE)', async () => {
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes ORDER BY id_cliente LIMIT 1`)
  const r2 = await api('POST', '/api/reservas/inscripciones', { token: tok.rec, body: { id_cliente: Number(c.id_cliente), id_actividad: 1 } })
  console.log('inscripcion duplicada ->', r2.status)
  assert.equal(r2.status, 409)
})

// ---------- servicios ----------
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
test('servicios: publico, permisos, alta, imagen, PUT', async () => {
  assert.equal((await api('GET', '/api/servicios')).status, 200)
  assert.equal((await api('GET', '/api/servicios/admin', { token: tok.rec })).status, 403)
  assert.equal((await api('POST', '/api/servicios', { token: tok.rec, form: fd({ nombre: 'x' }) })).status, 403)
  assert.equal((await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: '' }) })).status, 400)
  const ok = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: 'Sauna', descripcion: 'd' }, { field: 'imagen', data: PNG, type: 'image/png', name: 'a.png' }) })
  assert.equal(ok.status, 201)
  assert.match(ok.body.imagen_s, /^\/uploads\/servicios\/[0-9a-f-]+\.png$/)
  assert.equal((await fetch(BASE + ok.body.imagen_s)).status, 200)
  const badType = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: 'X' }, { field: 'imagen', data: Buffer.from('<script>'), type: 'text/html', name: 'a.html' }) })
  assert.equal(badType.status, 400)
  const up = await api('PUT', `/api/servicios/${ok.body.id_servicio}`, { token: tok.adm, form: fd({ nombre: 'Sauna2', activo: 'false' }) })
  assert.equal(up.status, 200); assert.equal(up.body.activo_s, false)
  assert.equal((await api('PUT', '/api/servicios/9999', { token: tok.adm, form: fd({ nombre: 'z' }) })).status, 404)
  const pub = await api('GET', '/api/servicios'); assert.ok(!pub.body.some(s => s.id_servicio === ok.body.id_servicio))
})

test('servicios: POST JSON (no multipart) no da 500', async () => {
  const r = await api('POST', '/api/servicios', { token: tok.adm, body: { nombre: 'x' } })
  assert.ok(r.status < 500, 'POST JSON -> ' + r.status)
})

test('servicios: filename con "/" en la extension no da 500 ni escapa de uploads/servicios', async () => {
  const mal = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: 'trav' }, { field: 'imagen', data: Buffer.from('PWNED'), type: 'image/png', name: 'x.a/../../pwn_test' }) })
  console.log('traversal ->', mal.status, mal.body.imagen_s)
  assert.ok(!fs.existsSync(path.join(UP, 'pwn_test')) && !fs.existsSync(path.join(UP, '..', 'pwn_test')))
  assert.ok(mal.status < 500, 'status ' + mal.status)
})

test('servicios: extension se deriva del mimetype, no del filename (.html con image/png)', async () => {
  const r = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: 'xss' }, { field: 'imagen', data: Buffer.from('<script>alert(1)</script>'), type: 'image/png', name: 'a.html' }) })
  console.log('imagen .html ->', r.status, r.body.imagen_s)
  assert.ok(!/\.html$/i.test(r.body.imagen_s || ''))
})

test('servicios: imagen > 20MB => 4xx y sin huerfano', async () => {
  const big = Buffer.alloc(21 * 1024 * 1024, 1)
  const r = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: 'big' }, { field: 'imagen', data: big, type: 'image/png', name: 'b.png' }) })
  console.log('21MB ->', r.status)
  assert.ok(r.status >= 400 && r.status < 500, 'status ' + r.status)
  const dir = path.join(UP, 'servicios')
  assert.equal(fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).size > 19 * 1024 * 1024).length, 0)
})

test('servicios: nombre > 255 no da 500', async () => {
  const r = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: 'n'.repeat(300) }) })
  assert.ok(r.status < 500, 'status ' + r.status)
})

test('servicios: nombre solo espacios rechazado', async () => {
  const r = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: '   ' }) })
  assert.ok(r.status >= 400)
})

test('servicios: PUT permite vaciar un campo opcional', async () => {
  const c = await api('POST', '/api/servicios', { token: tok.adm, form: fd({ nombre: 'S', descripcion: 'd', extra: 'e' }) })
  const u = await api('PUT', `/api/servicios/${c.body.id_servicio}`, { token: tok.adm, form: fd({ extra: '' }) })
  assert.equal(u.body.extra_s, '')
})

// ---------- nutricion ----------
const PDF = Buffer.from('%PDF-1.4\n%%EOF')
test('nutricion: permisos', async () => {
  assert.equal((await api('GET', '/api/nutricion/clientes', { token: tok.adm })).status, 403)
  assert.equal((await api('POST', '/api/nutricion/planes', { token: tok.cli, form: fd({ id_cliente: '1' }, { field: 'pdf', data: PDF, type: 'application/pdf', name: 'a.pdf' }) })).status, 403)
  assert.equal((await api('GET', '/api/nutricion/clientes', { token: tok.nut })).status, 200)
})

test('nutricion: subida OK, filename malicioso solo se guarda como texto, tipo invalido, faltantes', async () => {
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes ORDER BY id_cliente LIMIT 1`)
  const id = String(c.id_cliente)
  const ok = await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({ id_cliente: id, observaciones: 'obs' }, { field: 'pdf', data: PDF, type: 'application/pdf', name: '../../evil.pdf' }) })
  assert.equal(ok.status, 201)
  assert.match(ok.body.archivo_pdf, /^\/uploads\/planes_nutricion\/[0-9a-f-]+\.pdf$/)
  assert.equal((await fetch(BASE + ok.body.archivo_pdf)).status, 200)
  assert.equal((await api('GET', `/api/nutricion/clientes/${id}/historial`, { token: tok.nut })).body.length, 1)
  assert.equal((await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({ id_cliente: id }, { field: 'pdf', data: Buffer.from('x'), type: 'text/plain', name: 'a.txt' }) })).status, 400)
  assert.equal((await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({ id_cliente: id }) })).status, 400)
  assert.equal((await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({}, { field: 'pdf', data: PDF, type: 'application/pdf', name: 'a.pdf' }) })).status, 400)
})

test('nutricion: id_cliente inexistente no da 500', async () => {
  const nx = await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({ id_cliente: '99999' }, { field: 'pdf', data: PDF, type: 'application/pdf', name: 'a.pdf' }) })
  console.log('nutricion id_cliente inexistente ->', nx.status)
  assert.ok(nx.status < 500, 'id_cliente inexistente -> ' + nx.status)
})

test('nutricion: contenido no-PDF con Content-Type application/pdf rechazado (magic bytes)', async () => {
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes ORDER BY id_cliente LIMIT 1`)
  const r = await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({ id_cliente: String(c.id_cliente) }, { field: 'pdf', data: Buffer.from('<html><script>alert(1)</script></html>'), type: 'application/pdf', name: 'a.pdf' }) })
  console.log('HTML como PDF ->', r.status)
  assert.notEqual(r.status, 201)
})

test('nutricion: PDF > 20MB => 4xx y sin huerfano', async () => {
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes ORDER BY id_cliente LIMIT 1`)
  const big = Buffer.alloc(21 * 1024 * 1024, 1)
  const r = await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({ id_cliente: String(c.id_cliente) }, { field: 'pdf', data: big, type: 'application/pdf', name: 'b.pdf' }) })
  console.log('PDF 21MB ->', r.status)
  assert.ok(r.status >= 400 && r.status < 500, 'status ' + r.status)
  const dir = path.join(UP, 'planes_nutricion')
  assert.equal(fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).size > 19 * 1024 * 1024).length, 0)
})

test('nutricion: 400 por id_cliente invalido no deja PDF huerfano', async () => {
  const dir = path.join(UP, 'planes_nutricion')
  const before = fs.readdirSync(dir).length
  const r = await api('POST', '/api/nutricion/planes', { token: tok.nut, form: fd({ id_cliente: 'abc' }, { field: 'pdf', data: PDF, type: 'application/pdf', name: 'a.pdf' }) })
  assert.equal(r.status, 400)
  assert.equal(fs.readdirSync(dir).length, before, 'quedo un PDF huerfano')
})

test('nutricion: historial id no numerico no da 500', async () => {
  const h = await api('GET', '/api/nutricion/clientes/abc/historial', { token: tok.nut })
  assert.ok(h.status < 500, 'historial id abc -> ' + h.status)
})

test('nutricion: listado normaliza tiene_plan y busca', async () => {
  await q(`INSERT INTO v_planes_nutricion_estado(id_cliente,nomap_c,dni_u,tiene_plan) VALUES (1,'Ana',123,true),(2,'Beto',456,false)`)
  const r = await api('GET', '/api/nutricion/clientes?buscar=ana', { token: tok.nut })
  assert.equal(r.body.length, 1); assert.equal(r.body[0].tiene_plan, true)
})

// ---------- medico / revisiones ----------
test('medico: permisos y validaciones de enum', async () => {
  assert.equal((await api('GET', '/api/medico/revisiones', { token: tok.adm })).status, 403)
  assert.equal((await api('POST', '/api/medico/revisiones', { token: tok.adm, body: { id_cliente: 1 } })).status, 403)
  assert.equal((await api('POST', '/api/medico/revisiones', { token: tok.med, body: {} })).status, 400)
  assert.equal((await api('POST', '/api/medico/revisiones', { token: tok.med, body: { id_cliente: 1, resultado: 'raro' } })).status, 400)
  assert.equal((await api('POST', '/api/medico/revisiones', { token: tok.med, body: { id_cliente: 1, medio_pago: 'Bitcoin' } })).status, 400)
})

test('medico: alta, duplicado mismo mes 409, medico sale del JWT, historial', async () => {
  const { rows: [c] } = await q(`SELECT id_cliente FROM clientes ORDER BY id_cliente LIMIT 1`)
  const id = Number(c.id_cliente)
  const r = await api('POST', '/api/medico/revisiones', { token: tok.med, body: { id_cliente: id, monto: 1, id_usuario_medico: 999, resultado: 'apto' } })
  assert.equal(r.status, 201)
  const row = (await q(`SELECT id_usuario_medico FROM revisaciones_medicas WHERE id_revision=$1`, [r.body.id_revision])).rows[0]
  assert.equal(Number(row.id_usuario_medico), tok.med_id)
  assert.equal((await api('POST', '/api/medico/revisiones', { token: tok.med, body: { id_cliente: id } })).status, 409)
  assert.equal((await api('GET', `/api/medico/clientes/${id}/historial`, { token: tok.med })).body.length, 1)
})

test('medico: cliente inexistente / historial id no numerico no dan 500', async () => {
  const nx = await api('POST', '/api/medico/revisiones', { token: tok.med, body: { id_cliente: 99999 } })
  assert.ok(nx.status < 500, 'cliente inexistente -> ' + nx.status)
  const hx = await api('GET', '/api/medico/clientes/abc/historial', { token: tok.med })
  assert.ok(hx.status < 500, 'historial abc -> ' + hx.status)
})

test('revisiones admin: ver por permiso, precio solo Administrador, upsert', async () => {
  await q(`INSERT INTO v_revisiones_estado(id_cliente,nomap_c,dni_u,al_dia) VALUES (1,'Ana',1,true),(2,'Beto',2,false)`)
  assert.equal((await api('GET', '/api/admin/revisiones', { token: tok.cli })).status, 403)
  const p = await api('GET', '/api/admin/revisiones?pendientes=true', { token: tok.rec })
  assert.equal(p.status, 200); assert.equal(p.body.length, 1); assert.equal(p.body[0].al_dia, false)
  assert.equal((await api('GET', '/api/admin/revisiones/precio', { token: tok.rec })).status, 403)
  assert.equal((await api('POST', '/api/admin/revisiones/precio', { token: tok.rec, body: { monto: 5 } })).status, 403)
  assert.equal((await api('POST', '/api/admin/revisiones/precio', { token: tok.adm, body: { monto: 0 } })).status, 400)
  assert.equal((await api('POST', '/api/admin/revisiones/precio', { token: tok.adm, body: { monto: -5 } })).status, 400)
  const a = await api('POST', '/api/admin/revisiones/precio', { token: tok.adm, body: { monto: 1000 } })
  assert.equal(a.status, 201)
  const b = await api('POST', '/api/admin/revisiones/precio', { token: tok.adm, body: { monto: 1200 } })
  assert.equal(b.body.id_precio_revision, a.body.id_precio_revision)
  assert.equal(Number((await api('GET', '/api/admin/revisiones/precio', { token: tok.adm })).body.vigente.monto), 1200)
  assert.equal((await api('GET', '/api/admin/revisiones?buscar=ana', { token: tok.adm })).body.length, 1)
})

test('revisiones precio: fecha invalida no da 500', async () => {
  const f = await api('POST', '/api/admin/revisiones/precio', { token: tok.adm, body: { monto: 10, vigente_desde: 'manana' } })
  assert.ok(f.status < 500, 'fecha invalida -> ' + f.status)
})
test('revisiones precio: monto fuera de rango numeric(12,2) no da 500', async () => {
  const m = await api('POST', '/api/admin/revisiones/precio', { token: tok.adm, body: { monto: 1e15, vigente_desde: '2030-01-01' } })
  assert.ok(m.status < 500, 'monto enorme -> ' + m.status)
})
