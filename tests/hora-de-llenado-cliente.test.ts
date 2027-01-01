/** tests/hora-de-llenado-cliente.test.ts
 *
 * El lado del celular de la hora sin señal: la cola dice hace cuánto se llenó, y la pantalla del líder muestra cuándo se
 * llenó y cuándo llegó. Ver tests/hora-de-llenado-sin-senal.test.ts para el servidor.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EntradaCola } from "../client/src/offline/offlineQueue";

let cola: EntradaCola[] = [];
vi.mock("../client/src/offline/offlineQueue", () => ({
  listarPendientes: async () => [...cola],
  quitarDeLaCola: async (uuid: string) => {
    cola = cola.filter((e) => e.clienteUuid !== uuid);
  },
  registrarIntentoFallido: async () => {},
  suscribirseACola: () => () => {},
}));
const enviarSinCola = vi.fn();
vi.mock("../client/src/services/apiClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../client/src/services/apiClient")>()),
  enviarSinCola: (...a: unknown[]) => enviarSinCola(...a),
}));

import { salidasVigentes } from "../client/src/components/jornada/porConfirmar";
import { cuandoSeLleno } from "../client/src/components/mantenimiento/actividadDelTurno";
import { estadoDeFirmaDelLider } from "../client/src/components/mantenimiento/checklistsMantenimiento";
import { drenar } from "../client/src/offline/offlineSync";
import { CABECERA_LLENADO_HACE } from "../src/server/shared/utils/llenadoSinSenal";

const AHORA = new Date("2027-01-01T14:42:00Z"); // 09:42 en Lima

describe("la cola dice hace cuánto se llenó", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
    enviarSinCola.mockReset();
    enviarSinCola.mockImplementation(async () => new Response("{}", { status: 201 }));
  });
  afterEach(() => vi.useRealTimers());

  const entrada = (extra: Partial<EntradaCola>): EntradaCola => ({
    clienteUuid: "u-1",
    usuarioId: null,
    moduloId: "fatiga",
    url: "/api/erp/fatiga",
    metodo: "POST",
    creadoEn: AHORA.getTime() - 3_600_000,
    intentos: 0,
    ...extra,
  });
  const cabeceras = () => new Headers((enviarSinCola.mock.calls[0][1] as RequestInit).headers);

  it("en un registro, con la cabecera que lee el servidor", async () => {
    cola = [entrada({ body: "{}" })];
    await drenar();
    expect(cabeceras().get(CABECERA_LLENADO_HACE)).toBe("3600000");
    expect(cabeceras().get("content-type")).toBe("application/json");
    expect(cola).toEqual([]);
  });

  it("en una foto, sin tocar el tipo que arma el navegador", async () => {
    cola = [entrada({ formData: [{ campo: "cliente_uuid", valor: "u-1" }] })];
    await drenar();
    expect(cabeceras().get(CABECERA_LLENADO_HACE)).toBe("3600000");
    expect(cabeceras().get("content-type")).toBeNull();
  });

  it("si el reloj del teléfono retrocedió, manda 0 y el servidor pone la hora de llegada", async () => {
    cola = [entrada({ body: "{}", creadoEn: AHORA.getTime() + 5_000 })];
    await drenar();
    expect(cabeceras().get(CABECERA_LLENADO_HACE)).toBe("0");
  });
});

describe("lo que ve el líder", () => {
  const de = (creado_en: string, recibido_en?: string | null) =>
    cuandoSeLleno({ creado_en, recibido_en }, AHORA);

  it("dice cuándo se llenó y, si fue sin señal, cuándo llegó", () => {
    expect(de("2027-01-01T11:10:00Z")).toBe("Hoy 06:10");
    expect(de("2027-01-01T11:10:00Z", null)).toBe("Hoy 06:10");
    expect(de("2027-01-01T11:10:00Z", "2027-01-01T14:40:00Z")).toBe(
      "Hoy 06:10 (sin señal, llegó 09:40)"
    );
    // La noche de fin de año: se llenó ayer y llegó hoy.
    expect(de("2027-01-01T03:30:00Z", "2027-01-01T11:10:00Z")).toBe(
      "Ayer 22:30 (sin señal, llegó hoy 06:10)"
    );
    // Llegó en el mismo minuto: no hay nada que aclarar.
    expect(de("2027-01-01T11:10:05Z", "2027-01-01T11:10:40Z")).toBe("Hoy 06:10");
  });

  it("la salida y la firma se reclaman una semana desde que llegaron", () => {
    const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000).toISOString();
    const tarde = { id: 1, creado_en: hace(10), recibido_en: hace(5) };
    const vieja = { id: 2, creado_en: hace(10), recibido_en: null };
    expect(salidasVigentes([tarde, vieja], AHORA)).toEqual([tarde]);
    const firma = (c: typeof vieja | typeof tarde) =>
      estadoDeFirmaDelLider({ ...c, pide_firma_lider: true, firma_lider: null }, AHORA)?.reclama;
    expect(firma(tarde)).toBe(true);
    expect(firma(vieja)).toBe(false);
  });
});
