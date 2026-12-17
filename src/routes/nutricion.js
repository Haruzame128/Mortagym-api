import { query } from "../config/database.js";
import { mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { leerSubida, guardarSubida, borrarSubida, TIPOS_PDF } from "../services/subidas.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = join(__dirname, "..", "..", "uploads", "planes_nutricion");
mkdirSync(UPLOADS_DIR, { recursive: true });

export default async function nutricionRoutes(app) {
  const nutricionista = { preHandler: [app.authenticate, app.authorize("Nutricionista")] };

  // GET /api/nutricion/clientes?buscar=texto
  app.get("/clientes", nutricionista, async (req) => {
    const { buscar } = req.query;
    const condiciones = [];
    const params = [];

    if (buscar) {
      params.push(`%${buscar}%`);
      condiciones.push(`(nomap_c ILIKE $${params.length} OR dni_u::text ILIKE $${params.length})`);
    }

    const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
    const { rows } = await query(
      `SELECT * FROM v_planes_nutricion_estado ${where} ORDER BY tiene_plan ASC, nomap_c ASC`,
      params,
    );
    return rows.map((r) => ({ ...r, tiene_plan: r.tiene_plan === true || r.tiene_plan === "true" }));
  });

  // POST /api/nutricion/planes — multipart: id_cliente + pdf (+ observaciones opcional)
  // El PDF se valida por contenido (empieza con "%PDF-") y se guarda en disco
  // recién cuando el cliente existe: un error no deja archivos huérfanos.
  app.post("/planes", nutricionista, async (req, reply) => {
    if (!req.isMultipart()) {
      return reply.code(400).send({ error: "El formulario debe enviarse como multipart/form-data" });
    }
    let idTexto = "";
    let observaciones = null;
    let pdf = null;

    for await (const part of req.parts()) {
      if (part.type === "file") {
        if (part.fieldname === "pdf") pdf = await leerSubida(part, TIPOS_PDF, "El archivo debe ser un PDF");
        else await part.toBuffer(); // se descarta cualquier otro archivo
      } else {
        if (part.fieldname === "id_cliente") idTexto = String(part.value ?? "").trim();
        if (part.fieldname === "observaciones") observaciones = part.value || null;
      }
    }

    if (!idTexto) return reply.code(400).send({ error: "id_cliente es requerido" });
    if (!/^\d{1,15}$/.test(idTexto) || Number(idTexto) < 1) {
      return reply.code(400).send({ error: "id_cliente inválido" });
    }
    if (!pdf) return reply.code(400).send({ error: "El PDF es requerido" });

    const id_cliente = Number(idTexto);
    const { rows: [existe] } = await query(`SELECT 1 FROM clientes WHERE id_cliente = $1`, [id_cliente]);
    if (!existe) return reply.code(404).send({ error: "Cliente no encontrado" });

    const guardado = await guardarSubida(pdf, UPLOADS_DIR, "planes_nutricion");
    try {
      const { rows: [plan] } = await query(
        `INSERT INTO planes_nutricion (id_cliente, id_usuario_nutricionista, archivo_pdf, nombre_original, observaciones)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [id_cliente, req.user.id, guardado.url, pdf.nombreOriginal || null, observaciones],
      );
      return reply.code(201).send(plan);
    } catch (e) {
      await borrarSubida(guardado);
      throw e;
    }
  });

  // GET /api/nutricion/clientes/:id/historial
  app.get("/clientes/:id/historial", {
    ...nutricionista,
    schema: { params: { type: "object", properties: { id: { type: "integer", minimum: 1 } } } },
  }, async (req) => {
    const { rows } = await query(
      `SELECT id_plan, archivo_pdf, nombre_original, observaciones, creado_en
       FROM planes_nutricion
       WHERE id_cliente = $1
       ORDER BY creado_en DESC`,
      [req.params.id],
    );
    return rows;
  });
}
