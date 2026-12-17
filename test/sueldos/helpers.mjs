// Harness: conecta a la BD local (puerto 54333), siembra datos ficticios y lanza la API como proceso hijo.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { createSigner } from 'fast-jwt'

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(dir, '..', '..')
export const PG_PORT = Number(process.env.TEST_PG_PORT || 54333)
export const API_PORT = 3103
export const BASE = `http://127.0.0.1:${API_PORT}`
export const AGENT_KEY = 'test-key'

export const db = new pg.Client({ host: '127.0.0.1', port: PG_PORT, user: 'postgres', password: 'postgres', database: 'mortagym_test' })
const sign = createSigner({ key: 'test-secret' })
export const tokenFor = (id, rol) => sign({ id, dni: 1, nombre: rol, rol })

export const q = async (sql, p) => (await db.query(sql, p)).rows

let child
export async function startApi(extraEnv = {}) {
  await db.connect()
  await prepararEsquema()
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env: {
      ...process.env,
      DB_HOST: '127.0.0.1', DB_PORT: String(PG_PORT), DB_NAME: 'mortagym_test', DB_USER: 'postgres', DB_PASS: 'postgres',
      JWT_SECRET: 'test-secret', AGENT_API_KEY: AGENT_KEY, CORS_ORIGIN: 'http://localhost:5173',
      PORT: String(API_PORT), HOST: '127.0.0.1', ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {})
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) return } catch {}
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error('API no levantó')
}
export async function stopApi() {
  if (child) child.kill()
  await db.end()
}

export const api = async (method, url, { token, body, headers = {} } = {}) => {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json; try { json = JSON.parse(text) } catch { json = text }
  return { status: res.status, body: json }
}

// En el esquema de test, movimientos/categorias_movimiento no traen default de id (artefacto del dump): se agrega acá.
export async function prepararEsquema() {
  for (const [t, c] of [['movimientos', 'id_movimiento'], ['categorias_movimiento', 'id_categoria']]) {
    await db.query(`CREATE SEQUENCE IF NOT EXISTS ${t}_${c}_seq`)
    await db.query(`ALTER TABLE ${t} ALTER COLUMN ${c} SET DEFAULT nextval('${t}_${c}_seq')`)
  }
}

export async function reset() {
  await db.query('TRUNCATE cronograma, rutinas, progreso, ejercicios, categorias_ejercicio, usuarios, roles, disciplinas, precios, categorias_movimiento, movimientos, sueldos_pagados, asistencia_cliente, asistencia_profesor, asistencia, horario_profesores, contratos_profesor, contrato_condiciones, profesores, clientes, inscripcion, suscripciones, horarios, actividades CASCADE')
  for (const r of ['Administrador', 'Recepcion', 'Profesor', 'Cliente']) await db.query('INSERT INTO roles (nombre_rol) VALUES ($1)', [r])
}
let _id = 1000
export const nid = () => ++_id
export async function mkUser(rol, dni) {
  return (await q("INSERT INTO usuarios (dni_u,password_u,rol_u,activo_u,nombre_u) VALUES ($1,'x',$2,true,$2) RETURNING id_usuario", [dni, rol]))[0].id_usuario
}
