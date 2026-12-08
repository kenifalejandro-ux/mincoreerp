/** tests/mantenimiento-indicadores-historial-cliente.test.ts
 *
 * M13 PR3: lo que la tarjeta «Cumplimiento del preventivo» dice sobre su historial. */
import { describe, it, expect } from "vitest";

import {
  notaDeCostos,
  notaDeHistorial,
  variacionDe,
} from "../client/src/components/mantenimiento/indicadoresMantenimiento";

describe("notaDeHistorial", () => {
  it("sin fotos lo dice y no promete barras", () => {
    expect(notaDeHistorial(0)).toBe("Aún sin historial: se guarda una foto cada noche.");
    expect(notaDeHistorial(-3)).toContain("Aún sin historial");
  });

  it("con fotos cuenta los días, en singular y plural, y aclara que el valor es el de hoy", () => {
    expect(notaDeHistorial(1)).toMatch(/^1 día de historial\. El valor es el de hoy/);
    expect(notaDeHistorial(12)).toMatch(/^12 días de historial\. El valor es el de hoy/);
  });
});

describe("variación del cumplimiento (más es mejor, en puntos)", () => {
  it("sube = mejora, baja = empeora, igual = sin cambio y sin foto de antes = nada", () => {
    expect(variacionDe(95, 85, true, "%")).toEqual({ texto: "+10 pts", mejora: true });
    expect(variacionDe(80, 85, true, "%")).toEqual({ texto: "−5 pts", mejora: false });
    expect(variacionDe(90, 90, true, "%")).toEqual({ texto: "Sin cambio", mejora: null });
    expect(variacionDe(90, null, true, "%")).toBeNull();
    expect(variacionDe(null, 90, true, "%")).toBeNull();
  });
});

describe("notaDeCostos (M14)", () => {
  const base = {
    ordenes: 1,
    total: 100,
    repuestos: 100,
    repuestos_sin_precio: 0,
    horas: 0,
    tarifa_hora: null,
    mano_de_obra: 0,
    servicios: 0,
    parcial: false,
    presupuesto: null,
    presupuesto_mensual: null,
    cumple: null,
    unidades_mas_caras: [],
  };

  it("completo no dice nada; si falta algo dice qué", () => {
    expect(notaDeCostos(base)).toBeNull();
    expect(notaDeCostos({ ...base, repuestos_sin_precio: 1 })).toBe(
      "Costo parcial: falta 1 repuesto sin precio."
    );
    expect(notaDeCostos({ ...base, repuestos_sin_precio: 3, mano_de_obra: null, horas: 2.5 })).toBe(
      "Costo parcial: falta 3 repuestos sin precio y la tarifa por hora (2.5 h sin valorizar)."
    );
  });
});
