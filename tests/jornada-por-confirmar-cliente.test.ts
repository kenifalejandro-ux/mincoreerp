/** tests/jornada-por-confirmar-cliente.test.ts
 *
 * «Por confirmar» del líder de mina en el celular (#778), sin pantalla: qué se pide, cómo se cuenta y en qué orden sale.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { pasoDeRecepcion } from "../client/src/components/jornada/ordenesDeMina";
import {
  avisoDeAlertas,
  detallePorConfirmar,
  leerPorConfirmar,
  NADA_POR_CONFIRMAR,
  ordenarChecklists,
  ordenarFatigas,
  tituloPorConfirmar,
  type PorConfirmar,
} from "../client/src/components/jornada/porConfirmar";
import { apiFetch } from "../client/src/services/apiClient";

vi.mock("../client/src/services/apiClient", () => ({ apiFetch: vi.fn() }));
const pedir = vi.mocked(apiFetch);
const responder = (porRuta: (ruta: string) => object[] | number) =>
  pedir.mockImplementation(async (ruta) => {
    const r = porRuta(String(ruta));
    return typeof r === "number"
      ? new Response("{}", { status: r })
      : new Response(JSON.stringify({ data: r }), { status: 200 });
  });
afterEach(() => pedir.mockReset());

const TODO = { salidas: true, fatigas: true, ipercs: true, checklists: true, ordenes: true };
const orden = (cambios: object = {}) => ({
  por_recibir: true,
  firme: false,
  conductor_firmo: false,
  por_liberar: false,
  ...cambios,
});
const con = (salidas: number, fatigas: number, ipercs: number, checklists = 0) =>
  ({
    salidas: Array(salidas).fill({}),
    fatigas: Array(fatigas).fill({}),
    ipercs: Array(ipercs).fill({}),
    checklists: Array(checklists).fill({}),
    ordenes: [],
  }) as PorConfirmar;

describe("leer lo que falta confirmar", () => {
  it("pide las salidas en días de Lima, con una semana más por lo que llega tarde, también en el cambio de año", async () => {
    responder(() => []);
    // En UTC ya es 2 de enero; en Lima sigue siendo 1.
    await leerPorConfirmar(TODO, "yo", new Date("2027-01-02T03:00:00Z"));
    const rutas = pedir.mock.calls.map(([r]) => String(r));
    expect(rutas).toHaveLength(5);
    // La última semana más la otra que puede tardar en llegar lo llenado sin señal (ver salidasVigentes).
    expect(rutas[0]).toContain("salida=por_autorizar&desde=2026-12-18");
    expect(rutas[1]).toContain("revision=mia");
    expect(rutas[2]).toContain("todos=1");
    expect(rutas[3]).toContain("firma_lider=pendiente&salida=resuelta");
    expect(rutas[4]).toBe("/api/erp/ordenes_trabajo/por-confirmar");
  });

  it("de esas salidas muestra las que llegaron en la última semana", async () => {
    const fila = (id: number, creado_en: string, recibido_en: string | null = null) => ({
      id,
      usuario_id: "otro",
      creado_en,
      recibido_en,
    });
    responder((ruta) =>
      /por_autorizar/.test(ruta)
        ? [
            fila(3, "2026-12-26T15:00:00Z"),
            fila(2, "2026-12-20T15:00:00Z", "2026-12-26T15:00:00Z"),
            fila(1, "2026-12-20T15:00:00Z"),
          ]
        : []
    );
    const p = await leerPorConfirmar(TODO, "yo", new Date("2027-01-02T03:00:00Z"));
    expect(p!.salidas.map((c) => c.id)).toEqual([2, 3]);
  });

  it("si no decide salidas, el que espera una decisión igual le llega para firmar", async () => {
    responder(() => []);
    await leerPorConfirmar({ ...TODO, salidas: false }, "yo");
    const deChecklists = pedir.mock.calls
      .map(([r]) => String(r))
      .filter((r) => /firma_lider/.test(r));
    expect(deChecklists).toHaveLength(1);
    expect(deChecklists[0]).not.toContain("salida=");
  });

  it("su propio checklist no cuenta y lo que espera hace más va primero", async () => {
    responder((r) =>
      r.includes("salida=por_autorizar")
        ? [
            { id: 3, usuario_id: "ana" },
            { id: 2, usuario_id: "yo" },
            { id: 1, usuario_id: "beto" },
          ]
        : []
    );
    expect((await leerPorConfirmar(TODO, "yo"))?.salidas.map((c) => c.id)).toEqual([1, 3]);
  });

  it("lo que no puede confirmar no se pide", async () => {
    responder(() => []);
    await leerPorConfirmar(
      { ...TODO, salidas: false, fatigas: false, checklists: false, ordenes: false },
      "yo"
    );
    expect(pedir).toHaveBeenCalledTimes(1);
  });

  it("si una lista no se pudo leer no se da una cuenta a medias", async () => {
    responder((r) => (r.includes("fatiga") ? 503 : []));
    expect(await leerPorConfirmar(TODO, "yo")).toBeNull();
    pedir.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await leerPorConfirmar(TODO, "yo")).toBeNull();
  });
});

describe("cómo se dice", () => {
  it("el título y el detalle", () => {
    expect(tituloPorConfirmar(NADA_POR_CONFIRMAR)).toBe("Nada por confirmar");
    expect(detallePorConfirmar(NADA_POR_CONFIRMAR)).toBe("");
    expect(tituloPorConfirmar(con(1, 0, 0))).toBe("1 registro por confirmar");
    expect(tituloPorConfirmar(con(2, 1, 3))).toBe("6 registros por confirmar");
    expect(detallePorConfirmar(con(2, 1, 3))).toBe("2 salidas · 1 fatiga · 3 IPERC");
    expect(detallePorConfirmar(con(1, 0, 1))).toBe("1 salida · 1 IPERC");
    expect(detallePorConfirmar(con(0, 0, 1, 1))).toBe("1 IPERC · 1 checklist");
    expect(tituloPorConfirmar(con(1, 0, 0, 50))).toBe("51 o más registros por confirmar");
    expect(tituloPorConfirmar(con(50, 0, 0))).toBe("50 o más registros por confirmar");
  });

  it("la orden que solo espera a su conductor se ve, pero no se cuenta", () => {
    const p = (...ordenes: object[]) => ({ ...NADA_POR_CONFIRMAR, ordenes }) as PorConfirmar;
    const espera = orden({ firme: true });
    expect(tituloPorConfirmar(p(espera))).toBe("Nada por confirmar");
    expect(detallePorConfirmar(p(espera))).toBe("");
    expect(tituloPorConfirmar(p(espera, orden()))).toBe("1 registro por confirmar");
    expect(detallePorConfirmar(p(espera, orden()))).toBe("1 orden");
    expect(detallePorConfirmar(p(orden(), orden({ firme: true, conductor_firmo: true })))).toBe(
      "2 órdenes"
    );
    // Si además hay una unidad por liberar, sí le toca.
    expect(detallePorConfirmar(p(orden({ firme: true, por_liberar: true })))).toBe("1 orden");
  });

  it("qué le toca al líder en la recepción", () => {
    expect(pasoDeRecepcion(orden())).toBe("firmar");
    expect(pasoDeRecepcion(orden({ conductor_firmo: true }))).toBe("firmar");
    expect(pasoDeRecepcion(orden({ firme: true }))).toBe("espera");
    expect(pasoDeRecepcion(orden({ firme: true, conductor_firmo: true }))).toBe("pasar");
    expect(pasoDeRecepcion(orden({ por_recibir: false, por_liberar: true }))).toBeNull();
  });

  it("las fatigas: primero quien no conduce, luego evaluación médica, al final los aptos", () => {
    const f = (resultado: "apto" | "no_conduce" | "evaluacion_medica", hora: number) => ({
      resultado,
      creado_en: `2026-12-31T${hora}:00:00Z`,
    });
    expect(
      ordenarFatigas([
        f("apto", 11),
        f("evaluacion_medica", 12),
        f("no_conduce", 14),
        f("no_conduce", 13),
      ]).map((x) => `${x.resultado} ${x.creado_en.slice(11, 13)}`)
    ).toEqual(["no_conduce 13", "no_conduce 14", "evaluacion_medica 12", "apto 11"]);
  });

  it("los checklists: primero la unidad no apta, luego con fallas; en cada grupo, el más antiguo", () => {
    const c = (id: number, resultado: string, hora: number) => ({
      id,
      resultado,
      creado_en: `2026-12-31T${hora}:00:00Z`,
    });
    expect(
      ordenarChecklists([
        c(1, "bien", 10),
        c(2, "observado", 12),
        c(3, "no_apta", 14),
        c(4, "observado", 11),
        c(5, "no_apta", 13),
      ]).map((x) => x.id)
    ).toEqual([5, 3, 4, 2, 1]);
  });

  it("quién no puede conducir hoy", () => {
    const a = { resultado: "no_conduce" as const, usuario_nombre: "Ana", creado_en: "" };
    const b = { resultado: "evaluacion_medica" as const, usuario_nombre: "Beto", creado_en: "" };
    expect(avisoDeAlertas([])).toBeNull();
    expect(avisoDeAlertas([a])).toBe("Ana no conduce hoy");
    expect(avisoDeAlertas([b])).toBe("Beto necesita evaluación médica");
    expect(avisoDeAlertas([a, b])).toBe("2 personas de tu equipo no pueden conducir hoy");
  });
});
