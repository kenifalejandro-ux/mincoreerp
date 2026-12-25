// El IPERC del celular (#771), la parte sin pantalla: cuándo se puede enviar y qué se manda.
import { describe, it, expect } from "vitest";

import {
  cuerpoDelIperc,
  estadoDelIperc,
  faltanPorResponder,
  puedeEnviarIperc,
  type TareaParaLlenar,
} from "../client/src/components/iperc/ipercCelular";

const tarea: TareaParaLlenar = {
  id: 7,
  proceso_actividad: "Carguío y transporte",
  area_frente: "Cantera",
  items: [
    {
      id: 1,
      etapa_actividad: "Carguío",
      peligro: "Caída de rocas",
      riesgo: "Golpe",
      medidas_control: "Casco",
      ranking_inicial: 5,
      banda_inicial: "A",
      ranking_residual: 17,
      banda_residual: "B",
    },
    {
      id: 2,
      etapa_actividad: "Transporte",
      peligro: "Vía resbaladiza",
      riesgo: "Vuelco",
      medidas_control: "Velocidad",
      ranking_inicial: 14,
      banda_inicial: "M",
      ranking_residual: 24,
      banda_residual: "B",
    },
  ],
};

describe("puedeEnviarIperc", () => {
  it("solo con tarea, lugar y TODOS los peligros respondidos: sin huecos", () => {
    expect(puedeEnviarIperc(tarea, "Cantera", { 1: true, 2: true })).toBe(true);
    expect(puedeEnviarIperc(tarea, "Cantera", { 1: true })).toBe(false);
    expect(puedeEnviarIperc(tarea, "Cantera", { 1: true, 2: false })).toBe(false);
    expect(puedeEnviarIperc(tarea, "  ", { 1: true, 2: true })).toBe(false);
    expect(puedeEnviarIperc(null, "Cantera", {})).toBe(false);
    expect(puedeEnviarIperc({ ...tarea, items: [] }, "Cantera", {})).toBe(false);
  });

  it("cuenta los peligros que faltan", () => {
    expect(faltanPorResponder(tarea, {})).toBe(2);
    expect(faltanPorResponder(tarea, { 2: true })).toBe(1);
    expect(faltanPorResponder(tarea, { 1: true, 2: true })).toBe(0);
  });
});

describe("cuerpoDelIperc", () => {
  it("manda ids y respuestas, no los textos: el servidor copia los de la línea base", () => {
    const c = cuerpoDelIperc(
      tarea,
      " Cantera Norte ",
      { 1: true, 2: true },
      "uuid-1",
      "2026-12-24T12:00:00.000Z"
    );
    expect(c).toEqual({
      cliente_uuid: "uuid-1",
      origen: "celular",
      tipo: "continuo",
      area_frente: "Cantera Norte",
      linea_base_id: 7,
      iniciado_en: "2026-12-24T12:00:00.000Z",
      items: [
        { linea_base_item_id: 1, comprendido: true },
        { linea_base_item_id: 2, comprendido: true },
      ],
    });
  });

  it("un peligro sin marcar viaja como no comprendido (el servidor lo rechaza)", () => {
    const c = cuerpoDelIperc(tarea, "X", { 1: true }, "u", "2026-12-24T12:00:00.000Z");
    expect(c.items[1].comprendido).toBe(false);
  });
});

describe("estadoDelIperc", () => {
  it("firma pendiente, esperando aprobación, aprobado y rechazado", () => {
    expect(estadoDelIperc({ estado: "borrador", firmada_en: null }).texto).toBe("Falta tu firma");
    expect(estadoDelIperc({ estado: "borrador", firmada_en: "2026-12-24T12:00:00Z" }).texto).toBe(
      "Esperando aprobación"
    );
    expect(estadoDelIperc({ estado: "aprobado", firmada_en: "2026-12-24T12:00:00Z" })).toEqual({
      texto: "Aprobado",
      color: "g",
    });
    expect(estadoDelIperc({ estado: "rechazado", firmada_en: null }).color).toBe("r");
  });
});
