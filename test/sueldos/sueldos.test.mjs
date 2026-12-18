import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { startApi, stopApi, api, q, tokenFor, reset, mkUser } from './helpers.mjs'

// Marzo 2026: empieza en domingo -> 5 lunes (2,9,16,23,30) y 4 miercoles (4,11,18,25).
const D = '2026-03-01', H = '2026-03-31'
let admin
const ids = {}

const mkProf = async (nombre, dni) => {
  const u = await mkUser('Profesor', dni)
  return (await q(`INSERT INTO profesores (id_usuario,nomap_p,huella_p,activo_p) VALUES ($1,$2,'',true) RETURNING id_profesor`, [u, nombre]))[0].id_profesor
}
const mkContrato = async (idp, alta, conds, { baja = null, estado = 'vigente' } = {}) => {
  const c = (await q(
    `INSERT INTO contratos_profesor (id_profesor,fecha_alta,estado,fecha_baja,tipo_baja) VALUES ($1,$2,$3,$4,$5) RETURNING id_contrato`,
    [idp, alta, estado, baja, baja ? 'manual' : null]))[0].id_contrato
  for (const [d, m, v] of conds) await q(`INSERT INTO contrato_condiciones (id_contrato,id_disciplina,modalidad,valor) VALUES ($1,$2,$3,$4)`, [c, d, m, v])
  return c
}
const mkDisc = async (nombre, precio = {}) => {
  const p = (await q(`INSERT INTO precios (precio_1,precio_2,precio_3,precio_4,precio_5,precio_6,precio_dia,
      precio_1_profesor,precio_2_profesor,precio_3_profesor) VALUES (1,1,1,1,1,1,1,$1,$2,$3) RETURNING id_precio`,
    [precio.p1 || 0, precio.p2 || 0, precio.p3 || 0]))[0].id_precio
  const d = (await q(`INSERT INTO disciplinas (nombre_d,descripcion_d,id_precio) VALUES ($1,'x',$2) RETURNING id_disciplina`, [nombre, p]))[0].id_disciplina
  const a = (await q(`INSERT INTO actividades (id_disciplina,nombre_a,max_inasistencia) VALUES ($1,$2,3) RETURNING id_actividad`, [d, nombre + ' act']))[0].id_actividad
  return { d, a }
}
const mkHorario = async (a, dia, hora, idp) =>
  (await q(`INSERT INTO horarios (id_actividad,dia_h,hora_h,cupo_maximo,cupo_actual,id_profesor) VALUES ($1,$2,$3,20,0,$4) RETURNING id_horario`, [a, dia, hora, idp]))[0].id_horario
const mkAlumno = async (nombre, a, h, { activo = true, dias = 2, pagos = [], dni } = {}) => {
  const u = await mkUser('Cliente', dni)
  const c = (await q(`INSERT INTO clientes (id_usuario,nomap_c,activo_c) VALUES ($1,$2,$3) RETURNING id_cliente`, [u, nombre, activo]))[0].id_cliente
  const i = (await q(`INSERT INTO inscripcion (id_cliente,id_actividad,fecha_inscripcion,id_horario) VALUES ($1,$2,'2026-01-01',$3) RETURNING id_inscripto`, [c, a, h]))[0].id_inscripto
  const s = (await q(`INSERT INTO suscripciones (id_inscripto,pago_s,tipo_pago_s,fecha_s,cantidad_dias,inasistencias_s,entradas_totales,entradas_restantes)
     VALUES ($1,true,'efectivo','2026-03-01',$2,0,8,8) RETURNING id_suscripcion`, [i, dias]))[0].id_suscripcion
  for (const [monto, fecha, anulado] of pagos)
    await q(`INSERT INTO movimientos (id_categoria,id_suscripcion,id_inscripto,tipo_m,origen_m,monto_m,fecha_m,anulado_m)
             VALUES ($1,$2,$3,'Ingreso','Automatico',$4,$5,$6)`, [ids.catIng, s, i, monto, fecha, !!anulado])
  return { c, i, s }
}
const sueldo = (idp, desde = D, hasta = H) =>
  api('GET', `/api/admin/sueldos/profesor/${idp}?desde=${desde}&hasta=${hasta}`, { token: admin })

before(async () => {
  await startApi()
  await reset()
  const adminU = await mkUser('Administrador', 1)
  admin = tokenFor(adminU, 'Administrador')
  ids.recep = await mkUser('Recepcion', 2)
  ids.catIng = (await q(`INSERT INTO categorias_movimiento (nombre_cm,tipo_cm) VALUES ('Cuota','Ingreso') RETURNING id_categoria`))[0].id_categoria
  ids.catSueldo = (await q(`INSERT INTO categorias_movimiento (nombre_cm,tipo_cm) VALUES ('Sueldo','Egreso') RETURNING id_categoria`))[0].id_categoria

  // Natacion: precio profesor 2 dias = 3000, 3 dias = 0 (cae al valor fijo del contrato)
  const nat = await mkDisc('Natacion', { p2: 3000 })
  const fun = await mkDisc('Funcional')
  const pil = await mkDisc('Pilates')
  const yoga = await mkDisc('Yoga')

  // P1: monto fijo Natacion. P2: co-profesor de Natacion con porcentaje 10.
  ids.p1 = await mkProf('P1 Fijo', 11); ids.p2 = await mkProf('P2 Pct', 12)
  await mkContrato(ids.p1, '2026-01-01', [[nat.d, 'monto_fijo', 1000]])
  await mkContrato(ids.p2, '2026-01-01', [[nat.d, 'porcentaje', 10]])
  const hNat = await mkHorario(nat.a, 'Lunes', '09:00', ids.p1)
  await q(`INSERT INTO horario_profesores VALUES ($1,$2)`, [hNat, ids.p2])
  await q(`INSERT INTO horario_profesores VALUES ($1,$2)`, [hNat, ids.p1]) // titular tambien como co-profesor (no debe duplicar)
  await mkAlumno('C1 dos dias', nat.a, hNat, { dias: 2, pagos: [[10000, '2026-03-05']], dni: 101 })
  await mkAlumno('C2 tres dias', nat.a, hNat, { dias: 3, pagos: [[8000.55, '2026-03-06'], [2000.10, '2026-03-07']], dni: 102 })
  await mkAlumno('C3 inactivo', nat.a, hNat, { dias: 1, activo: false, pagos: [[5000, '2026-03-08']], dni: 103 })
  await mkAlumno('C4 anulado', nat.a, hNat, { pagos: [[9999, '2026-03-09', true]], dni: 104 })
  await mkAlumno('C5 fuera de rango', nat.a, hNat, { pagos: [[7777, '2026-04-01']], dni: 105 })
  await mkAlumno('C6 borde 31', nat.a, hNat, { dias: 1, pagos: [[1000, '2026-03-31']], dni: 106 })
  await mkAlumno('C7 borde 28/2', nat.a, hNat, { pagos: [[4444, '2026-02-28']], dni: 107 })

  // P3: por_hora funcional, Lunes 10:00 y Miercoles 18:00. P5: co-profesor solo del lunes.
  ids.p3 = await mkProf('P3 Hora', 13); ids.p5 = await mkProf('P5 CoHora', 15)
  await mkContrato(ids.p3, '2026-01-01', [[fun.d, 'por_hora', 500]])
  await mkContrato(ids.p5, '2026-01-01', [[fun.d, 'por_hora', 500]])
  ids.hLun = await mkHorario(fun.a, 'Lunes', '10:00', ids.p3)
  ids.hMie = await mkHorario(fun.a, 'Miercoles', '18:00', ids.p3)
  await q(`INSERT INTO horario_profesores VALUES ($1,$2)`, [ids.hLun, ids.p5])
  await q(`INSERT INTO horario_profesores VALUES ($1,$2)`, [ids.hMie, ids.p3]) // titular duplicado como co-prof

  // P4: redondeo. 100.05 * 10% = 10.005
  ids.p4 = await mkProf('P4 Redondeo', 14)
  await mkContrato(ids.p4, '2026-01-01', [[yoga.d, 'porcentaje', 10]])
  const hYoga = await mkHorario(yoga.a, 'Martes', '08:00', ids.p4)
  await mkAlumno('Y1', yoga.a, hYoga, { pagos: [[100.05, '2026-03-10']], dni: 201 })

  // P6: cambio de contrato a mitad del rango (viejo 500 hasta 20/3, nuevo 1000 desde 20/3). Pilates los lunes.
  ids.p6 = await mkProf('P6 Renov', 16)
  await mkContrato(ids.p6, '2026-01-01', [[pil.d, 'por_hora', 500]], { baja: '2026-03-20', estado: 'rescindido' })
  await mkContrato(ids.p6, '2026-03-20', [[pil.d, 'por_hora', 1000]])
  await mkHorario(pil.a, 'Lunes', '11:00', ids.p6)

  // P7: contrato que arranca despues del rango
  ids.p7 = await mkProf('P7 Futuro', 17)
  await mkContrato(ids.p7, '2026-06-01', [[yoga.d, 'por_hora', 100]])
})
after(stopApi)

describe('sueldos: validacion de rango', () => {
  test('requiere admin y token', async () => {
    assert.equal((await api('GET', `/api/admin/sueldos?desde=${D}&hasta=${H}`)).status, 401)
    assert.equal((await api('GET', `/api/admin/sueldos?desde=${D}&hasta=${H}`, { token: tokenFor(ids.recep, 'Recepcion') })).status, 403)
  })
  test('400 sin params / formato malo / hasta<desde', async () => {
    for (const qs of ['', '?desde=2026-03-01', '?desde=01/03/2026&hasta=31/03/2026', `?desde=${H}&hasta=${D}`]) {
      const r = await api('GET', '/api/admin/sueldos' + qs, { token: admin })
      assert.equal(r.status, 400, qs)
    }
  })
  test('BUG: fecha inexistente 2026-02-30 deberia ser 400 (la regex solo valida formato)', async () => {
    const r = await api('GET', '/api/admin/sueldos?desde=2026-02-30&hasta=2026-03-10', { token: admin })
    assert.equal(r.status, 400, `devolvio ${r.status}`)
  })
})

describe('sueldos: calculo por modalidad', () => {
  test('monto_fijo: precio profesor por dias + fallback + bordes de rango + anulados', async () => {
    const r = await sueldo(ids.p1)
    assert.equal(r.status, 200)
    const c = r.body.condiciones[0]
    // C1 (2 dias => 3000) + C2 (3 dias, precio 0 => 1000) + C3 inactivo (1000) + C6 borde 31 (1000).
    assert.equal(c.monto, 6000)
    assert.equal(c.clientes, 4)
    assert.equal(r.body.monto_final, 6000)
  })
  test('monto_fijo: un alumno con 2 pagos en el rango cuenta una sola vez', async () => {
    const r = await sueldo(ids.p1)
    const c2 = r.body.condiciones[0].detalle.filter(a => a.cliente_nombre === 'C2 tres dias')
    assert.equal(c2.length, 1)
  })
  test('porcentaje (co-profesor): suma pagos del rango x %, excluye anulados/fuera de rango', async () => {
    const r = await sueldo(ids.p2)
    assert.equal(r.status, 200)
    const c = r.body.condiciones[0]
    // recaudado = 10000 + 10000.65 + 5000 + 1000 = 26000.65 -> 10% = 2600.065
    // C3 (inactivo hoy) pagó en el rango: cuenta igual que en monto_fijo (ver test INCONSISTENCIA)
    assert.equal(c.clientes, 4)
    assert.ok([2600.06, 2600.07].includes(c.monto), String(c.monto))
  })
  test('INCONSISTENCIA: porcentaje excluye alumnos inactivos que si pagaron en el rango; monto_fijo los incluye', async () => {
    const pct = (await sueldo(ids.p2)).body.condiciones[0]
    const fijo = (await sueldo(ids.p1)).body.condiciones[0]
    const enPct = pct.detalle.some(d => d.cliente_nombre === 'C3 inactivo')
    const enFijo = fijo.detalle.some(d => d.cliente_nombre === 'C3 inactivo')
    assert.equal(enPct, enFijo, `inactivo pagador: en porcentaje=${enPct}, en monto_fijo=${enFijo}`)
  })
  test('redondeo: 100.05 * 10% = 10.005 deberia redondear a 10.01 (half-up); toFixed(2) sobre float da 10.00', async () => {
    const r = await sueldo(ids.p4)
    assert.equal(r.body.monto_final, 10.01, `devolvio ${r.body.monto_final}`)
  })
  test('por_hora: lunes+miercoles de marzo = 9 clases x 500 (titular duplicado en horario_profesores no duplica)', async () => {
    const r = await sueldo(ids.p3)
    assert.equal(r.body.condiciones[0].horas, 9)
    assert.equal(r.body.monto_final, 4500)
  })
  test('por_hora: co-profesor cobra completo solo su horario (lunes = 5 x 500)', async () => {
    assert.equal((await sueldo(ids.p5)).body.monto_final, 2500)
  })
  test('por_hora: rango parcial inclusive en ambos extremos', async () => {
    assert.equal((await sueldo(ids.p3, '2026-03-02', '2026-03-02')).body.monto_final, 500)
    assert.equal((await sueldo(ids.p3, '2026-03-10', '2026-03-18')).body.monto_final, 1500) // mie 11, lun 16, mie 18
    assert.equal((await sueldo(ids.p3, '2026-03-03', '2026-03-03')).body.monto_final, 0)
  })
  test('por_hora: ausencia descuenta, destildar restituye, marcar 2 veces es idempotente', async () => {
    const put = (asistio) => api('PUT', '/api/admin/sueldos/asistencia', {
      token: admin, body: { id_profesor: ids.p3, marcas: [{ id_horario: ids.hLun, fecha: '2026-03-09', asistio }] } })
    assert.equal((await put(false)).status, 200)
    assert.equal((await put(false)).status, 200)
    assert.equal((await sueldo(ids.p3)).body.monto_final, 4000)
    assert.equal((await sueldo(ids.p5)).body.monto_final, 2500, 'la ausencia de P3 no afecta a P5')
    assert.equal((await put(true)).status, 200)
    assert.equal((await sueldo(ids.p3)).body.monto_final, 4500)
  })
  test('asistencia: 400 sin id_profesor/marcas', async () => {
    assert.equal((await api('PUT', '/api/admin/sueldos/asistencia', { token: admin, body: {} })).status, 400)
  })
  test('BUG: asistencia con fecha invalida deberia ser 400, no 500', async () => {
    const r = await api('PUT', '/api/admin/sueldos/asistencia', { token: admin,
      body: { id_profesor: ids.p3, marcas: [{ id_horario: ids.hLun, fecha: '2026-13-45', asistio: false }] } })
    assert.equal(r.status, 400, `devolvio ${r.status}`)
  })
  test('RIESGO: marcar falta de un profesor en un horario que no es suyo no deberia aceptarse', async () => {
    const r = await api('PUT', '/api/admin/sueldos/asistencia', { token: admin,
      body: { id_profesor: ids.p1, marcas: [{ id_horario: ids.hMie, fecha: '2026-03-04', asistio: false }] } })
    assert.ok(r.status >= 400, `se acepto (status ${r.status}) una falta en horario ajeno`)
  })
  test('RIESGO: fecha que no cae en el dia de la semana del horario se acepta (no afecta monto, ensucia datos)', async () => {
    const r = await api('PUT', '/api/admin/sueldos/asistencia', { token: admin,
      body: { id_profesor: ids.p3, marcas: [{ id_horario: ids.hLun, fecha: '2026-03-03', asistio: false }] } }) // martes
    assert.ok(r.status >= 400, `se acepto falta un martes para horario de Lunes (status ${r.status})`)
    await q(`DELETE FROM asistencia_profesor WHERE fecha='2026-03-03'`)
  })
})

describe('sueldos: contratos y rango', () => {
  test('profesor sin contrato en el rango: 404 en detalle y omitido en listado', async () => {
    assert.equal((await sueldo(ids.p7)).status, 404)
    const list = await api('GET', `/api/admin/sueldos?desde=${D}&hasta=${H}`, { token: admin })
    assert.equal(list.status, 200)
    assert.ok(!list.body.some(s => s.profesor_id === ids.p7))
    assert.ok(list.body.some(s => s.profesor_id === ids.p1))
  })
  test('listado y detalle coinciden en monto por profesor', async () => {
    const list = (await api('GET', `/api/admin/sueldos?desde=${D}&hasta=${H}`, { token: admin })).body
    for (const p of [ids.p1, ids.p2, ids.p3, ids.p4, ids.p5]) {
      const d = (await sueldo(p)).body
      assert.equal(list.find(s => s.profesor_id === p).monto, d.monto_final, `prof ${p}`)
    }
  })
  test('RIESGO: contrato cambiado a mitad del rango -> se liquida TODO el rango con el contrato mas nuevo (sin prorrateo)', async () => {
    const r = await sueldo(ids.p6)
    assert.equal(r.status, 200)
    // lunes 2,9,16 con contrato viejo (500) + 23,30 con nuevo (1000) = 3500; el codigo da 5 x 1000 = 5000
    assert.equal(r.body.monto_final, 3500, `devolvio ${r.body.monto_final}`)
  })
  test('rango previo al contrato -> 404', async () => {
    assert.equal((await sueldo(ids.p1, '2025-01-01', '2025-01-31')).status, 404)
  })
  test('profesor inexistente 404; id no numerico no deberia ser 500', async () => {
    assert.equal((await sueldo(999999)).status, 404)
    const r = await sueldo('abc')
    assert.ok(r.status < 500, `devolvio ${r.status}`)
  })
})

describe('sueldos: pagos', () => {
  const pagar = (over = {}) => api('POST', '/api/admin/sueldos/pago', { token: admin, body: {
    profesor_id: ids.p3, profesor_nombre: 'P3 Hora', desde: '2026-03-01', hasta: '2026-03-15', medio_pago: 'Efectivo', ...over } })
  const calculado = async (idp, d, h) => (await sueldo(idp, d, h)).body.monto_final

  test('registra pago (201) con el monto calculado por el sistema + Egreso automatico con mismo monto, categoria Sueldo', async () => {
    const esperado = await calculado(ids.p3, '2026-03-01', '2026-03-15')
    assert.ok(esperado > 0)
    const r = await pagar({ monto: 1234.5 }) // el monto enviado se ignora
    assert.equal(r.status, 201, JSON.stringify(r.body))
    assert.equal(Number(r.body.monto), esperado)
    const mov = await q(`SELECT * FROM movimientos WHERE tipo_m='Egreso' AND id_categoria=$1`, [ids.catSueldo])
    assert.equal(mov.length, 1)
    assert.equal(Number(mov[0].monto_m), esperado)
    assert.equal(mov[0].origen_m, 'Automatico')
    assert.equal((await sueldo(ids.p3, '2026-03-01', '2026-03-15')).body.estado, 'Pagado')
  })
  test('pago duplicado o superpuesto -> 409; tramo contiguo -> 201; sin movimientos huerfanos', async () => {
    assert.equal((await pagar()).status, 409)
    assert.equal((await pagar({ desde: '2026-03-15', hasta: '2026-03-20' })).status, 409)
    assert.equal((await pagar({ desde: '2026-02-20', hasta: '2026-03-01' })).status, 409)
    assert.equal((await pagar({ desde: '2026-03-16', hasta: '2026-03-31' })).status, 201)
    const cnt = await q(`SELECT count(*)::int n FROM movimientos WHERE id_categoria=$1`, [ids.catSueldo])
    assert.equal(cnt[0].n, 2)
  })
  test('RIESGO: listado marca "Pagado" si el rango consultado se superpone parcialmente con un pago', async () => {
    const l = (await api('GET', '/api/admin/sueldos?desde=2026-03-10&hasta=2026-04-10', { token: admin })).body
    // documenta el comportamiento actual: Pagado aunque 04-01..04-10 no este pago
    assert.equal(l.find(s => s.profesor_id === ids.p3).estado, 'Pendiente', 'queda Pagado con tramo 04-01..04-10 sin pagar')
  })
  test('validaciones: periodo con sueldo $0 o sin contrato, faltantes, formato', async () => {
    // P1 cobra por alumno que paga: en 2027 no hay pagos de alumnos => $0
    const cero = await pagar({ profesor_id: ids.p1, desde: '2027-02-01', hasta: '2027-02-28' })
    assert.equal(cero.status, 400, JSON.stringify(cero.body))
    // P7 no tenia contrato antes de junio 2026
    assert.equal((await pagar({ profesor_id: ids.p7, desde: '2026-03-01', hasta: '2026-03-31' })).status, 400)
    assert.equal((await pagar({ medio_pago: undefined, desde: '2026-05-01', hasta: '2026-05-10' })).status, 400)
    assert.equal((await pagar({ desde: '1/5/2026', hasta: '2026-05-10' })).status, 400)
  })
  test('BUG: desde > hasta se acepta en el pago', async () => {
    const r = await pagar({ desde: '2026-06-30', hasta: '2026-06-01', monto: 5 })
    assert.equal(r.status, 400, `devolvio ${r.status}`)
  })
  test('monto no numerico ("abc") se ignora: se guarda el calculado', async () => {
    const esperado = await calculado(ids.p3, '2026-07-01', '2026-07-10')
    const r = await pagar({ monto: 'abc', desde: '2026-07-01', hasta: '2026-07-10' })
    assert.equal(r.status, 201, JSON.stringify(r.body))
    assert.equal(Number(r.body.monto), esperado)
  })
  test('BUG: fecha inexistente 2026-02-30 deberia ser 400, no 500', async () => {
    const r = await pagar({ desde: '2026-02-30', hasta: '2026-03-01', monto: 5 })
    assert.equal(r.status, 400, `devolvio ${r.status}`)
  })
  test('profesor inexistente deberia ser 404/400, no 500 (FK)', async () => {
    const r = await pagar({ profesor_id: 987654, desde: '2026-08-01', hasta: '2026-08-10' })
    assert.ok(r.status === 404 || r.status === 400, `devolvio ${r.status}`)
  })
  test('medio_pago fuera del CHECK de movimientos: NO debe dejar sueldo (rollback) y deberia ser 400', async () => {
    const antes = (await q(`SELECT count(*)::int n FROM sueldos_pagados`))[0].n
    const r = await pagar({ medio_pago: 'Cheque', desde: '2026-09-01', hasta: '2026-09-10' })
    const despues = (await q(`SELECT count(*)::int n FROM sueldos_pagados`))[0].n
    assert.equal(despues, antes, 'la transaccion debe revertir el sueldo si falla el movimiento')
    assert.equal(r.status, 400, `devolvio ${r.status} (medio_pago no se valida)`)
  })
  test('decimales: el calculo 10.005 se guarda 10.01 igual en sueldo y movimiento', async () => {
    const r = await pagar({ profesor_id: ids.p4, monto: 100.456, desde: '2026-03-01', hasta: '2026-03-31' })
    assert.equal(r.status, 201, JSON.stringify(r.body))
    const sp = await q(`SELECT monto FROM sueldos_pagados WHERE id_profesor=$1 AND fecha_desde='2026-03-01'`, [ids.p4])
    const mv = await q(`SELECT monto_m FROM movimientos WHERE descripcion_m LIKE '%P4%2026-03-01%'`)
    assert.equal(Number(sp[0].monto), 10.01)
    assert.equal(Number(mv[0].monto_m), 10.01)
  })
  test('el monto del pago no lo decide el cliente: se guarda el calculado', async () => {
    const esperado = await calculado(ids.p5, '2026-11-01', '2026-11-30')
    const r = await pagar({ profesor_id: ids.p5, monto: 99999999, desde: '2026-11-01', hasta: '2026-11-30' })
    if (esperado > 0) {
      assert.equal(r.status, 201, JSON.stringify(r.body))
      assert.equal(Number(r.body.monto), esperado)
    } else {
      assert.equal(r.status, 400)
    }
    const [x] = await q(`SELECT count(*)::int n FROM sueldos_pagados WHERE monto = 99999999`)
    assert.equal(x.n, 0)
  })
  test('sin categoria "Sueldo" el pago la crea y genera igual el Egreso en caja', async () => {
    await q(`UPDATE categorias_movimiento SET nombre_cm='SueldoX' WHERE id_categoria=$1`, [ids.catSueldo])
    try {
      const r = await pagar({ desde: '2026-12-01', hasta: '2026-12-10' })
      const mv = await q(`SELECT count(*)::int n FROM movimientos WHERE descripcion_m LIKE '%2026-12-01%'`)
      assert.equal(r.status, 201, JSON.stringify(r.body))
      assert.equal(mv[0].n, 1, `201 sin movimiento de caja (movs=${mv[0].n})`)
    } finally {
      // volver a la categoria original: los movimientos de la creada pasan a ella
      await q(`UPDATE movimientos SET id_categoria=$1 WHERE id_categoria IN (SELECT id_categoria FROM categorias_movimiento WHERE nombre_cm='Sueldo' AND tipo_cm='Egreso')`, [ids.catSueldo])
      await q(`DELETE FROM categorias_movimiento WHERE nombre_cm='Sueldo' AND tipo_cm='Egreso'`)
      await q(`UPDATE categorias_movimiento SET nombre_cm='Sueldo' WHERE id_categoria=$1`, [ids.catSueldo])
    }
  })
  test('concurrencia: 6 pagos identicos simultaneos -> 1 solo sueldo, el resto 409 (no 500)', async () => {
    const body = { profesor_id: ids.p3, desde: '2027-01-01', hasta: '2027-01-31', medio_pago: 'Efectivo' }
    const rs = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/api/admin/sueldos/pago', { token: admin, body })))
    const n = (await q(`SELECT count(*)::int n FROM sueldos_pagados WHERE id_profesor=$1 AND fecha_desde='2027-01-01'`, [ids.p3]))[0].n
    const mov = (await q(`SELECT count(*)::int n FROM movimientos WHERE descripcion_m LIKE '%2027-01-01%'`))[0].n
    assert.equal(n, 1)
    assert.equal(mov, 1)
    assert.deepEqual(rs.map(r => r.status).filter(s => s !== 201 && s !== 409), [], `statuses: ${rs.map(r => r.status)}`)
  })
  test('concurrencia: pagos superpuestos NO identicos simultaneos -> se guarda 1 solo', async () => {
    const mk = (d, h) => api('POST', '/api/admin/sueldos/pago', { token: admin, body: { profesor_id: ids.p3, desde: d, hasta: h, medio_pago: 'Efectivo' } })
    await Promise.all([mk('2027-03-01', '2027-03-20'), mk('2027-03-10', '2027-03-31'), mk('2027-03-05', '2027-03-25')])
    const n = (await q(`SELECT count(*)::int n FROM sueldos_pagados WHERE id_profesor=$1 AND fecha_desde >= '2027-03-01' AND fecha_desde < '2027-04-01'`, [ids.p3]))[0].n
    assert.equal(n, 1, `se guardaron ${n} pagos superpuestos (SELECT sin lock ni exclusion constraint)`)
  })
  test('historial lista los pagos', async () => {
    const h = await api('GET', '/api/admin/sueldos/historial', { token: admin })
    assert.equal(h.status, 200)
    assert.ok(h.body.length >= 3)
  })
  test('RIESGO: Recepcion puede anular el Egreso automatico de un sueldo; el sueldo sigue "Pagado"', async () => {
    const mv = (await q(`SELECT id_movimiento FROM movimientos WHERE descripcion_m LIKE '%2026-03-01 a 2026-03-15%'`))[0]
    const r = await api('DELETE', `/api/admin/movimientos/${mv.id_movimiento}`, { token: tokenFor(ids.recep, 'Recepcion') })
    assert.notEqual(r.status, 200, 'se anulo el egreso de sueldo sin tocar sueldos_pagados')
  })
})

describe('sueldos: una inscripcion con varios horarios (inscripcion_horarios)', () => {
  test('porcentaje: el cobro unico se reparte entre los horarios; el profesor cobra solo su parte', async () => {
    const spin = await mkDisc('Spinning')
    const p8 = await mkProf('P8 Spinning', 801)
    await mkContrato(p8, '2026-01-01', [[spin.d, 'porcentaje', 10]])
    const hLun = await mkHorario(spin.a, 'Lunes', '19:00', p8)
    const hMie = await mkHorario(spin.a, 'Miercoles', '19:00', p8)
    const hVie = await mkHorario(spin.a, 'Viernes', '19:00', null) // lo da otro / nadie
    // un alumno, 3 dias, UN pago de 900 (el horario principal va por trigger, el resto a mano)
    const { i } = await mkAlumno('S1 tres dias', spin.a, hLun, { dias: 3, pagos: [[900, '2026-03-05']], dni: 802 })
    await q(`INSERT INTO inscripcion_horarios (id_inscripto, id_horario) VALUES ($1,$2),($1,$3)`, [i, hMie, hVie])

    const r = await sueldo(p8)
    assert.equal(r.status, 200)
    const c = r.body.condiciones[0]
    assert.equal(c.detalle.length, 2, 'una fila por horario del profesor')
    const recaudado = c.detalle.reduce((s, x) => s + Number(x.monto), 0)
    assert.equal(Math.round(recaudado), 600, 'le tocan 2 de 3 horarios: 900 * 2/3')
    assert.equal(c.monto, 60)
    assert.equal(c.clientes, 1, 'el alumno se cuenta una vez aunque aparezca en 2 horarios')
  })
})
