import { permisosDeRol } from './permisos.js'

// Reglas contra la escalada de privilegios en la gestión de usuarios y roles.
//
// "usuarios.gestionar" se puede dar a roles que no son Administrador (ej. un
// Editor que da de alta personal). Ese rol NO debe poder convertirse en
// Administrador por la puerta de atrás. Por eso:
//   - solo un Administrador crea/asigna el rol Administrador o toca cuentas
//     de Administradores (rol, estado, nombre, contraseña);
//   - nadie que no sea Administrador edita su propio rol ni los roles de sistema;
//   - un no-Administrador solo puede dar permisos que él mismo ya tiene.
export const ROL_ADMIN = 'Administrador'

// Permisos que el rol Administrador no puede perder (si no, nadie podría
// volver a gestionar usuarios: bloqueo total del sistema).
export const PERMISOS_INTOCABLES_ADMIN = ['usuarios.ver', 'usuarios.gestionar']

export const esAdmin = (req) => req.user?.rol === ROL_ADMIN

export const errorPrivilegio = (message, statusCode = 403) =>
  Object.assign(new Error(message), { statusCode })

// Permisos pedidos que el usuario actual no tiene (vacío si es Administrador).
export async function permisosQueNoTiene(req, claves = []) {
  if (esAdmin(req)) return []
  const propios = await permisosDeRol(req.user.rol)
  return claves.filter((c) => !propios.has(c))
}

// Esquema de params para rutas /:id (evita 500 con ids no numéricos).
export const paramsId = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1, maximum: 9007199254740991 } },
}
