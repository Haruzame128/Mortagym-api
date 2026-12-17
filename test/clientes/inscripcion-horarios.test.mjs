// Una inscripción por actividad con varios horarios (inscripcion_horarios):
// N días por semana = 1 suscripción y 1 cobro, no N.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setup, api } from './helpers.mjs'

let S
let lun, mie, vie, lleno
before(async () => {
  S = await setup()
  // Musculación (S.a1, variable, precio_3 = 2500): horarios extra
  const mk = async (dia, cupoMax = 10, cupoAct = 0) => (await S.c.query(
    `INSERT INTO horarios (id_actividad, dia_h, hora_h, cupo_maximo, cupo_actual) VALUES ($1,$2,'09:00',$3,$4) RETURNING id_horario`,
    [S.a1, dia, cupoMax, cupoAct])).rows[0].id_horario
  vie = await mk('Viernes'); lun = await mk('Lunes'); mie = await mk('Miercoles')
  lleno = await mk('Sabado', 1, 1)
})
after(async () => { await S.close() })

const A = '/api/admin/clientes'
const nuevo = (dni, inscripciones) => ({ dni, nombre_apellido: `Cliente ${dni}`, inscripciones })
const q = async (sql, p) => (await S.c.query(sql, p)).rows
const cupo = async (id) => Number((await q(`SELECT cupo_actual FROM horarios WHERE id_horario = $1`, [id]))[0].cupo_actual)

test('3 días de Musculación = 1 inscripción, 1 cuota de 12 entradas y 1 solo cobro', async () => {
  const antes = { lun: await cupo(lun), mie: await cupo(mie), vie: await cupo(vie) }
  const r = await api('POST', A, { token: S.admin, body: nuevo(7001, [
    { id_actividad: S.a1, id_horarios: [vie, lun, mie], cantidad_dias: 3, pago: true, tipo_pago: 'efectivo' }]) })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  const id = r.body.id_cliente

  const ins = await q(`SELECT id_inscripto, id_horario FROM inscripcion WHERE id_cliente = $1`, [id])
  assert.equal(ins.length, 1, 'una sola inscripción')
  const ih = await q(`SELECT id_horario FROM inscripcion_horarios WHERE id_inscripto = $1 ORDER BY id_horario`, [ins[0].id_inscripto])
  assert.deepEqual(ih.map(x => Number(x.id_horario)).sort((a, b) => a - b), [lun, mie, vie].map(Number).sort((a, b) => a - b))

  const sus = await q(`SELECT cantidad_dias, entradas_totales, entradas_restantes, pago_s FROM suscripciones WHERE id_inscripto = $1`, [ins[0].id_inscripto])
  assert.equal(sus.length, 1, 'una sola suscripción')
  assert.equal(Number(sus[0].cantidad_dias), 3)
  assert.equal(Number(sus[0].entradas_totales), 12)
  assert.equal(sus[0].pago_s, true)

  const movs = await q(`SELECT monto_m FROM movimientos WHERE id_inscripto = $1`, [ins[0].id_inscripto])
  assert.equal(movs.length, 1, 'un solo cobro')
  assert.equal(Number(movs[0].monto_m), 2500, 'precio de 3 días, una vez')

  assert.equal(await cupo(lun), antes.lun + 1)
  assert.equal(await cupo(mie), antes.mie + 1)
  assert.equal(await cupo(vie), antes.vie + 1)
  const res = await q(`SELECT count(*)::int n FROM reserva_musculacion WHERE id_cliente = $1`, [id])
  assert.equal(res[0].n, 3, 'reserva de musculación en cada horario')
})

test('el detalle del cliente devuelve los horarios ordenados por día', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(7002, [
    { id_actividad: S.a1, id_horarios: [vie, lun], cantidad_dias: 2 }]) })
  assert.equal(r.status, 201)
  const d = await api('GET', `${A}/${r.body.id_cliente}`, { token: S.admin })
  assert.equal(d.status, 200)
  assert.equal(d.body.inscripciones.length, 1)
  const i = d.body.inscripciones[0]
  assert.deepEqual(i.horarios.map(h => h.dia_h), ['Lunes', 'Viernes'])
  assert.equal(i.horarios_texto, 'Lunes 09:00 / Viernes 09:00')
  assert.equal(Number(i.entradas_totales), 8)
})

test('renovar una inscripción de varios días cobra una sola vez', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(7003, [
    { id_actividad: S.a1, id_horarios: [lun, mie, vie], cantidad_dias: 3 }]) })
  const [{ id_inscripto }] = await q(`SELECT id_inscripto FROM inscripcion WHERE id_cliente = $1`, [r.body.id_cliente])
  const rn = await api('POST', `${A}/${r.body.id_cliente}/inscripciones/${id_inscripto}/renovar`,
    { token: S.admin, body: { cantidad_dias: 3, pago: true, tipo_pago: 'transferencia' } })
  assert.equal(rn.status, 201)
  assert.equal(Number(rn.body.monto), 2500)
  const movs = await q(`SELECT count(*)::int n FROM movimientos WHERE id_inscripto = $1`, [id_inscripto])
  assert.equal(movs[0].n, 1)
})

test('si un horario no tiene cupo: 409 y no queda nada (ni cliente, ni cupos tocados)', async () => {
  const antes = await cupo(lun)
  const r = await api('POST', A, { token: S.admin, body: nuevo(7004, [
    { id_actividad: S.a1, id_horarios: [lun, lleno], cantidad_dias: 2, pago: true }]) })
  assert.equal(r.status, 409, JSON.stringify(r.body))
  assert.match(r.body.error, /Sin cupo en Sabado/)
  assert.equal((await q(`SELECT count(*)::int n FROM usuarios WHERE dni_u = 7004`))[0].n, 0)
  assert.equal(await cupo(lun), antes)
})

test('horario de otra actividad: 400', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(7005, [
    { id_actividad: S.a1, id_horarios: [lun, S.h1], cantidad_dias: 2 }]) })
  assert.equal(r.status, 400)
})

test('horarios repetidos se cuentan una sola vez', async () => {
  const antes = await cupo(mie)
  const r = await api('POST', A, { token: S.admin, body: nuevo(7006, [
    { id_actividad: S.a1, id_horarios: [mie, mie], cantidad_dias: 1 }]) })
  assert.equal(r.status, 201)
  assert.equal(await cupo(mie), antes + 1)
})

test('compatibilidad: id_horario suelto sigue funcionando y queda en inscripcion_horarios', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(7007, [
    { id_actividad: S.a1, id_horario: vie, cantidad_dias: 1 }]) })
  assert.equal(r.status, 201)
  const rows = await q(`SELECT ih.id_horario FROM inscripcion i JOIN inscripcion_horarios ih USING (id_inscripto) WHERE i.id_cliente = $1`, [r.body.id_cliente])
  assert.deepEqual(rows.map(x => Number(x.id_horario)), [Number(vie)])
})

test('INSERT directo en inscripcion (cargas por SQL) crea su fila en inscripcion_horarios (trigger)', async () => {
  const r = await api('POST', A, { token: S.admin, body: nuevo(7008, []) })
  const [i] = await q(`INSERT INTO inscripcion (id_cliente, id_actividad, id_horario, fecha_inscripcion) VALUES ($1,$2,$3,CURRENT_DATE) RETURNING id_inscripto`,
    [r.body.id_cliente, S.a1, lun])
  const rows = await q(`SELECT id_horario FROM inscripcion_horarios WHERE id_inscripto = $1`, [i.id_inscripto])
  assert.deepEqual(rows.map(x => Number(x.id_horario)), [Number(lun)])
})

test('agregar inscripciones a un cliente inexistente: 404', async () => {
  const r = await api('POST', `${A}/999999/inscripciones`, { token: S.admin, body: { inscripciones: [{ id_actividad: S.a1 }] } })
  assert.equal(r.status, 404)
})
