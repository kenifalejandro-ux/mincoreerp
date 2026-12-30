// «Qué se muestra» (#837), la parte sin pantalla: qué ve quien llena, qué va siempre y cuándo no se reutiliza lo anterior.
import { describe, it, expect } from "vitest";

import {
  DATOS_VACIOS,
  sePuedeCopiar,
  type TareaParaLlenar,
  type UltimoRegistro,
} from "../client/src/components/iperc/ipercCelular";
import {
  GRUPOS_QUE_SE_ELIGEN,
  conceptosQueSeMuestran,
  resumenDeLoQueSeMuestra,
} from "../client/src/components/iperc/queSeMuestra";
import { verificacionCompleta } from "./iperc-cabecera-fixture";

const [riesgos, epp] = GRUPOS_QUE_SE_ELIGEN;
const menos = (g: typeof riesgos, ...quedan: string[]) =>
  g.conceptos.map((c) => c.id).filter((id) => !quedan.includes(id));

describe("lo que ve quien llena", () => {
  it("si SSOMA no eligió nada, se muestra todo", () => {
    expect(conceptosQueSeMuestran(riesgos, undefined)).toHaveLength(16);
    expect(conceptosQueSeMuestran(epp, {})).toHaveLength(15);
    expect(resumenDeLoQueSeMuestra({})).toBe("Todo");
  });

  it("solo salen los elegidos, en el orden del formato", () => {
    const ocultos = {
      riesgos_criticos: menos(riesgos, "rayos", "equipos_moviles_pesados"),
      epp: menos(epp, "casco"),
    };
    expect(conceptosQueSeMuestran(riesgos, ocultos).map((c) => c.id)).toEqual([
      "equipos_moviles_pesados",
      "rayos",
    ]);
    expect(resumenDeLoQueSeMuestra(ocultos)).toBe("2 riesgos · 1 EPP");
  });

  it("un EPP que después pasa a frenar la salida vuelve a mostrarse solo", () => {
    const ocultos = { epp: menos(epp, "casco") };
    const ids = conceptosQueSeMuestran(epp, ocultos, { "epp.guantes": "no_sale" }).map((c) => c.id);
    expect(ids).toEqual(["casco", "guantes"]);
  });
});

describe("«Como la última vez» después de cambiar lo que se muestra", () => {
  const tarea = (ocultos_en: string | null): TareaParaLlenar => ({
    id: 7,
    proceso_actividad: "Transporte",
    area_frente: null,
    items: [],
    usar_ultima: true,
    ocultos_en,
  });
  const ultimo: UltimoRegistro = {
    lineaBaseId: 7,
    fecha: "2026-12-30T12:00:00.000Z",
    sirve: true,
    datos: { ...DATOS_VACIOS, lugar: "Norte", clasificacion: "rutinaria", requierePetar: false },
    verificacion: verificacionCompleta(false),
    otros: {},
  };

  it("lo llenado antes del cambio no se copia; lo de después sí", () => {
    expect(sePuedeCopiar(ultimo, tarea(null))).toBe(true);
    expect(sePuedeCopiar(ultimo, tarea("2026-12-30T13:00:00.000Z"))).toBe(false);
    expect(sePuedeCopiar(ultimo, tarea("2026-12-30T11:00:00.000Z"))).toBe(true);
  });
});
