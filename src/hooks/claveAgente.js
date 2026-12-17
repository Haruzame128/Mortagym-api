import { timingSafeEqual } from 'node:crypto'

// Protege los endpoints que usa el agente local de huellas (molinete): no
// hay usuario logueado en la puerta, así que se usa una clave compartida en
// el header x-agent-key.
//
// Si AGENT_API_KEY no está configurada, se RECHAZA todo (antes se dejaba
// pasar: el padrón de huellas y el molinete quedaban públicos si alguien se
// olvidaba la variable en el servidor).
export function verificarClaveAgente(req, reply, done) {
  const clave = process.env.AGENT_API_KEY
  if (!clave) {
    req.log.error('AGENT_API_KEY no configurada: se rechaza el pedido del agente')
    return reply.code(503).send({ error: 'Clave de agente no configurada en el servidor' })
  }
  const recibida = Buffer.from(String(req.headers['x-agent-key'] || ''))
  const esperada = Buffer.from(clave)
  // comparación en tiempo constante (no revela cuántos caracteres coinciden)
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) {
    return reply.code(401).send({ error: 'Clave de agente inválida' })
  }
  done()
}
