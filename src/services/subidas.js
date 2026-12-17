// Subida segura de archivos (imágenes y PDFs).
//
// - El tipo se decide por el CONTENIDO del archivo (los primeros bytes),
//   no por el Content-Type ni por el nombre que manda el navegador.
// - La extensión del archivo guardado sale de ese tipo detectado: nunca del
//   nombre original (evita .html disfrazados y nombres con "../").
// - El archivo se lee a memoria primero y recién se escribe a disco cuando
//   la ruta ya validó todo, así un error no deja archivos huérfanos.
// - Si supera el límite de @fastify/multipart, toBuffer() tira un error 413.
import { writeFile, unlink } from 'fs/promises'
import { join } from 'path'
import { randomUUID } from 'crypto'

const empiezaCon = (buf, bytes) => bytes.every((b, i) => buf[i] === b)
const textoEn = (buf, inicio, texto) => buf.subarray(inicio, inicio + texto.length).toString('latin1') === texto

const TIPOS = {
  png:  { ext: 'png',  es: b => empiezaCon(b, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) },
  jpeg: { ext: 'jpg',  es: b => empiezaCon(b, [0xFF, 0xD8, 0xFF]) },
  gif:  { ext: 'gif',  es: b => textoEn(b, 0, 'GIF87a') || textoEn(b, 0, 'GIF89a') },
  webp: { ext: 'webp', es: b => textoEn(b, 0, 'RIFF') && textoEn(b, 8, 'WEBP') },
  pdf:  { ext: 'pdf',  es: b => textoEn(b, 0, '%PDF-') },
}

export const TIPOS_IMAGEN = ['png', 'jpeg', 'gif', 'webp']
export const TIPOS_PDF = ['pdf']

function errorSubida(statusCode, message) {
  const e = new Error(message)
  e.statusCode = statusCode
  return e
}

// Lee el archivo de la parte multipart y valida su contenido.
// Devuelve { buffer, ext, nombreOriginal } o tira un error 400/413.
export async function leerSubida(part, tiposPermitidos, mensajeError) {
  const buffer = await part.toBuffer() // 413 si supera el límite
  const tipo = tiposPermitidos.find(t => TIPOS[t].es(buffer))
  if (!tipo) throw errorSubida(400, mensajeError)
  return { buffer, ext: TIPOS[tipo].ext, nombreOriginal: String(part.filename || '').slice(0, 255) }
}

// Escribe el archivo ya validado con un nombre aleatorio. Devuelve la URL
// pública ("/uploads/<carpetaPublica>/<uuid>.<ext>") y la ruta en disco.
export async function guardarSubida(subida, dir, carpetaPublica) {
  const nombre = `${randomUUID()}.${subida.ext}`
  const ruta = join(dir, nombre)
  await writeFile(ruta, subida.buffer)
  return { url: `/uploads/${carpetaPublica}/${nombre}`, ruta }
}

// Borra un archivo recién guardado si después falló la base de datos.
export async function borrarSubida(guardada) {
  if (guardada?.ruta) await unlink(guardada.ruta).catch(() => {})
}
