/** tests/mantenimiento-costos-orden-cliente.test.ts
 *
 * M14, PR 3: el costo total de una orden (repuestos + mano de obra + servicios) y cómo se lee lo que se escribe en
 * los formularios de horas y servicios. */
import { describe, it, expect } from "vitest";

import {
  costoTotal,
  fechaCorta,
  hoyEnLima,
  leerHoras,
  leerMontoDeServicio,
  manoDeObra,
  textoDelTotal,
  totalDeHoras,
  totalDeServicios,
} from "../client/src/components/mantenimiento/costosDeOrden";

const rep = (precio_unitario: number | null, cantidad = 1, estado = "anotado" as const) => ({
  precio_unitario,
  cantidad,
  estado,
});
const h = (horas: number) => ({ horas });
const s = (monto: number) => ({ monto });

describe("costoTotal", () => {
  it("sin nada anotado no hay costo (null, no un cero que parezca gratis)", () => {
    expect(costoTotal([], { horas: [], servicios: [], tarifa_hora: 40 })).toBeNull();
    expect(
      costoTotal([{ ...rep(10), estado: "anulado" }], { horas: [], servicios: [], tarifa_hora: 40 })
    ).toBeNull();
  });

  it("suma repuestos, horas × tarifa y servicios, sin errores de redondeo", () => {
    const c = costoTotal([rep(0.1, 3), rep(25.5, 2)], {
      horas: [h(1.5), h(2.25)],
      servicios: [s(0.1), s(0.2), s(850)],
      tarifa_hora: 40,
    })!;
    expect(c).toEqual({
      total: 51.3 + 150 + 850.3,
      repuestos: 51.3,
      mano_de_obra: 150,
      servicios: 850.3,
      falta: [],
    });
    expect(textoDelTotal(c)).toBe("Costo total: S/ 1,051.60");
  });

  it("sin tarifa la mano de obra queda sin valorizar y el total es parcial", () => {
    const c = costoTotal([rep(null), rep(null), rep(100)], {
      horas: [h(3)],
      servicios: [],
      tarifa_hora: null,
    })!;
    expect(c.mano_de_obra).toBeNull();
    expect(c.total).toBe(100);
    expect(c.falta).toEqual(["2 repuestos sin precio", "la tarifa por hora"]);
    expect(textoDelTotal(c)).toBe(
      "Costo parcial: S/ 100.00 (falta 2 repuestos sin precio y la tarifa por hora)"
    );
  });

  it("sin horas no hace falta tarifa; una tarifa de 0 sí vale", () => {
    expect(costoTotal([], { horas: [], servicios: [s(10)], tarifa_hora: null })!.falta).toEqual([]);
    expect(manoDeObra([h(5)], 0)).toBe(0);
    expect(manoDeObra([], null)).toBe(0);
    // 1.333 h se guarda como 1.33 (como el servidor): 1.34 h × 33.33 = 44.66.
    expect(manoDeObra([h(1.333), h(0.01)], 33.33)).toBe(44.66);
  });

  it("los totales parciales se suman en céntimos", () => {
    expect(totalDeHoras([h(0.1), h(0.2)])).toBe(0.3);
    expect(totalDeServicios([s(0.1), s(0.2)])).toBe(0.3);
  });
});

describe("lo que se escribe", () => {
  it("las horas: coma o punto, más de 0 y hasta 24 con 2 decimales", () => {
    expect(leerHoras("3,5")).toEqual({ valor: 3.5 });
    expect(leerHoras(" 24 ")).toEqual({ valor: 24 });
    expect(leerHoras("0.25")).toEqual({ valor: 0.25 });
    for (const malo of ["0", "24.01", "-1", "abc", "1.234", "", "1e1"]) {
      expect(leerHoras(malo), malo).toHaveProperty("error");
    }
  });

  it("el monto: soles con coma de miles o decimal y «S/» delante", () => {
    expect(leerMontoDeServicio("850")).toEqual({ valor: 850 });
    expect(leerMontoDeServicio("1,250.50")).toEqual({ valor: 1250.5 });
    expect(leerMontoDeServicio("850,5")).toEqual({ valor: 850.5 });
    expect(leerMontoDeServicio("S/ 300")).toEqual({ valor: 300 });
    expect(leerMontoDeServicio("0")).toEqual({ valor: 0 });
    for (const malo of ["", "-5", "abc", "1.234", "10000000000"]) {
      expect(leerMontoDeServicio(malo), malo).toHaveProperty("error");
    }
  });

  it("las fechas: hoy en Lima y dd/mm/aaaa sin pasar por la zona del navegador", () => {
    // 2026-12-09 03:00 UTC = 2026-12-08 22:00 en Lima.
    expect(hoyEnLima(new Date("2026-12-09T03:00:00Z"))).toBe("2026-12-08");
    expect(fechaCorta("2026-12-08")).toBe("08/12/2026");
  });
});
