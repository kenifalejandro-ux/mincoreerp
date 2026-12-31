/** tests/clave-sin-perder-la-sesion.test.ts
 *
 * Cambiar la contraseña mientras la app lee cosas de fondo (client/src/services/apiClient.ts). El servidor renueva la
 * sesión y anula la anterior: si una lectura intentaba renovarla con la cookie vieja, se tomaba como robo y la persona
 * quedaba fuera. Aquí el servidor es de mentira, con las mismas dos reglas.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch, registrarSesionExpirada } from "../client/src/services/apiClient";

const CLAVE = "/api/auth/mi-password";
const LECTURA = "/api/erp/combustible/equipos-destino";
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const responder = (status: number) => new Response("{}", { status });

/** La sesión que guarda el navegador y la única que el servidor acepta. */
let cookie = 1;
let vigente = 1;
let robos = 0;
let claveCorrecta = true;
let pedidos: string[] = [];
const expirada = vi.fn();

/** El lock del navegador: de a uno y en orden. */
function locksDeMentira() {
  let cola: Promise<unknown> = Promise.resolve();
  return {
    request: (_nombre: string, tarea: () => Promise<unknown>) => {
      const mia = cola.then(tarea, tarea);
      cola = mia.catch(() => undefined);
      return mia;
    },
  };
}

beforeEach(() => {
  cookie = vigente = 1;
  robos = 0;
  claveCorrecta = true;
  pedidos = [];
  expirada.mockReset();
  registrarSesionExpirada(expirada);
  vi.stubGlobal("fetch", async (ruta: string) => {
    pedidos.push(ruta);
    const enviada = cookie;
    await pausa(5);
    if (ruta === "/api/auth/refresh") {
      if (enviada !== vigente) {
        robos++;
        vigente = -1;
        return responder(401);
      }
      cookie = vigente = vigente + 1;
      return responder(200);
    }
    if (enviada !== vigente) return responder(401);
    if (ruta !== CLAVE) return responder(200);
    if (!claveCorrecta) return responder(401);
    // El servidor ya anuló la anterior, pero la respuesta con la cookie nueva todavía viene en camino.
    vigente = vigente + 1;
    const nueva = vigente;
    await pausa(40);
    if (vigente === nueva) cookie = nueva;
    return responder(200);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe.each([
  ["con el lock del navegador", () => ({ locks: locksDeMentira(), onLine: true })],
  ["sin el lock (navegador antiguo o sin https)", () => ({ onLine: true })],
])("cambiar la clave %s", (_caso, navegador) => {
  beforeEach(() => vi.stubGlobal("navigator", navegador()));

  it("las lecturas de fondo esperan a la sesión nueva y nadie queda fuera", async () => {
    const cambio = apiFetch(CLAVE, { method: "POST" });
    await pausa(15);
    const lecturas = await Promise.all([apiFetch(LECTURA), apiFetch(LECTURA)]);
    expect((await cambio).status).toBe(200);
    expect(lecturas.map((r) => r.status)).toEqual([200, 200]);
    expect(robos).toBe(0);
    expect(expirada).not.toHaveBeenCalled();
  });

  it("varias lecturas con la sesión vencida la renuevan una sola vez y todas salen bien", async () => {
    vigente = 2;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (ruta: string) => {
      if (ruta === "/api/auth/refresh") cookie = vigente;
      return real(ruta);
    });
    const lecturas = await Promise.all([1, 2, 3].map(() => apiFetch(LECTURA)));
    expect(lecturas.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(pedidos.filter((p) => p === "/api/auth/refresh")).toHaveLength(1);
  });

  it("con la sesión vencida la renueva una vez y cambia la clave, sin quedarse esperando", async () => {
    vigente = 2;
    cookie = 1;
    // La cookie de acceso venció, pero la de renovar sigue buena.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (ruta: string) => {
      if (ruta === "/api/auth/refresh") cookie = vigente;
      return real(ruta);
    });
    expect((await apiFetch(CLAVE, { method: "POST" })).status).toBe(200);
    expect(pedidos).toEqual([CLAVE, "/api/auth/refresh", CLAVE]);
    expect(expirada).not.toHaveBeenCalled();
  });

  it("con la clave actual equivocada devuelve el error y la sesión sigue", async () => {
    claveCorrecta = false;
    expect((await apiFetch(CLAVE, { method: "POST" })).status).toBe(401);
    expect((await apiFetch(LECTURA)).status).toBe(200);
    expect(robos).toBe(0);
    expect(expirada).not.toHaveBeenCalled();
  });
});
