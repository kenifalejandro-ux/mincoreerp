/** tests/mantenimiento-indicadores-historial-cliente.test.ts
 *
 * M13 PR3: lo que la tarjeta «Cumplimiento del preventivo» dice sobre su historial. */
import { describe, it, expect } from "vitest";

import {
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
