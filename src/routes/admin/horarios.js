import { pool, query } from "../../config/database.js";

const DIAS = ["Lunes", "Martes", "Miercoles", "Jueves", "Viernes", "Sabado"];

// HH:MM o HH:MM:SS válido (evita el 500 de Postgres con "99:99").
const HORA = { type: "string", pattern: "^([01]?\\d|2[0-3]):[0-5]\\d(:[0-5]\\d)?$" };
const ID = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const paramsId = { type: "object", required: ["id"], properties: { id: ID } };

export default async function horariosRoutes(app) {
  const ver = { preHandler: [app.authenticate, app.requierePermiso("horarios.ver")] };
  const gestionar = { preHandler: [app.authenticate, app.requierePermiso("horarios.gestionar")] };

  const existe = async (tabla, columna, id) =>
    (await query(`SELECT 1 FROM ${tabla} WHERE ${columna} = $1`, [id])).rowCount > 0;

  // GET /api/admin/horarios
  app.get("/", {
    ...ver,
    schema: { querystring: { type: "object", properties: { actividad: ID } } },
  }, async (req) => {
    const { actividad } = req.query;

    const { rows } = await query(
      `
    SELECT h.id_horario, h.dia_h, h.hora_h, h.cupo_maximo, h.cupo_actual,
           h.id_actividad, h.id_profesor,
           a.nombre_a, d.nombre_d, p.nomap_p AS profesor_nombre,
           (SELECT STRING_AGG(p2.nomap_p, ', ' ORDER BY p2.nomap_p)
            FROM horario_profesores hp
            JOIN profesores p2 ON p2.id_profesor = hp.id_profesor
            WHERE hp.id_horario = h.id_horario) AS coprofesores_nombres
    FROM horarios h
    JOIN actividades a ON a.id_actividad = h.id_actividad
    JOIN disciplinas d ON d.id_disciplina = a.id_disciplina
    LEFT JOIN profesores p ON p.id_profesor = h.id_profesor
    ${actividad ? "WHERE h.id_actividad = $1" : ""}
    ORDER BY
      ARRAY_POSITION(ARRAY['Lunes','Martes','Miercoles','Jueves','Viernes','Sabado'], h.dia_h),
      h.hora_h
  `,
      actividad ? [actividad] : [],
    );

    return rows;
  });

  // POST /api/admin/horarios
  app.post(
    "/",
    {
      ...gestionar,
      schema: {
        body: {
          type: "object",
          required: ["id_actividad", "dia", "hora", "cupo_maximo"],
          properties: {
            id_actividad: ID,
            id_profesor: { ...ID, type: ["integer", "null"] }, // el front manda null = sin profesor
            dia: { type: "string", enum: DIAS },
            hora: HORA,
            cupo_maximo: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
          },
        },
      },
    },
    async (req, reply) => {
      const { id_actividad, id_profesor, dia, hora, cupo_maximo } = req.body;

      if (!(await existe("actividades", "id_actividad", id_actividad)))
        return reply.code(400).send({ error: "La actividad no existe" });
      if (id_profesor && !(await existe("profesores", "id_profesor", id_profesor)))
        return reply.code(400).send({ error: "El profesor no existe" });

      // VALIDAR DUPLICADO
      const { rows: existente } = await query(
        `SELECT 1
     FROM horarios
     WHERE id_profesor IS NOT DISTINCT FROM $1
       AND dia_h = $2
       AND hora_h = $3
     LIMIT 1`,
        [id_profesor || null, dia, hora],
      );

      if (existente.length > 0) {
        return reply.code(400).send({
          error: "El profesor ya tiene un horario en ese día y hora",
        });
      }

      // INSERTAR
      try {
        const { rows } = await query(
          `INSERT INTO horarios (id_actividad, id_profesor, dia_h, hora_h, cupo_maximo, cupo_actual)
       VALUES ($1, $2, $3, $4, $5, 0)
       RETURNING *`,
          [id_actividad, id_profesor || null, dia, hora, cupo_maximo],
        );
        return reply.code(201).send(rows[0]);
      } catch (err) {
        // Actividad/profesor borrados entre el chequeo y el INSERT.
        if (err.code === "23503") return reply.code(400).send({ error: "La actividad o el profesor no existen" });
        throw err;
      }
    },
  );

  // PUT /api/admin/horarios/:id
  // Actualización parcial: lo que no viene en el body no se toca. Para
  // desasignar el profesor hay que mandar id_profesor: null explícitamente.
  app.put("/:id", {
    ...gestionar,
    schema: {
      params: paramsId,
      body: {
        type: "object",
        properties: {
          dia: { type: "string", enum: DIAS },
          hora: HORA,
          cupo_maximo: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
          cupo_actual: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
          id_profesor: { ...ID, type: ["integer", "null"] },
        },
      },
    },
  }, async (req, reply) => {
    const body = req.body || {};
    const { dia, hora, cupo_maximo, cupo_actual } = body;
    const cambiaProfesor = Object.prototype.hasOwnProperty.call(body, "id_profesor");
    const id_profesor = cambiaProfesor ? body.id_profesor : null;

    if (id_profesor != null && !(await existe("profesores", "id_profesor", id_profesor)))
      return reply.code(400).send({ error: "El profesor no existe" });

    // El chequeo de cupo va en el WHERE del UPDATE: se evalúa sobre la fila
    // actual (sin carreras con una reserva simultánea).
    try {
      const { rows } = await query(
        `UPDATE horarios SET
          dia_h       = COALESCE($1, dia_h),
          hora_h      = COALESCE($2, hora_h),
          cupo_maximo = COALESCE($3, cupo_maximo),
          cupo_actual = COALESCE($4, cupo_actual),
          id_profesor = CASE WHEN $5::boolean THEN $6::bigint ELSE id_profesor END
         WHERE id_horario = $7
           AND COALESCE($4::bigint, cupo_actual) <= COALESCE($3::bigint, cupo_maximo)
         RETURNING *`,
        [dia ?? null, hora ?? null, cupo_maximo ?? null, cupo_actual ?? null,
         cambiaProfesor, id_profesor, req.params.id],
      );
      if (rows[0]) return rows[0];
    } catch (err) {
      if (err.code === "23503") return reply.code(400).send({ error: "El profesor no existe" });
      throw err;
    }

    const { rows: [actual] } = await query(
      `SELECT cupo_maximo, cupo_actual FROM horarios WHERE id_horario = $1`,
      [req.params.id],
    );
    if (!actual) return reply.code(404).send({ error: "Horario no encontrado" });
    const max = cupo_maximo ?? Number(actual.cupo_maximo);
    const ocupado = cupo_actual ?? Number(actual.cupo_actual);
    return reply.code(400).send({
      error: `El cupo máximo (${max}) no puede ser menor que los lugares ocupados (${ocupado})`,
    });
  });

  // GET /api/admin/horarios/:id/coprofesores — profesores adicionales que
  // dan esa misma clase junto al titular (ej. Natación). Cada uno cobra su
  // sueldo completo por ese horario, de forma independiente.
  app.get("/:id/coprofesores", { ...ver, schema: { params: paramsId } }, async (req) => {
    const { rows } = await query(
      `SELECT p.id_profesor, p.nomap_p
       FROM horario_profesores hp
       JOIN profesores p ON p.id_profesor = hp.id_profesor
       WHERE hp.id_horario = $1
       ORDER BY p.nomap_p`,
      [req.params.id],
    );
    return rows;
  });

  // PUT /api/admin/horarios/:id/coprofesores — reemplaza el conjunto completo
  app.put("/:id/coprofesores", {
    ...gestionar,
    schema: {
      params: paramsId,
      body: {
        type: "object",
        required: ["id_profesores"],
        properties: {
          id_profesores: { type: "array", items: ID },
        },
      },
    },
  }, async (req, reply) => {
    const id_profesores = [...new Set(req.body.id_profesores.map(Number))];

    const { rows: [horario] } = await query(
      `SELECT id_profesor FROM horarios WHERE id_horario = $1`,
      [req.params.id],
    );
    if (!horario) return reply.code(404).send({ error: "Horario no encontrado" });
    if (id_profesores.some((id) => id === Number(horario.id_profesor))) {
      return reply.code(400).send({ error: "El titular del horario no puede cargarse también como co-profesor" });
    }
    if (id_profesores.length > 0) {
      const { rowCount } = await query(
        `SELECT 1 FROM profesores WHERE id_profesor = ANY($1::bigint[])`,
        [id_profesores],
      );
      if (rowCount !== id_profesores.length)
        return reply.code(400).send({ error: "Uno o más profesores no existen" });
    }

    // DELETE + INSERT en una transacción: si algo falla no se pierden los
    // co-profesores que ya estaban.
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(`DELETE FROM horario_profesores WHERE id_horario = $1`, [req.params.id]);
      for (const id_profesor of id_profesores) {
        await db.query(
          `INSERT INTO horario_profesores (id_horario, id_profesor) VALUES ($1, $2)`,
          [req.params.id, id_profesor],
        );
      }
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK");
      // Horario o profesor borrados mientras tanto.
      if (err.code === "23503") return reply.code(400).send({ error: "El horario o algún profesor ya no existe" });
      throw err;
    } finally {
      db.release();
    }
    return { message: "Co-profesores actualizados" };
  });

  // DELETE /api/admin/horarios/:id
  app.delete("/:id", { ...gestionar, schema: { params: paramsId } }, async (req, reply) => {
    try {
      const { rowCount } = await query(`DELETE FROM horarios WHERE id_horario = $1`, [req.params.id]);
      if (rowCount === 0) return reply.code(404).send({ error: "Horario no encontrado" });
    } catch (err) {
      // inscripcion / inscripcion_horarios lo referencian con ON DELETE RESTRICT.
      if (err.code === "23503" || err.code === "23001")
        return reply.code(409).send({ error: "El horario tiene inscripciones: no se puede eliminar" });
      throw err;
    }
    return { message: "Horario eliminado" };
  });
}
