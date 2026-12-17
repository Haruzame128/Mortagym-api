import { query } from "../../config/database.js";

// :id numérico (evita el 500 de Postgres con "abc" o ids fuera de rango).
const paramsId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER } },
};
const idCategoria = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
// nombre_e es varchar(255); además no se aceptan nombres de solo espacios.
const nombreEjercicio = { type: "string", minLength: 1, maxLength: 255, pattern: "\\S" };

// 23503 = FK violada; 23001 = FK con ON DELETE RESTRICT (rutinas -> ejercicios).
const esErrorFk = (err) => err.code === "23503" || err.code === "23001";

export default async function ejerciciosRoutes(app) {
  const ver = { preHandler: [app.authenticate, app.requierePermiso("ejercicios.ver")] };
  const gestionar = { preHandler: [app.authenticate, app.requierePermiso("ejercicios.gestionar")] };

  const existeCategoria = async (id_categoria) =>
    (await query(`SELECT 1 FROM categorias_ejercicio WHERE id_categoria = $1`, [id_categoria])).rowCount > 0;

  // GET /api/admin/ejercicios
  app.get("/", ver, async () => {
    const { rows } = await query(
      `SELECT e.id_ejercicio, e.nombre_e, e.id_categoria, e.activo_e, c.nombre_categoria AS categoria_e
       FROM ejercicios e
       JOIN categorias_ejercicio c ON c.id_categoria = e.id_categoria
       ORDER BY c.nombre_categoria, e.nombre_e`
    );
    return rows;
  });

  // POST /api/admin/ejercicios
  app.post(
    "/",
    {
      ...gestionar,
      schema: {
        body: {
          type: "object",
          required: ["nombre", "id_categoria"],
          properties: {
            nombre:       nombreEjercicio,
            id_categoria: idCategoria,
          },
        },
      },
    },
    async (req, reply) => {
      const nombre = req.body.nombre.trim();
      const { id_categoria } = req.body;
      if (!(await existeCategoria(id_categoria)))
        return reply.code(400).send({ error: "La categoría no existe" });
      try {
        const { rows } = await query(
          `INSERT INTO ejercicios (nombre_e, id_categoria) VALUES ($1, $2) RETURNING *`,
          [nombre, id_categoria],
        );
        return reply.code(201).send(rows[0]);
      } catch (err) {
        // La categoría se borró entre el chequeo y el INSERT.
        if (esErrorFk(err)) return reply.code(400).send({ error: "La categoría no existe" });
        throw err;
      }
    },
  );

  // PUT /api/admin/ejercicios/:id
  app.put(
    "/:id",
    {
      ...gestionar,
      schema: {
        params: paramsId,
        body: {
          type: "object",
          properties: {
            nombre:       nombreEjercicio,
            id_categoria: idCategoria,
          },
        },
      },
    },
    async (req, reply) => {
      const body = req.body || {};
      const nombre = body.nombre !== undefined ? body.nombre.trim() : null;
      const id_categoria = body.id_categoria ?? null;
      if (id_categoria !== null && !(await existeCategoria(id_categoria)))
        return reply.code(400).send({ error: "La categoría no existe" });
      try {
        const { rows } = await query(
          `UPDATE ejercicios SET
            nombre_e     = COALESCE($1, nombre_e),
            id_categoria = COALESCE($2, id_categoria)
           WHERE id_ejercicio = $3 RETURNING *`,
          [nombre, id_categoria, req.params.id],
        );
        if (!rows[0])
          return reply.code(404).send({ error: "Ejercicio no encontrado" });
        return rows[0];
      } catch (err) {
        if (esErrorFk(err)) return reply.code(400).send({ error: "La categoría no existe" });
        throw err;
      }
    },
  );

  // PUT /api/admin/ejercicios/:id/activo
  app.put(
    "/:id/activo",
    {
      ...gestionar,
      schema: {
        params: paramsId,
        body: {
          type: "object",
          required: ["activo"],
          properties: { activo: { type: "boolean" } },
        },
      },
    },
    async (req, reply) => {
      const { activo } = req.body;
      const { rows: [e] } = await query(
        `UPDATE ejercicios SET activo_e = $1 WHERE id_ejercicio = $2 RETURNING activo_e`,
        [activo, req.params.id],
      );
      if (!e) return reply.code(404).send({ error: "Ejercicio no encontrado" });
      return { activo_e: e.activo_e };
    },
  );

  // DELETE /api/admin/ejercicios/:id
  // Si el ejercicio ya está usado en alguna rutina, no se puede borrar sin
  // perder ese historial (FK RESTRICT) — en ese caso se desactiva en vez de
  // eliminarse: deja de aparecer para rutinas nuevas pero no toca lo cargado.
  app.delete("/:id", { ...gestionar, schema: { params: paramsId } }, async (req, reply) => {
    try {
      const { rowCount } = await query("DELETE FROM ejercicios WHERE id_ejercicio = $1", [req.params.id]);
      if (rowCount === 0) return reply.code(404).send({ error: "Ejercicio no encontrado" });
      return { message: "Ejercicio eliminado", eliminado: true };
    } catch (err) {
      if (!esErrorFk(err)) throw err;
      await query("UPDATE ejercicios SET activo_e = false WHERE id_ejercicio = $1", [req.params.id]);
      return {
        message: "El ejercicio está usado en rutinas existentes: se desactivó en vez de eliminarse",
        eliminado: false,
        desactivado: true,
      };
    }
  });
}
