import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { startApi, stopApi, api, q, tokenFor, reset, mkUser } from './helpers.mjs'

let admin, recep, disc, disc2
const cond = (id, modalidad = 'por_hora', valor = 100) => ({ id_disciplina: id, modalidad, valor })
const crear = (over = {}) => api('POST', '/api/admin/profesores', { token: admin, body: {
  dni: 40000001, nombre_apellido: 'Prof Uno', condiciones: [cond(disc)], ...over } })

before(async () => {
  await startApi()
  await reset()
  admin = tokenFor(await mkUser('Administrador', 1), 'Administrador')
  recep = tokenFor(await mkUser('Recepcion', 2), 'Recepcion')
  const [p] = await q(`INSERT INTO precios (precio_1,precio_2,precio_3,precio_4,precio_5,precio_6,precio_dia) VALUES (1,1,1,1,1,1,1) RETURNING id_precio`)
  disc = (await q(`INSERT INTO disciplinas (nombre_d,descripcion_d,id_precio) VALUES ('A','x',$1) RETURNING id_disciplina`, [p.id_precio]))[0].id_disciplina
  disc2 = (await q(`INSERT INTO disciplinas (nombre_d,descripcion_d,id_precio) VALUES ('B','x',$1) RETURNING id_disciplina`, [p.id_precio]))[0].id_disciplina
})
after(stopApi)

describe('profesores admin: alta con contrato (transaccion)', () => {
  test('permisos: Recepcion 403', async () => {
    assert.equal((await api('POST', '/api/admin/profesores', { token: recep, body: { dni: 1, nombre_apellido: 'x', condiciones: [] } })).status, 403)
    assert.equal((await api('GET', '/api/admin/profesores/1')).status, 401)
  })
  test('alta OK crea usuario + profesor + contrato + condiciones; password por defecto = dni (hash)', async () => {
    const r = await crear()
    assert.equal(r.status, 201, JSON.stringify(r.body))
    const [u] = await q(`SELECT password_u FROM usuarios WHERE dni_u=40000001`)
    assert.notEqual(u.password_u, '40000001')
    assert.equal((await q(`SELECT count(*)::int n FROM contrato_condiciones WHERE id_contrato=$1`, [r.body.id_contrato]))[0].n, 1)
  })
  test('DNI duplicado -> 409 (solo si la BD tiene UNIQUE en usuarios.dni_u; el schema de test NO lo trae)', async (t) => {
    const [{ n }] = await q("SELECT count(*)::int n FROM pg_indexes WHERE tablename='usuarios' AND indexdef ILIKE '%UNIQUE%dni_u%'")
    if (!n) return t.skip('schema de test sin UNIQUE(dni_u); en el codigo la unicidad depende 100% de la BD')
    assert.equal((await crear()).status, 409)
  })
  test('condiciones invalidas -> 400 y rollback total (no queda usuario ni profesor huerfano)', async () => {
    const malas = [
      [], [cond(disc, 'porcentaje', 101)], [cond(disc, 'por_hora', 0)], [cond(disc, 'por_hora', -5)],
      [cond(disc, 'raro', 5)], [cond(disc), cond(disc, 'monto_fijo', 10)], [{ id_disciplina: disc, modalidad: 'por_hora' }],
    ]
    for (const [i, condiciones] of malas.entries()) {
      const dni = 40000100 + i
      const r = await crear({ dni, condiciones })
      assert.equal(r.status, 400, `caso ${i}: ${r.status} ${JSON.stringify(r.body)}`)
      assert.equal((await q(`SELECT count(*)::int n FROM usuarios WHERE dni_u=$1`, [dni]))[0].n, 0, `caso ${i} dejo usuario huerfano`)
    }
  })
  test('BUG: disciplina inexistente deberia ser 400, no 500; y no dejar usuario huerfano', async () => {
    const r = await crear({ dni: 40000200, condiciones: [cond(99999)] })
    assert.ok(r.status === 400 || r.status === 404, `devolvio ${r.status}`)
    assert.equal((await q(`SELECT count(*)::int n FROM usuarios WHERE dni_u=40000200`))[0].n, 0)
  })
  test('BUG: fecha_alta invalida (2026-02-30) deberia ser 400, no 500', async () => {
    const r = await crear({ dni: 40000201, fecha_alta: '2026-02-30' })
    assert.equal(r.status, 400, `devolvio ${r.status}`)
  })
  test('RIESGO: duracion_meses sin fecha_vencimiento: el servicio no calcula el vencimiento (depende de un trigger de prod)', async () => {
    const r = await crear({ dni: 40000202, fecha_alta: '2026-01-31', duracion_meses: 1 })
    const [c] = await q(`SELECT fecha_vencimiento FROM contratos_profesor WHERE id_contrato=$1`, [r.body.id_contrato])
    assert.ok(c.fecha_vencimiento, 'fecha_vencimiento queda NULL: el contrato nunca vence por el job')
  })
})

describe('profesores admin: renovacion de contrato', () => {
  let id
  before(async () => { id = (await crear({ dni: 40000300, nombre_apellido: 'Renov' })).body.id_profesor })
  test('renovar rescinde el vigente y deja uno solo vigente', async () => {
    const r = await api('POST', `/api/admin/profesores/${id}/contratos`, { token: admin, body: { condiciones: [cond(disc, 'monto_fijo', 700)] } })
    assert.equal(r.status, 201, JSON.stringify(r.body))
    const cs = await q(`SELECT estado, fecha_baja, tipo_baja FROM contratos_profesor WHERE id_profesor=$1 ORDER BY id_contrato`, [id])
    assert.deepEqual(cs.map(c => c.estado), ['rescindido', 'vigente'])
    assert.ok(cs[0].fecha_baja)
  })
  test('renovacion invalida hace rollback: el contrato vigente NO se rescinde', async () => {
    const r = await api('POST', `/api/admin/profesores/${id}/contratos`, { token: admin, body: { condiciones: [] } })
    assert.equal(r.status, 400)
    assert.equal((await q(`SELECT count(*)::int n FROM contratos_profesor WHERE id_profesor=$1 AND estado='vigente'`, [id]))[0].n, 1)
  })
  test('BUG: renovar un profesor inexistente deberia ser 404, no 500', async () => {
    const r = await api('POST', '/api/admin/profesores/987654/contratos', { token: admin, body: { condiciones: [cond(disc)] } })
    assert.ok(r.status === 404 || r.status === 400, `devolvio ${r.status}`)
  })
  test('RIESGO: renovacion con fecha_alta anterior a la baja del contrato rescindido (hoy) deja contratos solapados en el rango de sueldos', async () => {
    const r = await api('POST', `/api/admin/profesores/${id}/contratos`, { token: admin, body: { fecha_alta: '2020-01-01', condiciones: [cond(disc2, 'monto_fijo', 1)] } })
    assert.notEqual(r.status, 201, 'se acepto fecha_alta retroactiva anterior a contratos previos (periodos solapados)')
  })
  test('concurrencia: dos renovaciones simultaneas -> a lo sumo 1 vigente, sin 500', async () => {
    const rs = await Promise.all([1, 2, 3].map(() => api('POST', `/api/admin/profesores/${id}/contratos`, { token: admin, body: { condiciones: [cond(disc, 'monto_fijo', 5)] } })))
    assert.equal((await q(`SELECT count(*)::int n FROM contratos_profesor WHERE id_profesor=$1 AND estado='vigente'`, [id]))[0].n, 1)
    assert.deepEqual(rs.map(r => r.status).filter(s => s >= 500), [], rs.map(r => r.status).join(','))
  })
})

describe('profesores admin: datos y apto medico', () => {
  let id
  before(async () => { id = (await crear({ dni: 40000400, nombre_apellido: 'Datos' })).body.id_profesor })
  test('apto medico: vencimiento = +1 anio, bisiesto 2024-02-29 -> 2025-02-28; null limpia', async () => {
    const a = await api('PUT', `/api/admin/profesores/${id}/apto-medico`, { token: admin, body: { fecha_entrega: '2024-02-29' } })
    assert.equal(a.status, 200)
    const [p] = await q(`SELECT to_char(venc_ficha_medica,'YYYY-MM-DD') v FROM profesores WHERE id_profesor=$1`, [id])
    assert.equal(p.v, '2025-02-28')
    await api('PUT', `/api/admin/profesores/${id}/apto-medico`, { token: admin, body: { fecha_entrega: null } })
    assert.equal((await q(`SELECT venc_ficha_medica v FROM profesores WHERE id_profesor=$1`, [id]))[0].v, null)
    assert.equal((await api('PUT', '/api/admin/profesores/987654/apto-medico', { token: admin, body: { fecha_entrega: '2026-01-01' } })).status, 404)
    assert.equal((await api('PUT', `/api/admin/profesores/${id}/apto-medico`, { token: admin, body: { fecha_entrega: '2026-02-30' } })).status, 400)
  })
  test('PUT /:id actualiza parcial; 404 inexistente', async () => {
    const r = await api('PUT', `/api/admin/profesores/${id}`, { token: admin, body: { celular: '123' } })
    assert.equal(r.body.celular_p, '123'); assert.equal(r.body.nomap_p, 'Datos')
    assert.equal((await api('PUT', '/api/admin/profesores/987654', { token: admin, body: { celular: '1' } })).status, 404)
  })
  test('BUG-menor: PUT /:id no puede vaciar un campo (mail:null / direccion:"" se ignoran por COALESCE)', async () => {
    await api('PUT', `/api/admin/profesores/${id}`, { token: admin, body: { mail: 'a@b.com' } })
    await api('PUT', `/api/admin/profesores/${id}`, { token: admin, body: { mail: null } })
    assert.equal((await q(`SELECT mail_p FROM profesores WHERE id_profesor=$1`, [id]))[0].mail_p, null, 'mail no se pudo borrar')
  })
  test('GET /:id/contratos historial con condiciones', async () => {
    const r = await api('GET', `/api/admin/profesores/${id}/contratos`, { token: admin })
    assert.equal(r.status, 200); assert.equal(r.body.length, 1); assert.equal(r.body[0].condiciones.length, 1)
  })
  test('GET /:id/alumnos incluye alumnos de horarios como co-profesor', async () => {
    const [a] = await q(`INSERT INTO actividades (id_disciplina,nombre_a,max_inasistencia) VALUES ($1,'act',3) RETURNING id_actividad`, [disc])
    const [h] = await q(`INSERT INTO horarios (id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual) VALUES ($1,'Lunes','10:00',9,0) RETURNING id_horario`, [a.id_actividad])
    await q(`INSERT INTO horario_profesores VALUES ($1,$2)`, [h.id_horario, id])
    const u = await mkUser('Cliente', 40000401)
    const [c] = await q(`INSERT INTO clientes (id_usuario,nomap_c,activo_c) VALUES ($1,'Alumno Co',true) RETURNING id_cliente`, [u])
    await q(`INSERT INTO inscripcion (id_cliente,id_actividad,fecha_inscripcion,id_horario) VALUES ($1,$2,'2026-01-01',$3)`, [c.id_cliente, a.id_actividad, h.id_horario])
    const r = await api('GET', `/api/admin/profesores/${id}/alumnos`, { token: admin })
    assert.equal(r.body.length, 1)
  })
})

describe('profesor (rol Profesor): rutas propias', () => {
  let tok, idp, idCliente, hid
  before(async () => {
    const dni = 40000500
    const r = await crear({ dni, nombre_apellido: 'Titular' })
    idp = r.body.id_profesor
    tok = tokenFor(r.body.id_usuario, 'Profesor')
    const [a] = await q(`INSERT INTO actividades (id_disciplina,nombre_a,max_inasistencia) VALUES ($1,'act2',3) RETURNING id_actividad`, [disc])
    hid = (await q(`INSERT INTO horarios (id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual,id_profesor) VALUES ($1,'Martes','10:00',9,0,$2) RETURNING id_horario`, [a.id_actividad, idp]))[0].id_horario
    const u = await mkUser('Cliente', 40000501)
    idCliente = (await q(`INSERT INTO clientes (id_usuario,nomap_c,activo_c) VALUES ($1,'Alumno T',true) RETURNING id_cliente`, [u]))[0].id_cliente
    const [i] = await q(`INSERT INTO inscripcion (id_cliente,id_actividad,fecha_inscripcion,id_horario) VALUES ($1,$2,'2026-01-01',$3) RETURNING id_inscripto`, [idCliente, a.id_actividad, hid])
    // dos suscripciones (meses distintos) para el mismo alumno
    for (const f of ['2026-02-01', '2026-03-01'])
      await q(`INSERT INTO suscripciones (id_inscripto,pago_s,tipo_pago_s,fecha_s,cantidad_dias,inasistencias_s) VALUES ($1,true,'efectivo',$2,2,0)`, [i.id_inscripto, f])
    // un co-profesor
    const rc = await crear({ dni: 40000502, nombre_apellido: 'Co' })
    await q(`INSERT INTO horario_profesores VALUES ($1,$2)`, [hid, rc.body.id_profesor])
    ids2.co = tokenFor(rc.body.id_usuario, 'Profesor')
  })
  const ids2 = {}
  test('solo rol Profesor', async () => {
    assert.equal((await api('GET', '/api/profesor/alumnos', { token: admin })).status, 403)
    assert.equal((await api('GET', '/api/profesor/alumnos')).status, 401)
  })
  test('/alumnos no duplica al alumno con varias suscripciones (DISTINCT)', async () => {
    const r = await api('GET', '/api/profesor/alumnos', { token: tok })
    assert.equal(r.status, 200)
    assert.equal(r.body.filter(a => a.id_cliente === idCliente).length, 1, `filas del alumno: ${r.body.length}`)
  })
  test('RIESGO: el co-profesor (que cobra sueldo por el horario) no ve a los alumnos en /api/profesor/alumnos', async () => {
    const r = await api('GET', '/api/profesor/alumnos', { token: ids2.co })
    assert.ok(r.body.some(a => a.id_cliente === idCliente), 'el co-profesor ve 0 alumnos')
  })
  test('rutinas: alumno ajeno -> 404; propio -> 200 y reemplaza la rutina previa', async () => {
    const u = await mkUser('Cliente', 40000503)
    const [aj] = await q(`INSERT INTO clientes (id_usuario,nomap_c,activo_c) VALUES ($1,'Ajeno',true) RETURNING id_cliente`, [u])
    assert.equal((await api('POST', '/api/profesor/rutinas', { token: tok, body: { id_cliente: aj.id_cliente, mes: 'Marzo', dias: [] } })).status, 404)
    const [{ id_categoria }] = await q(`INSERT INTO categorias_ejercicio (nombre_categoria) VALUES ('Pecho') RETURNING id_categoria`)
    const [{ id_ejercicio }] = await q(`INSERT INTO ejercicios (nombre_e,id_categoria) VALUES ('Press',$1) RETURNING id_ejercicio`, [id_categoria])
    const body = { id_cliente: idCliente, mes: 'Marzo', semana: 1, dias: [{ dia: 1, ejercicios: [{ id_ejercicio, series: 3, repeticiones: 10, peso: 20.5 }] }] }
    assert.equal((await api('POST', '/api/profesor/rutinas', { token: tok, body })).status, 200)
    assert.equal((await api('POST', '/api/profesor/rutinas', { token: tok, body })).status, 200)
    assert.equal((await q(`SELECT count(*)::int n FROM cronograma WHERE id_cliente=$1`, [idCliente]))[0].n, 1)
    // mes invalido (CHECK) -> deberia ser 400
    const bad = await api('POST', '/api/profesor/rutinas', { token: tok, body: { ...body, mes: 'Marzzo' } })
    assert.ok(bad.status < 500, `mes invalido devolvio ${bad.status}`)
    // el 500 de arriba no debe haber destruido la rutina previa (rollback)
    assert.equal((await q(`SELECT count(*)::int n FROM cronograma WHERE id_cliente=$1`, [idCliente]))[0].n, 1)
  })
  test('perfil: GET y PATCH; mail invalido -> 400', async () => {
    assert.equal((await api('GET', '/api/profesor/perfil', { token: tok })).status, 200)
    assert.equal((await api('PATCH', '/api/profesor/perfil', { token: tok, body: { mail: 'no-mail' } })).status, 400)
    const r = await api('PATCH', '/api/profesor/perfil', { token: tok, body: { celular: '999' } })
    assert.equal(r.body.perfil.celular_p, '999')
  })
})
