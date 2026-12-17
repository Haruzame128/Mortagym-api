// Helpers compartidos: server hijo, JWT, seed. Puerto PG 54334, API 3104.
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const UP = path.join(root, 'uploads')
export const PGPORT = 54334, PORT = 3104, SECRET = 'test-secret'
export const BASE = `http://127.0.0.1:${PORT}`
export const tok = {}
export let db, proc
const before_files = new Set()

export function walk(d) { let o = []; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? o.push(...walk(p)) : o.push(p) } return o }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
export function jwt(payload) {
  const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`
}
export async function api(method, url, { body, token, form, headers } = {}) {
  const h = { ...(headers || {}) }
  if (token) h.authorization = `Bearer ${token}`
  let b
  if (form) b = form
  else if (body !== undefined) { h['content-type'] = 'application/json'; b = JSON.stringify(body) }
  const r = await fetch(BASE + url, { method, headers: h, body: b })
  const t = await r.text(); let j; try { j = JSON.parse(t) } catch { j = t }
  return { status: r.status, body: j }
}
export const q = (t, p) => db.query(t, p)
export const fd = (fields, file) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields || {})) f.append(k, v)
  if (file) f.append(file.field, new Blob([file.data], { type: file.type }), file.name)
  return f
}

export async function setup() {
  for (const f of walk(UP)) before_files.add(f)
  db = new pg.Client({ host: '127.0.0.1', port: PGPORT, user: 'postgres', password: 'postgres', database: 'mortagym_test' })
  await db.connect()
  await q(`TRUNCATE rol_permisos, permisos, roles, usuarios, clientes, ejercicios, categorias_ejercicio, rutinas, horarios, reserva_musculacion, actividades, disciplinas, servicios, planes_nutricion, revisaciones_medicas, revision_precio, ficha_inscripcion_config, v_planes_nutricion_estado, v_revisiones_estado, profesores, inscripcion RESTART IDENTITY CASCADE`)
  for (const { sequencename: s } of (await q(`SELECT sequencename FROM pg_sequences WHERE schemaname='public'`)).rows) await q(`ALTER SEQUENCE "${s}" RESTART`)
  for (const r of ['Administrador', 'Recepcion', 'Cliente', 'Medico', 'Nutricionista', 'Profesor']) await q(`INSERT INTO roles(nombre_rol) VALUES ($1)`, [r])
  const perms = ['ejercicios.ver', 'ejercicios.gestionar', 'servicios.ver', 'servicios.gestionar', 'horarios.ver', 'horarios.gestionar', 'revisaciones.ver']
  for (const p of perms) await q(`INSERT INTO permisos(clave,modulo) VALUES ($1,'x')`, [p])
  const grant = async (rol, ps) => { for (const p of ps) await q(`INSERT INTO rol_permisos SELECT r.id_rol,p.id_permiso FROM roles r, permisos p WHERE r.nombre_rol=$1 AND p.clave=$2`, [rol, p]) }
  await grant('Administrador', perms)
  await grant('Recepcion', ['horarios.ver', 'revisaciones.ver', 'ejercicios.ver'])
  await grant('Profesor', ['ejercicios.ver'])
  const roles = { adm: 'Administrador', rec: 'Recepcion', cli: 'Cliente', cli2: 'Cliente', med: 'Medico', nut: 'Nutricionista', pro: 'Profesor' }
  let dni = 1000
  for (const [k, rol] of Object.entries(roles)) {
    const { rows: [u] } = await q(`INSERT INTO usuarios(dni_u,password_u,rol_u,activo_u,nombre_u) VALUES ($1,'x',$2,true,$3) RETURNING id_usuario`, [dni++, rol, k])
    tok[k] = jwt({ id: String(u.id_usuario), rol }) // como auth.js: int8 de pg llega como string
    tok[k + '_id'] = Number(u.id_usuario)
    if (rol === 'Cliente') await q(`INSERT INTO clientes(id_usuario,nomap_c,activo_c) VALUES ($1,$2,true)`, [u.id_usuario, 'Cliente ' + k])
  }
  await q(`INSERT INTO ficha_inscripcion_config(id,nombre_gimnasio,direccion,cuit,condiciones) VALUES (1,'G','D','20-1','C')`)
  await q(`INSERT INTO disciplinas(nombre_d,descripcion_d,id_precio,tipo_d) VALUES ('Musculacion','d',1,'musculacion')`)
  await q(`INSERT INTO actividades(id_disciplina,nombre_a,max_inasistencia) VALUES (1,'Sala',3)`)
  // stub minimo de registrar_revision (no existe en schema.sql): solo para probar el ruteo/409
  await q(`CREATE OR REPLACE FUNCTION registrar_revision(c bigint,m bigint,mp text,res text,obs text) RETURNS bigint LANGUAGE sql AS $$
    INSERT INTO revisaciones_medicas(id_cliente,periodo,resultado,observaciones,monto,medio_pago,id_usuario_medico)
    VALUES (c,to_char(now(),'YYYY-MM'),res,obs,100,mp,m) RETURNING id_revision $$`)

  const env = { ...process.env, DB_HOST: '127.0.0.1', DB_PORT: String(PGPORT), DB_NAME: 'mortagym_test', DB_USER: 'postgres', DB_PASS: 'postgres', JWT_SECRET: SECRET, AGENT_API_KEY: 'test-key', CORS_ORIGIN: 'http://localhost:5173', PORT: String(PORT), HOST: '127.0.0.1' }
  const LOG = fs.openSync(process.env.SRV_LOG || os.devNull, 'a')
  proc = spawn(process.execPath, ['src/server.js'], { cwd: root, env, stdio: ['ignore', LOG, LOG] })
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/health')).ok) return } catch {} await new Promise(r => setTimeout(r, 250)) }
  throw new Error('server no levanto')
}

export async function teardown() {
  proc?.kill()
  await db?.end()
  for (const f of walk(UP)) if (!before_files.has(f)) fs.rmSync(f, { force: true })
  fs.rmSync(path.join(UP, 'pwn_test.txt'), { force: true })
}
