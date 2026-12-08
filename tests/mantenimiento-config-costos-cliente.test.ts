/** tests/mantenimiento-config-costos-cliente.test.ts
 *
 * M14, PR 2: cómo la pantalla de Configuración lee lo que se escribe en la tarifa y el presupuesto. */
import { describe, it, expect } from "vitest";

import {
  COSTOS,
  leerMonto,
  textoDeMonto,
} from "../client/src/components/mantenimiento/configMantenimiento";

const tarifa = COSTOS.find((c) => c.clave === "tarifa_hora")!;
const presupuesto = COSTOS.find((c) => c.clave === "presupuesto_mensual")!;

describe("leerMonto", () => {
  it("vacío es «sin definir» (null), no cero", () => {
    expect(leerMonto("", tarifa)).toEqual({ valor: null });
    expect(leerMonto("   ", tarifa)).toEqual({ valor: null });
    expect(leerMonto("S/ ", tarifa)).toEqual({ valor: null });
  });

  it("lee soles con punto o coma decimal, comas de miles y el «S/» delante", () => {
    expect(leerMonto("45", tarifa)).toEqual({ valor: 45 });
    expect(leerMonto("45.5", tarifa)).toEqual({ valor: 45.5 });
    expect(leerMonto("45,50", tarifa)).toEqual({ valor: 45.5 });
    expect(leerMonto("S/ 38.90", tarifa)).toEqual({ valor: 38.9 });
    expect(leerMonto("25,000", presupuesto)).toEqual({ valor: 25000 });
    expect(leerMonto("1,250,000.75", presupuesto)).toEqual({ valor: 1250000.75 });
    expect(leerMonto("0", tarifa)).toEqual({ valor: 0 });
  });

  it("rechaza negativos, letras, más de 2 decimales y lo que pasa el tope", () => {
    for (const malo of ["-5", "abc", "12.345", "1.2.3", "1e3", "99999999.999", "100000000"]) {
      expect(leerMonto(malo, tarifa), malo).toHaveProperty("error");
    }
    expect(leerMonto("1000000000000", presupuesto)).toHaveProperty("error");
    expect(leerMonto("-5", tarifa)).toEqual({
      error:
        "Tarifa por hora de taller: escribe un monto en soles (hasta 2 decimales), o déjalo vacío.",
    });
  });
});

describe("textoDeMonto", () => {
  it("muestra 2 decimales y nada si no hay valor", () => {
    expect(textoDeMonto(null)).toBe("");
    expect(textoDeMonto(45.5)).toBe("45.50");
    expect(textoDeMonto(25000)).toBe("25000.00");
  });
});
