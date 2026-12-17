import bcrypt from 'bcrypt'

// Alta de cliente compartida entre el alta de admin/recepción
// (POST /api/admin/clientes) y la inscripción pública por link
// (POST /api/publico/inscripcion). Crea usuario + cliente + ficha médica
// dentro de la transacción del `client` recibido (BEGIN/COMMIT los maneja
// quien llama). Las inscripciones a disciplinas quedan fuera: solo las usa
// el alta de admin.

// Schema de ficha_medica compartido entre altas y PUT /:id/ficha-medica
// (upsert) — evita que un body vacío/mal tipado explote al leer f.altura, etc.
export const fichaMedicaSchema = {
  type: 'object',
  properties: {
    altura: { type: ['number', 'null'] },
    peso: { type: ['number', 'null'] },
    grupoSanguineo: { type: ['string', 'null'] },
    patologiaColumna: { type: 'boolean' },
    patologiaColumnaDetalle: { type: ['string', 'null'] },
    otrasPatologias: { type: 'boolean' },
    otrasPatologiasDetalle: { type: ['string', 'null'] },
    enfermedadCardiaca: { type: 'boolean' },
    enfermedadCardiacaDetalle: { type: ['string', 'null'] },
    lesiones: { type: 'boolean' },
    lesionesDetalle: { type: ['string', 'null'] },
    practicaDeportes: { type: 'boolean' },
    practicaDeportesDetalle: { type: ['string', 'null'] },
    mareos: { type: 'boolean' },
    mareosDetalle: { type: ['string', 'null'] },
    dolorCabeza: { type: 'boolean' },
    dolorCabezaDetalle: { type: ['string', 'null'] },
    desmayos: { type: 'boolean' },
    desmayosDetalle: { type: ['string', 'null'] },
    hemorragiasNasales: { type: 'boolean' },
    hemorragiasNasalesDetalle: { type: ['string', 'null'] },
    doloresArticulaciones: { type: 'boolean' },
    doloresArticulacionesDetalle: { type: ['string', 'null'] },
    piePlano: { type: 'boolean' },
    piePlanoDetalle: { type: ['string', 'null'] },
    problemasRodillaTobillo: { type: 'boolean' },
    problemasRodillaTobilloDetalle: { type: ['string', 'null'] },
    cirugias: { type: 'boolean' },
    cirugiasDetalle: { type: ['string', 'null'] },
    convulsiones: { type: 'boolean' },
    convulsionesDetalle: { type: ['string', 'null'] },
    problemasRespiratorios: { type: 'boolean' },
    problemasRespiratoriosDetalle: { type: ['string', 'null'] },
    medicacion: { type: 'boolean' },
    medicacionDetalle: { type: ['string', 'null'] },
    alergico: { type: 'boolean' },
    alergicoDetalle: { type: ['string', 'null'] },
  }
}

export async function crearClienteBase(client, {
  dni, nombre_apellido, contrasena,
  direccion, telefono, tel_emergencia, fecha_nac, venc_ficha_medica,
  tutor_nombre, tutor_dni, tutor_parentesco, origen,
  ficha_medica,
}) {
  const hash = await bcrypt.hash(contrasena || String(dni), 10)

  // 1 — Usuario
  const { rows: [usuario] } = await client.query(
    `INSERT INTO usuarios (dni_u, password_u, rol_u, activo_u)
     VALUES ($1, $2, 'Cliente', true) RETURNING id_usuario`,
    [dni, hash]
  )

  // 2 — Cliente
  const { rows: [nuevoCliente] } = await client.query(
    `INSERT INTO clientes
       (id_usuario, nomap_c, activo_c, venc_ficha_medica,
        direccion_c, telefono_c, tel_emergencia_c, fecha_nac_c,
        tutor_nombre_c, tutor_dni_c, tutor_parentesco_c, origen_c)
     VALUES ($1,$2,true,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id_cliente`,
    [usuario.id_usuario, nombre_apellido,
     venc_ficha_medica || null, direccion || null, telefono || null,
     tel_emergencia || null, fecha_nac || null,
     tutor_nombre || null, tutor_dni || null, tutor_parentesco || null, origen || null]
  )
  const id_cliente = nuevoCliente.id_cliente

  // 3 — Ficha médica
  if (ficha_medica) {
    const f = ficha_medica
    await client.query(
      `INSERT INTO ficha_medica (
        id_cliente, altura, peso, grupo_sanguineo,
        patologia_columna, patologia_columna_det,
        otras_patologias, otras_patologias_det,
        enf_cardiaca, enf_cardiaca_det, lesiones, lesiones_det,
        practica_deportes, practica_deportes_det,
        mareos, mareos_det, dolor_cabeza, dolor_cabeza_det,
        desmayos, desmayos_det, hemorragias_nasales, hemorragias_nasales_det,
        dolores_articulaciones, dolores_articulaciones_det,
        pie_plano, pie_plano_det, problemas_rodilla, problemas_rodilla_det,
        cirugias, cirugias_det, convulsiones, convulsiones_det,
        problemas_respiratorios, problemas_respiratorios_det,
        medicacion, medicacion_det, alergico, alergico_det
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
                $15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,
                $29,$30,$31,$32,$33,$34,$35,$36,$37,$38)`,
      [
        id_cliente,
        f.altura || null, f.peso || null,
        f.grupoSanguineo || null,
        f.patologiaColumna || false, f.patologiaColumnaDetalle || null,
        f.otrasPatologias || false, f.otrasPatologiasDetalle || null,
        f.enfermedadCardiaca || false, f.enfermedadCardiacaDetalle || null,
        f.lesiones || false, f.lesionesDetalle || null,
        f.practicaDeportes || false, f.practicaDeportesDetalle || null,
        f.mareos || false, f.mareosDetalle || null,
        f.dolorCabeza || false, f.dolorCabezaDetalle || null,
        f.desmayos || false, f.desmayosDetalle || null,
        f.hemorragiasNasales || false, f.hemorragiasNasalesDetalle || null,
        f.doloresArticulaciones || false, f.doloresArticulacionesDetalle || null,
        f.piePlano || false, f.piePlanoDetalle || null,
        f.problemasRodillaTobillo || false, f.problemasRodillaTobilloDetalle || null,
        f.cirugias || false, f.cirugiasDetalle || null,
        f.convulsiones || false, f.convulsionesDetalle || null,
        f.problemasRespiratorios || false, f.problemasRespiratoriosDetalle || null,
        f.medicacion || false, f.medicacionDetalle || null,
        f.alergico || false, f.alergicoDetalle || null,
      ]
    )
  }

  return { id_usuario: usuario.id_usuario, id_cliente }
}
