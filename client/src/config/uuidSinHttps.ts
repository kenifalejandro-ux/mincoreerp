// client/src/config/uuidSinHttps.ts
//
// `crypto.randomUUID` solo existe en contexto seguro (https o localhost). Entrando desde un celular a la computadora por
// la red local (`http://192.168.x.x`), la app abría pero no dejaba registrar: cada formulario genera ahí el identificador
// con que se guarda. `crypto.getRandomValues` sí está disponible sin https, así que con él se arma el mismo UUID v4.
// Donde el navegador ya trae `randomUUID` (producción) no se toca nada.

export function uuidV4(): ReturnType<Crypto["randomUUID"]> {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // versión 4
  b[8] = (b[8] & 0x3f) | 0x80; // variante RFC 4122
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

if (typeof globalThis.crypto?.getRandomValues === "function" && !globalThis.crypto.randomUUID) {
  Object.assign(globalThis.crypto, { randomUUID: uuidV4 });
}
