// Horarios de una inscripción (tabla inscripcion_horarios). Para usar como
//   LEFT JOIN LATERAL (${HORARIOS_DE_INSCRIPCION_SQL}) hs ON true
// con la inscripción aliaseada como "i". Devuelve:
//   hs.horarios        -> json [{ id_horario, dia_h, hora_h, profesor }] ordenado por día y hora
//   hs.horarios_texto  -> "Lunes 09:00 / Miercoles 09:00"
export const ORDEN_DIAS_SQL = `ARRAY_POSITION(ARRAY['Lunes','Martes','Miercoles','Jueves','Viernes','Sabado','Domingo'], hx.dia_h)`

export const HORARIOS_DE_INSCRIPCION_SQL = `
  SELECT json_agg(json_build_object(
           'id_horario', hx.id_horario, 'dia_h', hx.dia_h, 'hora_h', hx.hora_h,
           'profesor', px.nomap_p
         ) ORDER BY ${ORDEN_DIAS_SQL}, hx.hora_h) AS horarios,
         string_agg(hx.dia_h || ' ' || to_char(hx.hora_h, 'HH24:MI'), ' / '
                    ORDER BY ${ORDEN_DIAS_SQL}, hx.hora_h) AS horarios_texto
  FROM inscripcion_horarios ihx
  JOIN horarios hx        ON hx.id_horario  = ihx.id_horario
  LEFT JOIN profesores px ON px.id_profesor = hx.id_profesor
  WHERE ihx.id_inscripto = i.id_inscripto
`
