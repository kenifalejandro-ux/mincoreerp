/** tests/mantenimiento-kit-cliente.test.ts
 *
 * Cierre de M10 PR2: la lógica del kit de repuestos del plan, sin pantalla (kitDelPlan.ts y la parte del kit de
 * planesFormulario.ts). Lo básico; los ataques los agrega QA.
 */
import { describe, expect, it } from "vitest";

import {
  agregarAlKit,
  cuerpoDelKit,
  estadoDelItem,
  kitDelServicio,
  lineasDelKit,
  MAX_REPUESTOS_DEL_KIT,
  problemaDelKit,
  type LineaDeKit,
} from "../client/src/components/mantenimiento/kitDelPlan";
import {
  cuerpoDelPlan,
  formularioDelPlan,
  problemaDelPlan,
} from "../client/src/components/mantenimiento/planesFormulario";
import type {
  ItemDelKit,
  PlanPreventivo,
} from "../client/src/components/mantenimiento/planesPreventivo";

const item = (codigo: string, cantidad: number, stock: number | null): ItemDelKit => ({
  codigo,
  cantidad,
  repuesto: stock === null ? null : { id: 1, nombre: `Repuesto ${codigo}`, stock, precio: 10 },
});

const plan = (): PlanPreventivo => ({
  id: 1,
  tipo_equipo: "Volquete",
  medida: "horometro",
  intervalo: 250,
  aviso_antes: 25,
  ciclo: [1, 2, 1, 3],
  niveles: {
    "1": { tareas: ["Aceite"], repuestos: ["Filtro (texto)"], kit: [item("A", 2, 5)] },
    "2": { tareas: ["Frenos"], repuestos: [], kit: [item("A", 1, 5), item("B", 1, 0)] },
    "3": { tareas: ["Correa"], repuestos: [] },
  },
  version: 3,
  equipos: 2,
});

describe("kit del plan · líneas del formulario", () => {
  it("abre con lo que tiene el plan: código, cantidad como texto, nombre y stock", () => {
    expect(lineasDelKit(plan().niveles["1"])).toEqual([
      { codigo: "A", cantidad: "2", nombre: "Repuesto A", stock: 5 },
    ]);
    expect(lineasDelKit(plan().niveles["3"])).toEqual([]);
    expect(lineasDelKit(undefined)).toEqual([]);
  });

  it("un repuesto que ya no está en el catálogo abre sin nombre ni stock", () => {
    expect(lineasDelKit({ tareas: ["x"], repuestos: [], kit: [item("Z", 1, null)] })).toEqual([
      { codigo: "Z", cantidad: "1", nombre: null, stock: null },
    ]);
  });

  it("agregar del catálogo pone cantidad 1 y no repite un código", () => {
    const catalogo = { id: 9, codigo: "N", nombre: "Nuevo", stock: 4, precio: 1 };
    const una = agregarAlKit([], catalogo);
    expect(una).toEqual([{ codigo: "N", cantidad: "1", nombre: "Nuevo", stock: 4 }]);
    expect(agregarAlKit(una, catalogo)).toBe(una);
  });

  it("valida la cantidad (entero de 1 a 100000) y el tope de repuestos", () => {
    const l = (cantidad: string): LineaDeKit[] => [
      { codigo: "A", cantidad, nombre: null, stock: null },
    ];
    expect(problemaDelKit(l("2"), 1)).toBeNull();
    expect(problemaDelKit(l(" 7 "), 1)).toBeNull();
    for (const mala of ["", "0", "-1", "1.5", "dos", "100001", "1e3"]) {
      expect(problemaDelKit(l(mala), 2), mala).toContain("MP2");
    }
    const muchos = Array.from({ length: MAX_REPUESTOS_DEL_KIT + 1 }, (_, i) => ({
      codigo: `C${i}`,
      cantidad: "1",
      nombre: null,
      stock: null,
    }));
    expect(problemaDelKit(muchos, 1)).toContain(String(MAX_REPUESTOS_DEL_KIT));
  });

  it("lo que se envía son solo código y cantidad numérica", () => {
    expect(cuerpoDelKit([{ codigo: "A", cantidad: " 3 ", nombre: "x", stock: 9 }])).toEqual([
      { codigo: "A", cantidad: 3 },
    ]);
  });
});

describe("kit del plan · el servicio lleva el kit hasta su nivel", () => {
  it("el MP1 lleva el suyo; el MP2 suma el del MP1; el MP3 suma todos", () => {
    const p = plan();
    expect(kitDelServicio(p, 1).map((i) => [i.codigo, i.cantidad])).toEqual([["A", 2]]);
    expect(kitDelServicio(p, 2).map((i) => [i.codigo, i.cantidad])).toEqual([
      ["A", 3],
      ["B", 1],
    ]);
    expect(kitDelServicio(p, 3)).toHaveLength(2);
  });

  it("no cambia el plan que recibe", () => {
    const p = plan();
    kitDelServicio(p, 2);
    expect(p.niveles["1"]!.kit![0].cantidad).toBe(2);
  });
});

describe("kit del plan · cómo se ve el stock", () => {
  it("alcanza, no alcanza, ya no está en el catálogo y sin Almacén", () => {
    expect(estadoDelItem(item("A", 2, 5), true)).toEqual({ texto: "Hay 5", falta: false });
    expect(estadoDelItem(item("A", 2, 2), true).falta).toBe(false);
    expect(estadoDelItem(item("A", 3, 2), true)).toEqual({
      texto: "Hay 2, se necesitan 3",
      falta: true,
    });
    expect(estadoDelItem(item("A", 1, null), true)).toEqual({
      texto: "Ya no está en el catálogo",
      falta: true,
    });
    expect(estadoDelItem(item("A", 1, null), false).falta).toBe(false);
  });
});

describe("formulario del plan · el kit viaja solo con Almacén", () => {
  it("con Almacén envía el kit de cada nivel (también vacío, para poder quitarlo todo)", () => {
    const f = formularioDelPlan(plan());
    const cuerpo = cuerpoDelPlan(f, true);
    expect(cuerpo.niveles["1"]).toMatchObject({ kit: [{ codigo: "A", cantidad: 2 }] });
    expect(cuerpo.niveles["3"]).toMatchObject({ kit: [] });
    f.niveles[1].kit = [];
    expect(cuerpoDelPlan(f, true).niveles["1"]).toMatchObject({ kit: [] });
  });

  it("sin Almacén no envía `kit`: el servidor conserva el que había", () => {
    const cuerpo = cuerpoDelPlan(formularioDelPlan(plan()), false);
    for (const n of Object.values(cuerpo.niveles)) expect("kit" in n).toBe(false);
  });

  it("sin Almacén no se valida el kit; con Almacén, sí", () => {
    const f = formularioDelPlan(plan());
    f.niveles[1].kit[0].cantidad = "0";
    expect(problemaDelPlan(f, true, false)).toBeNull();
    expect(problemaDelPlan(f, true, true)).toContain("MP1");
  });

  it("el kit de un nivel fuera del ciclo no se valida ni se envía", () => {
    const f = formularioDelPlan(plan());
    f.ciclo = [1];
    f.niveles[2].kit[0].cantidad = "0";
    expect(problemaDelPlan(f, true, true)).toBeNull();
    expect(Object.keys(cuerpoDelPlan(f, true).niveles)).toEqual(["1"]);
  });
});
