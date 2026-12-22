/** tests/reparto-de-unidades-cliente.test.ts
 *
 * «Unidades y líderes» (#740), la parte sin pantalla: filtrar la lista, los motivos sugeridos y el aviso de un traspaso
 * (client/src/components/mantenimiento/repartoDeUnidades.ts).
 */
import { describe, it, expect } from "vitest";

import type { UnidadDelReparto } from "../client/src/components/mantenimiento/mantenimientoApi";
import {
  areasDelReparto,
  filtrarUnidades,
  FILTROS_INICIALES,
  MOTIVOS_POR_DEFECTO,
  motivosSugeridos,
  resumenDelTraspaso,
  SIN_AREA,
} from "../client/src/components/mantenimiento/repartoDeUnidades";

const unidad = (id: number, extra: Partial<UnidadDelReparto> = {}): UnidadDelReparto => ({
  id,
  placa_codigo: `PLC-${id}`,
  tipo: "Volquete",
  marca: null,
  modelo: null,
  conductor: null,
  area: null,
  lider_id: null,
  por_area: [],
  ...extra,
});

const lista = [
  unidad(1, { conductor: "Pérez Soto", area: "Personal mina", lider_id: "l1" }),
  unidad(2, { tipo: "Camioneta", marca: "Toyota", area: "Personal mina" }),
  unidad(3, { area: "Cantera", lider_id: "l2" }),
  unidad(4),
];

describe("filtrar las unidades del reparto", () => {
  it("sin filtros trae todas", () => {
    expect(filtrarUnidades(lista, FILTROS_INICIALES).map((u) => u.id)).toEqual([1, 2, 3, 4]);
  });

  it("busca por placa, tipo, marca, conductor y área sin mirar mayúsculas", () => {
    const ids = (texto: string) =>
      filtrarUnidades(lista, { ...FILTROS_INICIALES, texto }).map((u) => u.id);
    expect(ids("plc-3")).toEqual([3]);
    expect(ids("camioneta")).toEqual([2]);
    expect(ids("TOYOTA")).toEqual([2]);
    expect(ids("pérez")).toEqual([1]);
    expect(ids("cantera")).toEqual([3]);
    expect(ids("nada")).toEqual([]);
  });

  it("por área, sin área y solo las que no tienen líder", () => {
    expect(
      filtrarUnidades(lista, { ...FILTROS_INICIALES, area: "Personal mina" }).map((u) => u.id)
    ).toEqual([1, 2]);
    expect(
      filtrarUnidades(lista, { ...FILTROS_INICIALES, area: SIN_AREA }).map((u) => u.id)
    ).toEqual([4]);
    expect(
      filtrarUnidades(lista, { ...FILTROS_INICIALES, soloSinLider: true }).map((u) => u.id)
    ).toEqual([2, 4]);
  });

  it("las áreas que ofrece el filtro salen ordenadas y avisa si hay unidades sin área", () => {
    expect(areasDelReparto(lista)).toEqual({
      nombres: ["Cantera", "Personal mina"],
      haySinArea: true,
    });
    expect(areasDelReparto([unidad(9, { area: "Taller" })])).toEqual({
      nombres: ["Taller"],
      haySinArea: false,
    });
  });
});

describe("motivos y avisos", () => {
  it("sugiere primero los que la empresa ya usó, y luego los de siempre, sin repetir", () => {
    const m = motivosSugeridos(["Falla del líder", "  vacaciones "]);
    expect(m.slice(0, 2)).toEqual(["Falla del líder", "vacaciones"]);
    expect(m.filter((x) => x.toLowerCase() === "vacaciones")).toHaveLength(1);
    for (const base of MOTIVOS_POR_DEFECTO) {
      expect(m.map((x) => x.toLowerCase())).toContain(base.toLowerCase());
    }
    expect(motivosSugeridos([])).toEqual([...MOTIVOS_POR_DEFECTO]);
  });

  it("cuenta lo que pasó en un traspaso", () => {
    expect(resumenDelTraspaso({ movidas: [1], sinCambio: [] })).toBe("Pasó 1 unidad.");
    expect(resumenDelTraspaso({ movidas: [1, 2, 3], sinCambio: [] })).toBe("Pasaron 3 unidades.");
    expect(resumenDelTraspaso({ movidas: [1, 2], sinCambio: [3] })).toBe(
      "Pasaron 2 unidades. 1 ya estaba así."
    );
    expect(resumenDelTraspaso({ movidas: [], sinCambio: [1, 2] })).toBe(
      "No cambió nada: ya estaban así."
    );
  });
});
