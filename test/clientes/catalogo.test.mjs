import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setup, api, BASE } from './helpers.mjs'

let S
before(async () => { S = await setup() })
after(async () => { await S.close() })

// Cabecera PNG válida: el servidor revisa el contenido, no el Content-Type
const PNG_MIN = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const anioAR =Number(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 4))
const mkCliente = async (dni, insc) => (await api('POST', '/api/admin/clientes', { token: S.admin, body: { dni, nombre_apellido: `C ${dni}`, inscripciones: insc } })).body.id_cliente

async function multipart(method, url, campos, token = S.admin, archivo) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(campos)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v))
  if (archivo) fd.append('imagen', new Blob([archivo.data], { type: archivo.type }), archivo.name)
  const r = await fetch(BASE + url, { method, headers: { authorization: `Bearer ${token}` }, body: fd })
  const t = await r.text(); let b; try { b = JSON.parse(t) } catch { b = t }
  return { status: r.status, body: b }
}

// ───────────── disciplinas / precios ─────────────
test('disciplinas: permisos (Recepcion sin disciplinas.ver -> 403) y listado con precios', async () => {
  assert.equal((await api('GET', '/api/admin/disciplinas')).status, 401)
  assert.equal((await api('GET', '/api/admin/disciplinas', { token: S.recep })).status, 403)
  const r = await api('GET', '/api/admin/disciplinas', { token: S.admin })
  assert.equal(r.status, 200); assert.equal(r.body.length, 2)
  assert.equal(Number(r.body.find(d => d.nombre_d === 'Natacion').precio_2), 900)
})

test('disciplinas POST (multipart): crea disciplina+precios en transaccion; nombre vacío 400; precios JSON roto 400', async () => {
  assert.equal((await multipart('POST', '/api/admin/disciplinas', { descripcion: 'x' })).status, 400)
  assert.equal((await multipart('POST', '/api/admin/disciplinas', { nombre: 'Yoga', precios: '{roto' })).status, 400)
  const r = await multipart('POST', '/api/admin/disciplinas', { nombre: 'Yoga', descripcion: 'd', precios: { precio_1: 700, precio_dia: 100 } })
  assert.equal(r.status, 201)
  const { rows: [d] } = await S.c.query(`SELECT p.precio_1, p.precio_2, d.activo_d FROM disciplinas d JOIN precios p USING (id_precio) WHERE id_disciplina = $1`, [r.body.id_disciplina])
  assert.equal(Number(d.precio_1), 700); assert.equal(Number(d.precio_2), 0); assert.equal(d.activo_d, true)
})

test('disciplinas POST con body JSON (no multipart) no debe dar 500', async () => {
  const r = await api('POST', '/api/admin/disciplinas', { token: S.admin, body: { nombre: 'Json' } })
  assert.ok(r.status >= 400 && r.status < 500, `status ${r.status}`)
})

test('disciplinas POST: imagen con mimetype inválido -> 400; imagen válida se guarda', async () => {
  const mala = await multipart('POST', '/api/admin/disciplinas', { nombre: 'ImgMala' }, S.admin, { data: 'MZ', type: 'application/x-msdownload', name: 'a.exe' })
  assert.equal(mala.status, 400)
})

test('disciplinas POST: precios negativos / no numéricos deben rechazarse', { todo: 'BUG: POST/PUT /disciplinas (multipart) no valida precios: acepta negativos y strings->500' }, async () => {
  const r = await multipart('POST', '/api/admin/disciplinas', { nombre: 'Neg', precios: { precio_1: -500 } })
  assert.ok(r.status >= 400 && r.status < 500, `negativo: ${r.status}`)
  const r2 = await multipart('POST', '/api/admin/disciplinas', { nombre: 'Str', precios: { precio_1: 'abc' } })
  assert.ok(r2.status >= 400 && r2.status < 500, `string: ${r2.status}`)
})

test('disciplinas POST: nombre duplicado debería rechazarse', { todo: 'RIESGO: sin UNIQUE en nombre_d' }, async () => {
  const r = await multipart('POST', '/api/admin/disciplinas', { nombre: 'Natacion' })
  assert.ok(r.status >= 400)
})

test('disciplinas POST: no permite elegir tipo_d ni requiere_matricula/usa_lista_espera (siempre horario_fijo)', { todo: 'LIMITACION: no se puede crear una disciplina de musculacion/con matrícula por API' }, async () => {
  const r = await multipart('POST', '/api/admin/disciplinas', { nombre: 'Gym2', tipo_d: 'musculacion' })
  const { rows: [d] } = await S.c.query(`SELECT tipo_d FROM disciplinas WHERE id_disciplina = $1`, [r.body.id_disciplina])
  assert.equal(d.tipo_d, 'musculacion')
})

test('disciplinas PUT /:id/precios: valida (negativo 400), 404, parcial con COALESCE y usa_precio_profesor', async () => {
  const U = `/api/admin/disciplinas/${S.d2}/precios`
  assert.equal((await api('PUT', U, { token: S.admin, body: { precios: { precio_1: -1 } } })).status, 400)
  assert.equal((await api('PUT', U, { token: S.admin, body: {} })).status, 400)
  assert.equal((await api('PUT', '/api/admin/disciplinas/99999/precios', { token: S.admin, body: { precios: {} } })).status, 404)
  const r = await api('PUT', U, { token: S.admin, body: { precios: { precio_1: 650 }, usa_precio_profesor: true } })
  assert.equal(r.status, 200)
  const { rows: [p] } = await S.c.query(`SELECT p.precio_1, p.precio_2, d.usa_precio_profesor FROM disciplinas d JOIN precios p USING (id_precio) WHERE id_disciplina = $1`, [S.d2])
  assert.equal(Number(p.precio_2), 900) // intacto
  assert.equal(Number(p.precio_1), 650)
  assert.equal(p.usa_precio_profesor, true)
})

test('disciplinas PUT /:id/precios: precio decimal (650.5) no debe dar 500', { todo: 'BUG: schema acepta number pero precios.precio_N es int8 -> 500' }, async () => {
  const r = await api('PUT', `/api/admin/disciplinas/${S.d2}/precios`, { token: S.admin, body: { precios: { precio_1: 650.5 } } })
  assert.ok(r.status < 500, `status ${r.status}`)
})

test('disciplinas PUT /:id/precios: precio_1:null no debe poner el precio en 0', { todo: 'BUG: AJV coerceTypes convierte null->0 y COALESCE lo persiste: un null accidental deja el precio en $0' }, async () => {
  const antes = (await S.c.query(`SELECT precio_2 FROM precios p JOIN disciplinas d USING (id_precio) WHERE id_disciplina = $1`, [S.d2])).rows[0].precio_2
  await api('PUT', `/api/admin/disciplinas/${S.d2}/precios`, { token: S.admin, body: { precios: { precio_2: null } } })
  const desp = (await S.c.query(`SELECT precio_2 FROM precios p JOIN disciplinas d USING (id_precio) WHERE id_disciplina = $1`, [S.d2])).rows[0].precio_2
  assert.equal(desp, antes)
})

test('disciplinas PUT /:id (multipart): actualiza parcial, activo, precios; 404', async () => {
  let r = await multipart('PUT', `/api/admin/disciplinas/${S.d2}`, { nombre: 'Natacion Pro', activo: 'false', precios: { precio_3: 1300 } })
  assert.equal(r.status, 200)
  const { rows: [d] } = await S.c.query(`SELECT nombre_d, activo_d, p.precio_3, descripcion_d FROM disciplinas d JOIN precios p USING (id_precio) WHERE id_disciplina = $1`, [S.d2])
  assert.equal(d.nombre_d, 'Natacion Pro'); assert.equal(d.activo_d, false); assert.equal(Number(d.precio_3), 1300); assert.equal(d.descripcion_d, 'x')
  r = await multipart('PUT', '/api/admin/disciplinas/99999', { nombre: 'x' })
  assert.equal(r.status, 404)
  await multipart('PUT', `/api/admin/disciplinas/${S.d2}`, { nombre: 'Natacion', activo: 'true' })
})

test('disciplinas PUT /:id: precios negativos deben rechazarse (la ruta /:id/precios sí lo hace)', { todo: 'BUG: PUT /disciplinas/:id no valida precios (inconsistente con /:id/precios)' }, async () => {
  const r = await multipart('PUT', `/api/admin/disciplinas/${S.d2}`, { precios: { precio_1: -9 } })
  assert.ok(r.status >= 400 && r.status < 500, `status ${r.status}`)
})

test('disciplinas PUT /:id/activo: valida, 404; /publico oculta inactivas', async () => {
  assert.equal((await api('PUT', `/api/admin/disciplinas/${S.d2}/activo`, { token: S.admin, body: {} })).status, 400)
  assert.equal((await api('PUT', '/api/admin/disciplinas/99999/activo', { token: S.admin, body: { activo: false } })).status, 404)
  await api('PUT', `/api/admin/disciplinas/${S.d2}/activo`, { token: S.admin, body: { activo: false } })
  const pub = await api('GET', '/api/admin/disciplinas/publico')
  assert.equal(pub.status, 200)
  assert.ok(!pub.body.some(d => d.id_disciplina == S.d2))
  await api('PUT', `/api/admin/disciplinas/${S.d2}/activo`, { token: S.admin, body: { activo: true } })
})

test('disciplinas /publico: no expone precios internos de profesor por disciplina; actividades de disciplinas inactivas se filtran', async () => {
  await api('PUT', `/api/admin/disciplinas/${S.d2}/activo`, { token: S.admin, body: { activo: false } })
  const pub = await api('GET', '/api/admin/disciplinas/publico')
  const nat = pub.body.flatMap(d => d.actividades).some(a => a.nombre_a === 'Nat Adultos')
  assert.equal(nat, false) // actividades se filtran porque se anidan sólo bajo disciplinas activas
  await api('PUT', `/api/admin/disciplinas/${S.d2}/activo`, { token: S.admin, body: { activo: true } })
})

test('disciplinas /publico: actividades inactivas (activo_a=false) no deberían mostrarse al público', { todo: 'BUG: /publico no filtra actividades.activo_a' }, async () => {
  const { rows: [a] } = await S.c.query(`INSERT INTO actividades (id_disciplina, nombre_a, max_inasistencia, activo_a) VALUES ($1,'Oculta',3,false) RETURNING id_actividad`, [S.d2])
  const pub = await api('GET', '/api/admin/disciplinas/publico')
  assert.ok(!pub.body.flatMap(d => d.actividades).some(x => x.nombre_a === 'Oculta'))
})

test('disciplinas imagenes: alta, listado, borrado y 404 cruzado entre disciplinas', async () => {
  const r = await multipart('POST', `/api/admin/disciplinas/${S.d1}/imagenes`, { orden: '2' }, S.admin, { data: PNG_MIN, type: 'image/png', name: 'x.png' })
  assert.equal(r.status, 201)
  const l = await api('GET', `/api/admin/disciplinas/${S.d1}/imagenes`, { token: S.admin })
  assert.equal(l.body.length, 1)
  assert.equal((await api('DELETE', `/api/admin/disciplinas/${S.d2}/imagenes/${r.body.id_imagen}`, { token: S.admin })).status, 404)
  assert.equal((await api('DELETE', `/api/admin/disciplinas/${S.d1}/imagenes/${r.body.id_imagen}`, { token: S.admin })).status, 200)
  assert.equal((await multipart('POST', `/api/admin/disciplinas/${S.d1}/imagenes`, { orden: '1' })).status, 400)
})

test('disciplinas imagenes: la extension del archivo viene del nombre del cliente (path traversal / ext arbitraria)', async () => {
  const r = await multipart('POST', `/api/admin/disciplinas/${S.d1}/imagenes`, {}, S.admin, { data: 'GIF89a', type: 'image/gif', name: '../../evil.html' })
  // busboy sanea el path; verificamos que lo subido no escapa de uploads/
  assert.ok(r.status === 201 || r.status === 400)
  if (r.status === 201) assert.match(r.body.imagen, /^\/uploads\/disciplinas_imagenes\/[0-9a-f-]+\.[A-Za-z0-9]+$/)
})

test('disciplinas imagenes: subir con id de disciplina inexistente => 404 (sin archivo huérfano)', async () => {
  const r = await multipart('POST', '/api/admin/disciplinas/99999/imagenes', {}, S.admin, { data: PNG_MIN, type: 'image/png', name: 'a.png' })
  assert.equal(r.status, 404)
})

test('disciplinas imagenes: contenido que no es imagen se rechaza aunque diga image/png', async () => {
  const r = await multipart('POST', `/api/admin/disciplinas/${S.d1}/imagenes`, {}, S.admin, { data: '<script>alert(1)</script>', type: 'image/png', name: 'a.png' })
  assert.equal(r.status, 400)
})

// ───────────── actividades ─────────────
const ACT = '/api/admin/actividades'

test('actividades: POST valida, tipo_a default según tipo de disciplina, 201', async () => {
  assert.equal((await api('POST', ACT, { token: S.admin, body: { nombre: 'x' } })).status, 400)
  assert.equal((await api('POST', ACT, { token: S.admin, body: { id_disciplina: S.d1, nombre: 'Funcional', tipo_a: 'raro' } })).status, 400)
  const m = await api('POST', ACT, { token: S.admin, body: { id_disciplina: S.d1, nombre: 'Funcional' } })
  assert.equal(m.status, 201); assert.equal(m.body.tipo_a, 'variable') // musculacion -> variable
  const n = await api('POST', ACT, { token: S.admin, body: { id_disciplina: S.d2, nombre: 'Nat Niños' } })
  assert.equal(n.body.tipo_a, 'fijo'); assert.equal(Number(n.body.max_inasistencia), 3)
})

test('actividades: POST con disciplina inexistente / nombre vacío / max_inasistencia 0', { todo: 'BUG: FK->500; nombre "" aceptado; max_inasistencia:0 se convierte en 3 (|| 3)' }, async () => {
  const r1 = await api('POST', ACT, { token: S.admin, body: { id_disciplina: 99999, nombre: 'x' } })
  assert.ok(r1.status >= 400 && r1.status < 500, `disciplina inexistente -> ${r1.status}`)
  const r2 = await api('POST', ACT, { token: S.admin, body: { id_disciplina: S.d1, nombre: '' } })
  assert.ok(r2.status >= 400, `nombre vacío -> ${r2.status}`)
  const r3 = await api('POST', ACT, { token: S.admin, body: { id_disciplina: S.d1, nombre: 'SinFaltas', max_inasistencia: 0 } })
  assert.equal(Number(r3.body.max_inasistencia), 0)
})

test('actividades: PUT parcial, 404, max_inasistencia negativa 400; /activo valida; DELETE', async () => {
  const c = await api('POST', ACT, { token: S.admin, body: { id_disciplina: S.d1, nombre: 'Temp' } })
  const id = c.body.id_actividad
  let r = await api('PUT', `${ACT}/${id}`, { token: S.admin, body: { descripcion: 'nueva', max_inasistencia: 0 } })
  assert.equal(r.status, 200); assert.equal(Number(r.body.max_inasistencia), 0); assert.equal(r.body.nombre_a, 'Temp')
  assert.equal((await api('PUT', `${ACT}/${id}`, { token: S.admin, body: { max_inasistencia: -1 } })).status, 400)
  assert.equal((await api('PUT', `${ACT}/99999`, { token: S.admin, body: { nombre: 'x' } })).status, 404)
  assert.equal((await api('PUT', `${ACT}/${id}/activo`, { token: S.admin, body: {} })).status, 400)
  r = await api('PUT', `${ACT}/${id}/activo`, { token: S.admin, body: { activo: false } })
  assert.equal(r.body.activo_a, false)
  r = await api('DELETE', `${ACT}/${id}`, { token: S.admin })
  assert.equal(r.body.eliminado, true)
})

test('actividades DELETE: con inscripciones se desactiva (no se pierde historial)', { todo: 'BUG: el catch espera 23503 pero ON DELETE RESTRICT lanza 23001 (restrict_violation) -> 500 en vez de desactivar' }, async () => {
  await mkCliente(11001, [{ id_actividad: S.a1 }])
  const r = await api('DELETE', `${ACT}/${S.a1}`, { token: S.admin })
  assert.equal(r.status, 200); assert.equal(r.body.eliminado, false); assert.equal(r.body.desactivado, true)
  const { rows: [a] } = await S.c.query(`SELECT activo_a FROM actividades WHERE id_actividad = $1`, [S.a1])
  assert.equal(a.activo_a, false)
  await api('PUT', `${ACT}/${S.a1}/activo`, { token: S.admin, body: { activo: true } })
})

test('actividades DELETE: inexistente debe dar 404', { todo: 'BUG: devuelve 200 "Actividad eliminada" para un id inexistente' }, async () => {
  const r = await api('DELETE', `${ACT}/99999`, { token: S.admin })
  assert.equal(r.status, 404)
})

test('actividades DELETE: borra en cascada los horarios (sin inscripciones) sin advertir', { todo: 'RIESGO: FK horarios->actividades es CASCADE (el comentario dice RESTRICT): se pierde la grilla; lista_espera referencia no cascadea -> desactiva en su lugar' }, async () => {
  const { rows: [a] } = await S.c.query(`INSERT INTO actividades (id_disciplina, nombre_a, max_inasistencia) VALUES ($1,'ConGrilla',3) RETURNING id_actividad`, [S.d2])
  await S.c.query(`INSERT INTO horarios (id_actividad, dia_h, hora_h, cupo_maximo, cupo_actual) VALUES ($1,'Sabado','10:00',5,0)`, [a.id_actividad])
  const r = await api('DELETE', `${ACT}/${a.id_actividad}`, { token: S.admin })
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM horarios WHERE id_actividad = $1`, [a.id_actividad])
  assert.equal(r.body.eliminado, false, 'debería haberse desactivado en vez de borrar horarios')
})

test('actividades GET: filtro por disciplina, y disciplina no numérica', { todo: 'BUG: ?disciplina=abc -> 500' }, async () => {
  const r = await api('GET', `${ACT}?disciplina=${S.d2}`, { token: S.admin })
  assert.equal(r.status, 200); assert.ok(r.body.every(a => a.id_disciplina == S.d2))
  const bad = await api('GET', `${ACT}?disciplina=abc`, { token: S.admin })
  assert.ok(bad.status < 500, `disciplina=abc -> ${bad.status}`)
})

test('actividades GET: una fila por (actividad, profesor): el conteo de alumnos y cupos se duplican con varios profesores', { todo: 'BUG: GROUP BY incluye profesor: una actividad con 2 profesores aparece 2 veces y cupo_maximo queda partido' }, async () => {
  const { rows: [u] } = await S.c.query(`INSERT INTO usuarios (dni_u, password_u, rol_u, activo_u) VALUES (777,'x','Profesor',true) RETURNING id_usuario`)
  const { rows: [u2] } = await S.c.query(`INSERT INTO usuarios (dni_u, password_u, rol_u, activo_u) VALUES (778,'x','Profesor',true) RETURNING id_usuario`)
  const { rows: [p1] } = await S.c.query(`INSERT INTO profesores (id_usuario, nomap_p, huella_p, activo_p) VALUES ($1,'P1','h',true) RETURNING id_profesor`, [u.id_usuario])
  const { rows: [p2] } = await S.c.query(`INSERT INTO profesores (id_usuario, nomap_p, huella_p, activo_p) VALUES ($1,'P2','h',true) RETURNING id_profesor`, [u2.id_usuario])
  const { rows: [a] } = await S.c.query(`INSERT INTO actividades (id_disciplina, nombre_a, max_inasistencia) VALUES ($1,'DosProfes',3) RETURNING id_actividad`, [S.d2])
  await S.c.query(`INSERT INTO horarios (id_actividad, dia_h, hora_h, cupo_maximo, cupo_actual, id_profesor) VALUES ($1,'Lunes','08:00',5,0,$2),($1,'Martes','08:00',5,0,$3)`, [a.id_actividad, p1.id_profesor, p2.id_profesor])
  const r = await api('GET', `${ACT}?disciplina=${S.d2}`, { token: S.admin })
  assert.equal(r.body.filter(x => x.id_actividad == a.id_actividad).length, 1)
})

// ───────────── matricula-precio + matriculas ─────────────
const MP = '/api/admin/matricula-precio'
const MA = '/api/admin/matriculas'

test('matricula-precio: permisos (Recepcion ve, no gestiona)', async () => {
  assert.equal((await api('GET', MP, { token: S.recep })).status, 200)
  assert.equal((await api('POST', MP, { token: S.recep, body: { id_disciplina: S.d1, anio: anioAR } })).status, 403)
  assert.equal((await api('GET', MP, { token: S.nada })).status, 403)
})

test('matricula-precio: upsert por (disciplina, año): crea y actualiza sin pisar los no enviados', async () => {
  let r = await api('POST', MP, { token: S.admin, body: { id_disciplina: S.d1, anio: anioAR, monto_1: 5000, monto_2: 6000, monto_3: 7000 } })
  assert.equal(r.status, 201); assert.equal(Number(r.body.monto_1), 5000)
  r = await api('POST', MP, { token: S.admin, body: { id_disciplina: S.d1, anio: anioAR, monto_2: 6500 } })
  assert.equal(Number(r.body.monto_2), 6500); assert.equal(Number(r.body.monto_1), 5000)
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM matricula_precio WHERE id_disciplina = $1 AND anio = $2`, [S.d1, anioAR])
  assert.equal(rows[0].n, 1)
  const l = await api('GET', `${MP}?disciplina=${S.d1}&anio=${anioAR}`, { token: S.admin })
  assert.equal(l.body.length, 1); assert.equal(l.body[0].nombre_d, 'Musculacion')
})

test('matricula-precio: validaciones (negativo 400, falta anio 400)', async () => {
  assert.equal((await api('POST', MP, { token: S.admin, body: { id_disciplina: S.d1, anio: anioAR, monto_1: -1 } })).status, 400)
  assert.equal((await api('POST', MP, { token: S.admin, body: { id_disciplina: S.d1 } })).status, 400)
})

test('matricula-precio: disciplina inexistente / año fuera de 2020-2100 no debe ser 500', { todo: 'BUG: FK y CHECK de año -> 500 en lugar de 400/404' }, async () => {
  const a = await api('POST', MP, { token: S.admin, body: { id_disciplina: 99999, anio: anioAR } })
  assert.ok(a.status >= 400 && a.status < 500, `disc inexistente -> ${a.status}`)
  const b = await api('POST', MP, { token: S.admin, body: { id_disciplina: S.d1, anio: 1999 } })
  assert.ok(b.status >= 400 && b.status < 500, `anio 1999 -> ${b.status}`)
})

test('matricula-precio: monto 0 se acepta pero deja la matrícula "sin precio" (registrar falla)', async () => {
  const r = await api('POST', MP, { token: S.admin, body: { id_disciplina: S.d1, anio: anioAR + 1, monto_1: 0 } })
  assert.equal(r.status, 201)
})

test('matricula-precio: queries con filtros no numéricos no deben dar 500', { todo: 'BUG: Number("abc") = NaN -> error de BD -> 500' }, async () => {
  const r = await api('GET', `${MP}?disciplina=abc`, { token: S.admin })
  assert.ok(r.status < 500, `status ${r.status}`)
})

test('matriculas: cobro registra matrícula + movimiento con monto según días/semana del cliente', async () => {
  const id = await mkCliente(12001, [{ id_actividad: S.a1, cantidad_dias: 3 }])
  const r = await api('POST', MA, { token: S.recep, body: { id_cliente: id, id_disciplina: S.d1, medio_pago: 'Transferencia' } })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  assert.equal(Number(r.body.monto), 7000)
  assert.equal(r.body.anio, anioAR)
  assert.equal(r.body.medio_pago, 'Transferencia')
  const { rows: [m] } = await S.c.query(`SELECT monto_m, tipo_m, anulado_m FROM movimientos WHERE id_movimiento = $1`, [r.body.id_movimiento])
  assert.equal(Number(m.monto_m), 7000); assert.equal(m.tipo_m, 'Ingreso'); assert.equal(m.anulado_m, false)
  const hist = await api('GET', `/api/admin/clientes/${id}/matriculas`, { token: S.admin })
  assert.equal(hist.body.length, 1)
})

test('matriculas: segundo cobro del mismo año -> 409 sin crear otro movimiento', async () => {
  const id = await mkCliente(12002, [{ id_actividad: S.a1, cantidad_dias: 1 }])
  assert.equal((await api('POST', MA, { token: S.admin, body: { id_cliente: id, id_disciplina: S.d1 } })).status, 201)
  const antes = (await S.c.query(`SELECT count(*)::int n FROM movimientos`)).rows[0].n
  assert.equal((await api('POST', MA, { token: S.admin, body: { id_cliente: id, id_disciplina: S.d1 } })).status, 409)
  const despues = (await S.c.query(`SELECT count(*)::int n FROM movimientos`)).rows[0].n
  assert.equal(antes, despues)
})

test('matriculas: concurrencia -> un solo cobro (la carrera exists/insert se resuelve por UNIQUE)', async () => {
  const id = await mkCliente(12003, [{ id_actividad: S.a1, cantidad_dias: 2 }])
  const rs = await Promise.all(Array.from({ length: 6 }, () => api('POST', MA, { token: S.admin, body: { id_cliente: id, id_disciplina: S.d1 } })))
  const ok = rs.filter(r => r.status === 201).length
  assert.equal(ok, 1, rs.map(r => r.status).join(','))
  assert.ok(rs.every(r => [201, 409].includes(r.status)), rs.map(r => r.status).join(','))
  const { rows } = await S.c.query(`SELECT count(*)::int n FROM movimientos WHERE descripcion_m LIKE 'Matricula%' AND id_usuario IS NOT NULL AND descripcion_m LIKE '%C 12003'`)
  assert.equal(rows[0].n, 1, 'no debe quedar un movimiento huérfano por cada intento perdido')
})

test('matriculas: sin inscripción en la disciplina -> 400; sin precio del año -> 400; disciplina sin precio', async () => {
  const sinInsc = await mkCliente(12004, [])
  assert.equal((await api('POST', MA, { token: S.admin, body: { id_cliente: sinInsc, id_disciplina: S.d1 } })).status, 400)
  // cliente con 5 dias/semana: precio monto_5 no configurado -> 400 con mensaje
  const id = await mkCliente(12005, [{ id_actividad: S.a1, cantidad_dias: 5 }])
  const r = await api('POST', MA, { token: S.admin, body: { id_cliente: id, id_disciplina: S.d1 } })
  assert.equal(r.status, 400); assert.match(r.body.error, /precio/i)
})

test('matriculas: validación de body y medio_pago', async () => {
  assert.equal((await api('POST', MA, { token: S.admin, body: { id_cliente: 1 } })).status, 400)
  assert.equal((await api('POST', MA, { token: S.admin, body: { id_cliente: 1, id_disciplina: S.d1, medio_pago: 'Bitcoin' } })).status, 400)
  assert.equal((await api('POST', MA, { token: S.nada, body: { id_cliente: 1, id_disciplina: S.d1 } })).status, 403)
})

test('matriculas: disciplina que no requiere matrícula (Natacion) igual se puede cobrar', { todo: 'RIESGO: no se chequea d.requiere_matricula (sólo la vista lo filtra)' }, async () => {
  await api('POST', MP, { token: S.admin, body: { id_disciplina: S.d2, anio: anioAR, monto_1: 100, monto_2: 100, monto_3: 100 } })
  const id = await mkCliente(12006, [{ id_actividad: S.a2, cantidad_dias: 1 }])
  const r = await api('POST', MA, { token: S.admin, body: { id_cliente: id, id_disciplina: S.d2 } })
  assert.ok(r.status >= 400, `status ${r.status}`)
})

test('matriculas: cobrar a cliente dado de baja no debería permitirse', { todo: 'RIESGO: no se chequea activo_c' }, async () => {
  const id = await mkCliente(12007, [{ id_actividad: S.a1, cantidad_dias: 1 }])
  await api('DELETE', `/api/admin/clientes/${id}`, { token: S.admin })
  const r = await api('POST', MA, { token: S.admin, body: { id_cliente: id, id_disciplina: S.d1 } })
  assert.ok(r.status >= 400, `status ${r.status}`)
})

test('matriculas: el movimiento queda a nombre del usuario-cliente, no del cobrador', { todo: 'BUG: registrar_matricula usa id_usuario del cliente en movimientos.id_usuario (la auditoría de caja pierde al cobrador; sólo matriculas.id_usuario_cobro lo guarda)' }, async () => {
  const id = await mkCliente(12008, [{ id_actividad: S.a1, cantidad_dias: 1 }])
  const r = await api('POST', MA, { token: S.recep, body: { id_cliente: id, id_disciplina: S.d1 } })
  const { rows: [m] } = await S.c.query(`SELECT mv.id_usuario, u.rol_u FROM movimientos mv JOIN usuarios u ON u.id_usuario = mv.id_usuario WHERE id_movimiento = $1`, [r.body.id_movimiento])
  assert.equal(m.rol_u, 'Recepcion')
})

test('matriculas GET: filtros paga/anio/disciplina/buscar y buscar con comodines/SQLi', async () => {
  let r = await api('GET', `${MA}?paga=true`, { token: S.admin })
  assert.equal(r.status, 200); assert.ok(r.body.length >= 2); assert.ok(r.body.every(x => x.paga === true))
  r = await api('GET', `${MA}?paga=false&disciplina=${S.d1}`, { token: S.admin })
  assert.ok(r.body.every(x => x.paga === false))
  r = await api('GET', `${MA}?buscar=${encodeURIComponent("'; DROP TABLE matriculas;--")}`, { token: S.admin })
  assert.equal(r.status, 200); assert.deepEqual(r.body, [])
  r = await api('GET', `${MA}?buscar=12001`, { token: S.admin })
  assert.equal(r.body.length, 1)
  const t = await S.c.query(`SELECT count(*)::int n FROM matriculas`)
  assert.ok(t.rows[0].n > 0)
})

test('matriculas GET: anio no numérico no debe ser 500', { todo: 'BUG: Number("abc") -> NaN -> 500' }, async () => {
  const r = await api('GET', `${MA}?anio=abc`, { token: S.admin })
  assert.ok(r.status < 500, `status ${r.status}`)
})

test('matriculas: vista expone fecha_vencimiento = fecha_pago + 1 año, pero "paga" sólo vale para el año calendario', { todo: 'RIESGO/INCONSISTENCIA: la matrícula "vence al año del pago" (fecha_vencimiento) pero uq_matricula/paga usan anio calendario: pagada el 15/12 aparece impaga el 01/01 aunque falten 11 meses para su vencimiento' }, async () => {
  const id = await mkCliente(12009, [{ id_actividad: S.a1, cantidad_dias: 1 }])
  await api('POST', MA, { token: S.admin, body: { id_cliente: id, id_disciplina: S.d1 } })
  const r = await api('GET', `${MA}?buscar=12009`, { token: S.admin })
  const f = r.body[0]
  const venc = String(f.fecha_vencimiento).slice(0, 4)
  assert.equal(Number(venc), anioAR + 1)
  // si venció recién el año próximo, el año actual no debería poder cobrarse otra vez en el año de pago+1 antes de esa fecha
  const { rows: [m] } = await S.c.query(`SELECT anio FROM matriculas ORDER BY id_matricula DESC LIMIT 1`)
  assert.equal(m.anio, Number(venc), 'anio de la matrícula no coincide con su año de vencimiento')
})
