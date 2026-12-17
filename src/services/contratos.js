const MODALIDADES = ['porcentaje', 'por_hora', 'monto_fijo']

class ContratoError extends Error {
  constructor(message, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

export { ContratoError }

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/
// Fecha real del calendario (la regex sola acepta 2026-02-30)
export const fechaReal = (s) => {
  if (typeof s !== 'string' || !FECHA_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !isNaN(d) && d.toISOString().slice(0, 10) === s
}

const vacio = (v) => v === undefined || v === null || v === ''

export const validarCondiciones = (condiciones) => {
  if (!Array.isArray(condiciones) || condiciones.length === 0) {
    throw new ContratoError('El contrato debe tener al menos una condición (disciplina + modalidad + valor)')
  }
  for (const c of condiciones) {
    if (!c || !c.id_disciplina || !c.modalidad || c.valor == null) {
      throw new ContratoError('Cada condición requiere id_disciplina, modalidad y valor')
    }
    const idDisc = Number(c.id_disciplina)
    if (!Number.isInteger(idDisc) || idDisc <= 0) {
      throw new ContratoError(`Disciplina inválida: ${c.id_disciplina}`)
    }
    if (!MODALIDADES.includes(c.modalidad)) {
      throw new ContratoError(`Modalidad inválida: ${c.modalidad}`)
    }
    if (!Number.isFinite(Number(c.valor)) || Number(c.valor) <= 0) {
      throw new ContratoError('El valor de cada condición debe ser un número mayor a 0')
    }
    if (c.modalidad === 'porcentaje' && Number(c.valor) > 100) {
      throw new ContratoError('El porcentaje no puede ser mayor a 100')
    }
  }
  const disciplinas = condiciones.map(c => Number(c.id_disciplina))
  if (new Set(disciplinas).size !== disciplinas.length) {
    throw new ContratoError('No puede haber más de una condición para la misma disciplina')
  }
}

// Las disciplinas de las condiciones tienen que existir (si no, la FK
// revienta con un 500 genérico en medio de la transacción).
export const verificarDisciplinas = async (client, condiciones) => {
  const ids = [...new Set(condiciones.map(c => Number(c.id_disciplina)))]
  const { rows } = await client.query(
    `SELECT id_disciplina FROM disciplinas WHERE id_disciplina = ANY($1::bigint[])`, [ids])
  const existentes = new Set(rows.map(r => Number(r.id_disciplina)))
  const faltan = ids.filter(id => !existentes.has(id))
  if (faltan.length > 0) {
    throw new ContratoError(`La disciplina ${faltan.join(', ')} no existe`)
  }
}

// Valida fechas/duración antes de tocar la base (fecha inexistente o
// duración inválida -> 400, no 500).
export const validarDatosContrato = (datos = {}) => {
  const { fecha_alta, duracion_meses, fecha_vencimiento, condiciones } = datos
  if (!vacio(fecha_alta) && !fechaReal(fecha_alta)) {
    throw new ContratoError('fecha_alta inválida (formato YYYY-MM-DD y fecha existente)')
  }
  if (!vacio(fecha_vencimiento) && !fechaReal(fecha_vencimiento)) {
    throw new ContratoError('fecha_vencimiento inválida (formato YYYY-MM-DD y fecha existente)')
  }
  if (!vacio(duracion_meses)) {
    const n = Number(duracion_meses)
    if (!Number.isInteger(n) || n <= 0 || n > 600) {
      throw new ContratoError('duracion_meses debe ser un número entero de meses mayor a 0')
    }
  }
  validarCondiciones(condiciones)
}

// Fecha de alta efectiva (la enviada o la de hoy según la base) como texto YYYY-MM-DD.
export const fechaAltaEfectiva = async (client, fecha_alta) => {
  if (!vacio(fecha_alta)) return fecha_alta
  const { rows: [{ hoy }] } = await client.query(`SELECT CURRENT_DATE::text AS hoy`)
  return hoy
}

// Inserta el contrato + condiciones dentro de una transacción ya abierta (BEGIN hecho por el caller).
// Si viene duracion_meses sin fecha_vencimiento, el vencimiento se calcula
// acá (alta + N meses, misma aritmética de fechas de PostgreSQL) en vez de
// depender de un trigger de la base: sin vencimiento el job nunca lo vence.
export const crearContrato = async (client, id_profesor, datos = {}, id_usuario) => {
  validarDatosContrato(datos)
  const { duracion_meses, observaciones, condiciones } = datos
  await verificarDisciplinas(client, condiciones)

  const alta = await fechaAltaEfectiva(client, datos.fecha_alta)
  const duracion = vacio(duracion_meses) ? null : Number(duracion_meses)
  let vencimiento = vacio(datos.fecha_vencimiento) ? null : datos.fecha_vencimiento
  if (!vencimiento && duracion) {
    const { rows: [r] } = await client.query(
      `SELECT ($1::date + make_interval(months => $2::int))::date::text AS venc`, [alta, duracion])
    vencimiento = r.venc
  }
  if (vencimiento && vencimiento < alta) {
    throw new ContratoError('La fecha de vencimiento no puede ser anterior a la fecha de alta')
  }

  const { rows: [contrato] } = await client.query(
    `INSERT INTO contratos_profesor
       (id_profesor, fecha_alta, duracion_meses, fecha_vencimiento, observaciones, id_usuario_alta)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [id_profesor, alta, duracion, vencimiento, observaciones || null, id_usuario || null]
  )

  for (const c of condiciones) {
    await client.query(
      `INSERT INTO contrato_condiciones (id_contrato, id_disciplina, modalidad, valor)
       VALUES ($1, $2, $3, $4)`,
      [contrato.id_contrato, c.id_disciplina, c.modalidad, c.valor]
    )
  }

  return contrato
}

export const obtenerCondiciones = async (client, id_contrato) => {
  const { rows } = await client.query(
    `SELECT cc.id_condicion, cc.id_disciplina, d.nombre_d AS disciplina, cc.modalidad, cc.valor
     FROM contrato_condiciones cc
     JOIN disciplinas d ON d.id_disciplina = cc.id_disciplina
     WHERE cc.id_contrato = $1
     ORDER BY d.nombre_d`,
    [id_contrato]
  )
  return rows
}
