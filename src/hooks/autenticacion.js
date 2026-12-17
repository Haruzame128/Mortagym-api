import { query } from '../config/database.js'
import { rolTienePermiso } from '../services/permisos.js'

export function registerAuthHooks(app) {

  // Verifica JWT válido Y que el usuario siga existiendo y activo.
  // El rol se toma de la BD (no del token): si a alguien se lo desactiva o se
  // le cambia el rol, pierde el acceso en el próximo pedido, sin esperar a
  // que venza su token (8h).
  app.decorate('authenticate', async function(req, reply) {
    try {
      await req.jwtVerify()
    } catch {
      return reply.code(401).send({ error: 'Token inválido o expirado' })
    }
    const id = Number(req.user?.id)
    if (!Number.isSafeInteger(id) || id <= 0) {
      return reply.code(401).send({ error: 'Token inválido o expirado' })
    }
    const { rows: [u] } = await query(
      `SELECT rol_u, activo_u FROM usuarios WHERE id_usuario = $1`, [id]
    )
    if (!u || !u.activo_u) {
      return reply.code(401).send({ error: 'Sesión no válida: volvé a iniciar sesión' })
    }
    req.user.id = id
    req.user.rol = u.rol_u
  })

  // Verifica rol — uso: app.authorize('Administrador', 'Recepcion')
  app.decorate('authorize', function(...roles) {
    return async function(req, reply) {
      if (!roles.includes(req.user.rol)) {
        return reply.code(403).send({ error: 'Acceso denegado' })
      }
    }
  })

  // Verifica permiso — uso: { preHandler: [app.authenticate, app.requierePermiso('clientes.ver')] }
  // El rol sale de la BD (lo carga authenticate), nunca del body. Los permisos
  // de cada rol están cacheados en memoria (ver services/permisos.js).
  app.decorate('requierePermiso', function(clave) {
    return async function(req, reply) {
      const tiene = await rolTienePermiso(req.user.rol, clave)
      if (!tiene) {
        return reply.code(403).send({ error: `Falta el permiso ${clave}` })
      }
    }
  })
}
