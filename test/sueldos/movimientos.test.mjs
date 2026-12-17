import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { startApi, stopApi, api, q, tokenFor, reset, mkUser } from './helpers.mjs'

let admin, recep, recep2, prof, catIng, catEgr

const mov = (over = {}, token = admin) => api('POST', '/api/admin/movimientos', { token, body: { id_categoria: catEgr, tipo_m: 'Egreso', monto_m: 100, ...over } })

before(async () => {
  await startApi()
  await reset()
  admin = tokenFor(await mkUser('Administrador', 1), 'Administrador')
  const r1 = await mkUser('Recepcion', 2); recep = tokenFor(r1, 'Recepcion')
  const r2 = await mkUser('Recepcion', 3); recep2 = tokenFor(r2, 'Recepcion')
  prof = tokenFor(await mkUser('Profesor', 4), 'Profesor')
  catIng = (await q(`INSERT INTO categorias_movimiento (nombre_cm,tipo_cm) VALUES ('Cuota','Ingreso') RETURNING id_categoria`))[0].id_categoria
  catEgr = (await q(`INSERT INTO categorias_movimiento (nombre_cm,tipo_cm) VALUES ('Gastos','Egreso') RETURNING id_categoria`))[0].id_categoria
})
after(stopApi)

describe('movimientos: permisos', () => {
  test('sin token 401, Profesor 403', async () => {
    assert.equal((await api('GET', '/api/admin/movimientos')).status, 401)
    assert.equal((await api('GET', '/api/admin/movimientos', { token: prof })).status, 403)
    assert.equal((await mov({}, prof)).status, 403)
  })
})

describe('movimientos: alta/validacion', () => {
  test('crea (201) y usa defaults Efectivo / Manual', async () => {
    const r = await mov({ descripcion_m: 'luz', fecha_m: '2026-03-10' })
    assert.equal(r.status, 201)
    assert.equal(r.body.medio_pago_m, 'Efectivo')
    const [m] = await q(`SELECT origen_m FROM movimientos WHERE id_movimiento=$1`, [r.body.id_movimiento])
    assert.equal(m.origen_m, 'Manual')
  })
  test('rechaza monto 0 / negativo / tipo / medio / fecha / categoria faltante', async () => {
    for (const over of [{ monto_m: 0 }, { monto_m: -1 }, { tipo_m: 'Otro' }, { medio_pago_m: 'Cheque' }, { fecha_m: '2026-02-30' }, { fecha_m: '10/03/2026' }, { id_categoria: undefined }]) {
      const r = await mov(over)
      assert.equal(r.status, 400, JSON.stringify(over) + ' => ' + r.status)
    }
  })
  test('BUG: id_categoria inexistente deberia ser 400/404, no 500 (FK)', async () => {
    const r = await mov({ id_categoria: 99999 })
    assert.ok(r.status === 400 || r.status === 404, `devolvio ${r.status}`)
  })
  test('RIESGO: tipo del movimiento distinto del tipo de la categoria (Egreso en categoria Ingreso) se acepta', async () => {
    const r = await mov({ id_categoria: catIng, tipo_m: 'Egreso' })
    assert.ok(r.status >= 400, `se acepto Egreso en categoria de Ingreso (status ${r.status})`)
  })
  test('decimales: 10.005 se guarda en 2 decimales; 0.1+0.2 en resumen no deberia dar 0.30000000000000004', async () => {
    await q('DELETE FROM movimientos')
    await mov({ monto_m: 0.1, fecha_m: '2026-04-01' })
    const c2 = (await q(`INSERT INTO categorias_movimiento (nombre_cm,tipo_cm) VALUES ('Otros','Egreso') RETURNING id_categoria`))[0].id_categoria
    await mov({ monto_m: 0.2, fecha_m: '2026-04-01', id_categoria: c2 })
    const r = await api('GET', '/api/admin/movimientos/resumen?fecha_desde=2026-04-01&fecha_hasta=2026-04-30', { token: admin })
    assert.equal(r.body.egresos, 0.3, `egresos=${r.body.egresos}`)
  })
})

describe('movimientos: listado/filtros/resumen', () => {
  before(async () => {
    await q('DELETE FROM movimientos')
    await mov({ monto_m: 100, fecha_m: '2026-03-01', descripcion_m: 'a' }, admin)
    await mov({ monto_m: 200, fecha_m: '2026-03-31', descripcion_m: 'b' }, recep)
    await mov({ monto_m: 400, fecha_m: '2026-04-01', descripcion_m: 'c' }, recep2)
    await mov({ monto_m: 1000, fecha_m: '2026-03-15', id_categoria: catIng, tipo_m: 'Ingreso', descripcion_m: 'd' }, admin)
    await mov({ monto_m: 2000, fecha_m: '2025-03-15', id_categoria: catIng, tipo_m: 'Ingreso', descripcion_m: 'e' }, admin)
  })
  test('filtro de fechas inclusivo en ambos extremos', async () => {
    const r = await api('GET', '/api/admin/movimientos?fecha_desde=2026-03-01&fecha_hasta=2026-03-31', { token: admin })
    assert.deepEqual(r.body.map(m => m.descripcion_m).sort(), ['a', 'b', 'd'])
  })
  test('Recepcion solo ve los suyos en el listado', async () => {
    const r = await api('GET', '/api/admin/movimientos', { token: recep })
    assert.deepEqual(r.body.map(m => m.descripcion_m), ['b'])
  })
  test('RIESGO: Recepcion ve totales globales en /resumen y /balance-mensual (no se filtra por usuario como el listado)', async () => {
    const r = await api('GET', '/api/admin/movimientos/resumen', { token: recep })
    assert.equal(r.body.ingresos, 0, `Recepcion ve ingresos globales = ${r.body.ingresos}`)
  })
  test('resumen: balance = ingresos - egresos, respeta rango', async () => {
    const r = await api('GET', '/api/admin/movimientos/resumen?fecha_desde=2026-03-01&fecha_hasta=2026-03-31', { token: admin })
    assert.equal(r.body.ingresos, 1000)
    assert.equal(r.body.egresos, 300)
    assert.equal(r.body.balance, 700)
  })
  // El endpoint ahora es por año (?anio=, por defecto el actual) y devuelve los 12 meses:
  // ya no mezcla marzo 2025 con marzo 2026, y cada entrada trae su anio.
  test('BUG: balance-mensual mezcla anios y no devuelve el anio (mismo "mes" para marzo 2025 y 2026)', async () => {
    const r25 = await api('GET', '/api/admin/movimientos/balance-mensual?anio=2025', { token: admin })
    const r26 = await api('GET', '/api/admin/movimientos/balance-mensual?anio=2026', { token: admin })
    assert.equal(r25.body.length, 12); assert.equal(r26.body.length, 12)
    const mar25 = r25.body.find(b => b.mes === 'Mar'), mar26 = r26.body.find(b => b.mes === 'Mar')
    assert.equal(mar25.anio, 2025); assert.equal(mar26.anio, 2026)
    assert.equal(mar25.ingresos, 2000)
    assert.equal(mar26.ingresos, 1000)
    assert.equal(mar26.egresos, 300)
  })
  test('anulados no aparecen en listado ni resumen', async () => {
    const [x] = await q(`SELECT id_movimiento FROM movimientos WHERE descripcion_m='d'`)
    assert.equal((await api('DELETE', `/api/admin/movimientos/${x.id_movimiento}`, { token: admin })).status, 200)
    assert.equal((await api('DELETE', `/api/admin/movimientos/${x.id_movimiento}`, { token: admin })).status, 404)
    const r = await api('GET', '/api/admin/movimientos/resumen?fecha_desde=2026-03-01&fecha_hasta=2026-03-31', { token: admin })
    assert.equal(r.body.ingresos, 0)
  })
})

describe('movimientos: edicion', () => {
  test('PUT actualiza, 400 vacio, 404 anulado/inexistente, validaciones', async () => {
    const c = await mov({ monto_m: 50 })
    const id = c.body.id_movimiento
    assert.equal((await api('PUT', `/api/admin/movimientos/${id}`, { token: admin, body: { monto_m: 75.5 } })).body.monto_m, '75.50')
    assert.equal((await api('PUT', `/api/admin/movimientos/${id}`, { token: admin, body: {} })).status, 400)
    assert.equal((await api('PUT', `/api/admin/movimientos/${id}`, { token: admin, body: { monto_m: 0 } })).status, 400)
    assert.equal((await api('PUT', '/api/admin/movimientos/999999', { token: admin, body: { monto_m: 5 } })).status, 404)
    await api('DELETE', `/api/admin/movimientos/${id}`, { token: admin })
    assert.equal((await api('PUT', `/api/admin/movimientos/${id}`, { token: admin, body: { monto_m: 5 } })).status, 404)
  })
  test('BUG: id no numerico deberia ser 400/404, no 500', async () => {
    const r = await api('PUT', '/api/admin/movimientos/abc', { token: admin, body: { monto_m: 5 } })
    assert.ok(r.status < 500, `devolvio ${r.status}`)
  })
  test('RIESGO: Recepcion puede editar/anular movimientos de otros usuarios (el listado filtra por usuario pero PUT/DELETE no)', async () => {
    const c = await mov({ monto_m: 10 }, admin)
    const r = await api('PUT', `/api/admin/movimientos/${c.body.id_movimiento}`, { token: recep, body: { monto_m: 1 } })
    assert.notEqual(r.status, 200, 'Recepcion edito un movimiento creado por Administrador')
  })
  test('RIESGO: se puede editar monto/tipo de un movimiento Automatico (cuota o sueldo) y desincronizar contra su origen', async () => {
    const [m] = await q(`INSERT INTO movimientos (id_categoria,tipo_m,origen_m,monto_m,fecha_m) VALUES ($1,'Egreso','Automatico',500,'2026-03-01') RETURNING id_movimiento`, [catEgr])
    const r = await api('PUT', `/api/admin/movimientos/${m.id_movimiento}`, { token: admin, body: { monto_m: 1 } })
    assert.notEqual(r.status, 200)
  })
})
