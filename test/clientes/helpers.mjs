// Helpers de test del área clientes/contratos/matrículas/precios/cupos.
// Requiere la BD embebida levantada: TEST_PG_PORT=54332 node test/db-up.mjs
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import bcrypt from 'bcrypt'

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(dir, '..', '..')
export const PG_PORT = 54332
export const API_PORT = 3102
export const BASE = `http://127.0.0.1:${API_PORT}`

const DB = { host: '127.0.0.1', port: PG_PORT, user: 'postgres', password: 'postgres', database: 'mortagym_test' }

export const db = () => new pg.Client(DB)

// DDL extra que el schema de test no trae (en prod viven en la BD; ver scripts/).
const EXTRA_DDL = `
CREATE SEQUENCE IF NOT EXISTS t_mov_seq; CREATE SEQUENCE IF NOT EXISTS t_catmov_seq;
ALTER TABLE movimientos ALTER COLUMN id_movimiento SET DEFAULT nextval('t_mov_seq');
ALTER TABLE categorias_movimiento ALTER COLUMN id_categoria SET DEFAULT nextval('t_catmov_seq');
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename='v_matriculas_estado') THEN DROP TABLE v_matriculas_estado; END IF; END $$;
DROP VIEW IF EXISTS v_matriculas_estado;
CREATE VIEW v_matriculas_estado AS
SELECT DISTINCT c.id_cliente, c.nomap_c, u.dni_u, c.telefono_c, d.id_disciplina, d.nombre_d AS disciplina,
  EXTRACT(year FROM CURRENT_DATE)::integer AS anio_actual, cd.cantidad_dias, m.fecha_pago, m.monto, m.medio_pago,
  m.id_matricula IS NOT NULL AS paga,
  CASE cd.cantidad_dias WHEN 1 THEN mp.monto_1 WHEN 2 THEN mp.monto_2 WHEN 3 THEN mp.monto_3
    WHEN 4 THEN mp.monto_4 WHEN 5 THEN mp.monto_5 WHEN 6 THEN mp.monto_6 ELSE NULL::numeric END AS monto_vigente,
  CASE WHEN m.fecha_pago IS NOT NULL THEN (m.fecha_pago + INTERVAL '1 year')::date ELSE NULL END AS fecha_vencimiento
FROM clientes c
JOIN usuarios u ON u.id_usuario = c.id_usuario
JOIN inscripcion i ON i.id_cliente = c.id_cliente
JOIN actividades a ON a.id_actividad = i.id_actividad
JOIN disciplinas d ON d.id_disciplina = a.id_disciplina
LEFT JOIN LATERAL (
  SELECT max(s.cantidad_dias) AS cantidad_dias FROM inscripcion i2
  JOIN actividades a2 ON a2.id_actividad = i2.id_actividad
  JOIN LATERAL (SELECT s2.cantidad_dias FROM suscripciones s2 WHERE s2.id_inscripto = i2.id_inscripto
                ORDER BY s2.fecha_s DESC, s2.id_suscripcion DESC LIMIT 1) s ON true
  WHERE i2.id_cliente = c.id_cliente AND a2.id_disciplina = d.id_disciplina) cd ON true
LEFT JOIN matricula_precio mp ON mp.id_disciplina = d.id_disciplina AND mp.anio = EXTRACT(year FROM CURRENT_DATE)::integer
LEFT JOIN matriculas m ON m.id_cliente = c.id_cliente AND m.id_disciplina = d.id_disciplina AND m.anio = EXTRACT(year FROM CURRENT_DATE)::integer
WHERE c.activo_c = true AND d.requiere_matricula = true;

DROP FUNCTION IF EXISTS registrar_matricula(bigint, bigint, bigint, character varying, integer, numeric, text, integer);
CREATE OR REPLACE FUNCTION registrar_matricula(
  p_id_cliente bigint, p_id_disciplina bigint, p_id_usuario bigint DEFAULT NULL,
  p_medio_pago character varying DEFAULT 'Efectivo', p_anio integer DEFAULT NULL, p_monto numeric DEFAULT NULL,
  p_observaciones text DEFAULT NULL, p_cantidad_dias integer DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $function$
DECLARE v_anio integer; v_monto numeric(12,2); v_categoria bigint; v_movimiento bigint; v_matricula bigint;
  v_id_usuario_cliente bigint; v_nombre varchar; v_disciplina varchar;
BEGIN
  v_anio := COALESCE(p_anio, EXTRACT(YEAR FROM CURRENT_DATE)::int);
  IF p_monto IS NOT NULL THEN v_monto := p_monto;
  ELSE
    IF p_cantidad_dias IS NULL THEN RAISE EXCEPTION 'No se pudo determinar la cantidad de dias por semana del cliente % en la disciplina %', p_id_cliente, p_id_disciplina; END IF;
    SELECT CASE p_cantidad_dias WHEN 1 THEN monto_1 WHEN 2 THEN monto_2 WHEN 3 THEN monto_3 WHEN 4 THEN monto_4 WHEN 5 THEN monto_5 WHEN 6 THEN monto_6 END
      INTO v_monto FROM matricula_precio WHERE id_disciplina = p_id_disciplina AND anio = v_anio;
  END IF;
  IF v_monto IS NULL OR v_monto <= 0 THEN
    RAISE EXCEPTION 'No hay precio de matricula configurado para % dia(s)/semana en la disciplina % (%)', p_cantidad_dias, p_id_disciplina, v_anio; END IF;
  IF EXISTS (SELECT 1 FROM matriculas WHERE id_cliente = p_id_cliente AND id_disciplina = p_id_disciplina AND anio = v_anio) THEN
    RAISE EXCEPTION 'El cliente % ya pago la matricula de esa disciplina en %', p_id_cliente, v_anio USING ERRCODE = 'unique_violation'; END IF;
  SELECT c.id_usuario, c.nomap_c INTO v_id_usuario_cliente, v_nombre FROM clientes c WHERE c.id_cliente = p_id_cliente;
  IF v_id_usuario_cliente IS NULL THEN RAISE EXCEPTION 'No existe el cliente %', p_id_cliente; END IF;
  SELECT nombre_d INTO v_disciplina FROM disciplinas WHERE id_disciplina = p_id_disciplina;
  SELECT id_categoria INTO v_categoria FROM categorias_movimiento WHERE nombre_cm ILIKE 'matr%' AND tipo_cm = 'Ingreso' LIMIT 1;
  INSERT INTO movimientos (id_categoria, id_usuario, tipo_m, origen_m, monto_m, descripcion_m, medio_pago_m, fecha_m, anulado_m)
  VALUES (v_categoria, v_id_usuario_cliente, 'Ingreso', 'Automatico', v_monto,
    'Matricula ' || v_anio || ' ' || COALESCE(v_disciplina,'') || ' - ' || v_nombre, p_medio_pago, CURRENT_DATE, false)
  RETURNING id_movimiento INTO v_movimiento;
  INSERT INTO matriculas (id_cliente, id_disciplina, anio, fecha_pago, monto, medio_pago, id_movimiento, id_usuario_cobro, observaciones)
  VALUES (p_id_cliente, p_id_disciplina, v_anio, CURRENT_DATE, v_monto, p_medio_pago, v_movimiento, p_id_usuario, p_observaciones)
  RETURNING id_matricula INTO v_matricula;
  RETURN v_matricula;
END; $function$;

CREATE OR REPLACE FUNCTION dar_baja_clientes_inactivos() RETURNS integer LANGUAGE plpgsql AS $function$
DECLARE dados_de_baja integer;
BEGIN
  WITH fecha_alta AS (SELECT id_cliente, MIN(fecha_inscripcion) AS fecha FROM inscripcion GROUP BY id_cliente),
  ultimo_pago AS (SELECT i.id_cliente, MAX(s.fecha_s) AS fecha FROM suscripciones s JOIN inscripcion i ON i.id_inscripto = s.id_inscripto WHERE s.pago_s = true GROUP BY i.id_cliente),
  candidatos AS (SELECT c.id_cliente, c.id_usuario FROM clientes c JOIN fecha_alta fa ON fa.id_cliente = c.id_cliente
    LEFT JOIN ultimo_pago up ON up.id_cliente = c.id_cliente
    WHERE c.activo_c = true AND COALESCE(up.fecha, fa.fecha) < CURRENT_DATE - INTERVAL '2 months'),
  upd_clientes AS (UPDATE clientes c SET activo_c = false, fecha_baja = CURRENT_DATE, tipo_baja = 'automatica',
      motivo_baja = 'Sin pago de cuota por 2 meses consecutivos' FROM candidatos ca WHERE c.id_cliente = ca.id_cliente
      RETURNING c.id_cliente, c.id_usuario)
  UPDATE usuarios u SET activo_u = false FROM upd_clientes uc WHERE u.id_usuario = uc.id_usuario;
  GET DIAGNOSTICS dados_de_baja = ROW_COUNT;
  RETURN dados_de_baja;
END; $function$;
`

const TABLAS = `lista_espera, matriculas, matricula_precio, movimientos, asistencia_cliente, reserva_musculacion, huellas_cliente,
  ficha_medica, suscripciones, inscripcion, horarios, contrato_condiciones, contratos_profesor, actividades, disciplinas, precios,
  clientes, profesores, rol_permisos, permisos, categorias_movimiento, usuarios, roles, v_lista_espera, v_cupos_disponibles, v_profesores_contrato`

export const PERMISOS_ADMIN = ['clientes.ver', 'clientes.crear', 'finanzas.registrar', 'precios.ver', 'precios.gestionar',
  'disciplinas.ver', 'disciplinas.gestionar']

export async function seedBase(c) {
  await c.query(EXTRA_DDL)
  await c.query(`TRUNCATE ${TABLAS} RESTART IDENTITY CASCADE`)
  const hash = await bcrypt.hash('admin1234', 4)
  await c.query(`INSERT INTO roles (nombre_rol) VALUES ('Administrador'),('Recepcion'),('Cliente'),('Profesor'),('Sinpermisos')`)
  for (const k of PERMISOS_ADMIN) await c.query(`INSERT INTO permisos (clave, modulo) VALUES ($1, 'x')`, [k])
  await c.query(`INSERT INTO rol_permisos SELECT r.id_rol, p.id_permiso FROM roles r, permisos p WHERE r.nombre_rol IN ('Administrador')`)
  await c.query(`INSERT INTO rol_permisos SELECT r.id_rol, p.id_permiso FROM roles r, permisos p
    WHERE r.nombre_rol = 'Recepcion' AND p.clave IN ('clientes.ver','clientes.crear','finanzas.registrar','precios.ver')`)
  await c.query(`INSERT INTO usuarios (dni_u, password_u, rol_u, activo_u) VALUES
    (1, $1, 'Administrador', true), (2, $1, 'Recepcion', true), (3, $1, 'Sinpermisos', true), (4, $1, 'Cliente', true)`, [hash])
  await c.query(`INSERT INTO categorias_movimiento (nombre_cm, tipo_cm) VALUES ('Cuota','Ingreso'), ('Matrícula','Ingreso')`)
}

// Datos de catálogo: 2 disciplinas (musculacion con matrícula / horario_fijo), actividades, horarios.
export async function seedCatalogo(c) {
  const { rows: [p1] } = await c.query(`INSERT INTO precios (precio_1,precio_2,precio_3,precio_4,precio_5,precio_6,precio_dia,
    precio_1_profesor,precio_2_profesor) VALUES (1000,1800,2500,3100,3600,4000,300,1500,0) RETURNING id_precio`)
  const { rows: [p2] } = await c.query(`INSERT INTO precios (precio_1,precio_2,precio_3,precio_4,precio_5,precio_6,precio_dia)
    VALUES (500,900,1200,1500,1800,2000,150) RETURNING id_precio`)
  const { rows: [d1] } = await c.query(`INSERT INTO disciplinas (nombre_d, descripcion_d, id_precio, tipo_d, requiere_matricula, usa_lista_espera)
    VALUES ('Musculacion','x',$1,'musculacion',true,false) RETURNING id_disciplina`, [p1.id_precio])
  const { rows: [d2] } = await c.query(`INSERT INTO disciplinas (nombre_d, descripcion_d, id_precio, tipo_d, usa_lista_espera)
    VALUES ('Natacion','x',$1,'horario_fijo',true) RETURNING id_disciplina`, [p2.id_precio])
  const { rows: [a1] } = await c.query(`INSERT INTO actividades (id_disciplina, nombre_a, max_inasistencia, tipo_a)
    VALUES ($1,'Sala',3,'variable') RETURNING id_actividad`, [d1.id_disciplina])
  const { rows: [a2] } = await c.query(`INSERT INTO actividades (id_disciplina, nombre_a, max_inasistencia)
    VALUES ($1,'Nat Adultos',3) RETURNING id_actividad`, [d2.id_disciplina])
  const { rows: [h1] } = await c.query(`INSERT INTO horarios (id_actividad, dia_h, hora_h, cupo_maximo, cupo_actual)
    VALUES ($1,'Lunes','10:00',2,0) RETURNING id_horario`, [a2.id_actividad])
  const { rows: [h2] } = await c.query(`INSERT INTO horarios (id_actividad, dia_h, hora_h, cupo_maximo, cupo_actual)
    VALUES ($1,'Martes','10:00',10,0) RETURNING id_horario`, [a1.id_actividad])
  return { p1: p1.id_precio, p2: p2.id_precio, d1: d1.id_disciplina, d2: d2.id_disciplina,
    a1: a1.id_actividad, a2: a2.id_actividad, h1: h1.id_horario, h2: h2.id_horario }
}

export async function startServer(extraEnv = {}) {
  const env = {
    ...process.env, DB_HOST: '127.0.0.1', DB_PORT: String(PG_PORT), DB_NAME: 'mortagym_test', DB_USER: 'postgres',
    DB_PASS: 'postgres', JWT_SECRET: 'test-secret', AGENT_API_KEY: 'test-key', CORS_ORIGIN: 'http://localhost:5173',
    PORT: String(API_PORT), HOST: '127.0.0.1', ...extraEnv,
  }
  const child = spawn(process.execPath, ['src/server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', d => { out += d })
  child.stderr.on('data', d => { out += d })
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${BASE}/health`); if (r.ok) break } catch {}
    await new Promise(r => setTimeout(r, 200))
    if (child.exitCode !== null) throw new Error('server murió: ' + out)
  }
  return { child, logs: () => out, stop: () => new Promise(res => { child.once('exit', res); child.kill() }) }
}

export async function api(method, url, { token, body, headers = {} } = {}) {
  const h = { ...headers }
  if (token) h.authorization = `Bearer ${token}`
  let payload
  if (body !== undefined) { h['content-type'] = 'application/json'; payload = typeof body === 'string' ? body : JSON.stringify(body) }
  const r = await fetch(BASE + url, { method, headers: h, body: payload })
  const text = await r.text()
  let json; try { json = JSON.parse(text) } catch { json = text }
  return { status: r.status, body: json }
}

export async function login(dni) {
  const r = await api('POST', '/api/auth/login', { body: { dni, contrasena: 'admin1234' } })
  if (r.status !== 200) throw new Error('login falló ' + JSON.stringify(r.body))
  return r.body.token
}

// Arranca todo: siembra, levanta el server, devuelve tokens.
export async function setup({ catalogo = true, env = {} } = {}) {
  try { return await setup_(catalogo, env) } catch (e) { process.exitCode = 1; console.error(e); setTimeout(() => process.exit(1), 100); throw e }
}
async function setup_(catalogo, extraEnv = {}) {
  const c = db(); await c.connect()
  await seedBase(c)
  const cat = catalogo ? await seedCatalogo(c) : {}
  const server = await startServer(extraEnv)
  const admin = await login(1), recep = await login(2), nada = await login(3), cliente = await login(4)
  return { c, server, admin, recep, nada, cliente, ...cat,
    async close() { await server.stop(); await c.end() } }
}
