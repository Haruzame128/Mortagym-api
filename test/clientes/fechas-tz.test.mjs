import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setup, api } from './helpers.mjs'

// El VPS corre en UTC (ver comentario en src/config/database.js). Se simula con TZ=UTC.
let S
before(async () => { S = await setup({ env: { TZ: 'UTC' } }) })
after(async () => { await S.close() })

test('columnas DATE (fecha_nac_c, fecha_s, ...) se serializan como medianoche UTC ISO: un navegador en Argentina las muestra un día antes', { todo: 'RIESGO: pg convierte DATE a Date y JSON lo emite "YYYY-MM-DDT00:00:00.000Z"; new Date(x).toLocaleDateString("es-AR") en UTC-3 muestra el día anterior (Matriculas.jsx:236, ProfesorDetalle.jsx:268/430, FichaProfesor.jsx:543)' }, async () => {
  const c = await api('POST', '/api/admin/clientes', { token: S.admin, body: { dni: 61001, nombre_apellido: 'TZ', fecha_nac: '2010-03-15' } })
  const g = await api('GET', `/api/admin/clientes/${c.body.id_cliente}`, { token: S.admin })
  assert.match(g.body.fecha_nac_c, /^2010-03-15$/, `se recibió ${g.body.fecha_nac_c}`)
})

test('con TZ=UTC en el server el día de las fechas se conserva en el ISO (T00:00:00Z) pero no en el navegador AR', async () => {
  const c = await api('POST', '/api/admin/clientes', { token: S.admin, body: { dni: 61002, nombre_apellido: 'TZ2', fecha_nac: '2010-03-15' } })
  const g = await api('GET', `/api/admin/clientes/${c.body.id_cliente}`, { token: S.admin })
  assert.equal(g.body.fecha_nac_c, '2010-03-15T00:00:00.000Z')
  const visto = new Date(g.body.fecha_nac_c).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
  assert.equal(visto, '2010-03-14') // documenta el corrimiento de un día
})
