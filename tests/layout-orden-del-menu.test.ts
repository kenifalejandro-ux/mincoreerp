/** tests/layout-orden-del-menu.test.ts
 *
 * El orden de los módulos en el menú del ERP: los ecosistemas (hoy «Gestión de proveedores») van justo debajo de
 * «Bandeja», que se dibuja pegada al Dashboard (o primera si la persona no tiene Dashboard). El resto conserva su
 * orden.
 */
import { describe, it, expect } from "vitest";

import {
  arrancaEnMiJornada,
  conEcosistemasBajoBandeja,
  conMiJornadaPrimero,
} from "../client/src/components/layout/ordenDelMenu";

const m = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (lista: { id: string }[]) => lista.map((x) => x.id);
const ECO = ["proveedores"];

describe("conEcosistemasBajoBandeja", () => {
  it("con Dashboard, el ecosistema queda justo después (donde va la Bandeja)", () => {
    expect(
      ids(
        conEcosistemasBajoBandeja(
          m("dashboard", "repuestos", "combustible", "flota", "ordenes_trabajo", "proveedores"),
          ECO
        )
      )
    ).toEqual(["dashboard", "proveedores", "repuestos", "combustible", "flota", "ordenes_trabajo"]);
  });

  it("sin Dashboard, el ecosistema pasa a ser el primero (la Bandeja va antes de todos)", () => {
    expect(
      ids(conEcosistemasBajoBandeja(m("repuestos", "combustible", "proveedores"), ECO))
    ).toEqual(["proveedores", "repuestos", "combustible"]);
  });

  it("sin módulos de ecosistema, la lista queda igual", () => {
    const lista = m("dashboard", "repuestos", "combustible");
    expect(conEcosistemasBajoBandeja(lista, ECO)).toBe(lista);
    expect(conEcosistemasBajoBandeja(lista, [])).toBe(lista);
  });

  it("solo el ecosistema, o ya en su lugar, no cambia nada", () => {
    expect(ids(conEcosistemasBajoBandeja(m("proveedores"), ECO))).toEqual(["proveedores"]);
    expect(ids(conEcosistemasBajoBandeja(m("dashboard", "proveedores", "repuestos"), ECO))).toEqual(
      ["dashboard", "proveedores", "repuestos"]
    );
  });

  it("con varios ecosistemas van todos bajo la Bandeja, en el orden en que venían", () => {
    expect(
      ids(
        conEcosistemasBajoBandeja(
          m("dashboard", "repuestos", "mantenimiento", "combustible", "proveedores"),
          ["proveedores", "mantenimiento"]
        )
      )
    ).toEqual(["dashboard", "mantenimiento", "proveedores", "repuestos", "combustible"]);
  });

  it("no modifica la lista original y conserva los objetos", () => {
    const lista = [
      { id: "dashboard", x: 1 },
      { id: "repuestos", x: 2 },
      { id: "proveedores", x: 3 },
    ];
    const antes = JSON.stringify(lista);
    const r = conEcosistemasBajoBandeja(lista, ECO);
    expect(JSON.stringify(lista)).toBe(antes);
    expect(r[1]).toBe(lista[2]);
  });
});

describe("«Mi jornada» primero (#781)", () => {
  it("el conductor de mina ve «Mi jornada» (Checklists) antes que Tanquetas y lo demás", () => {
    expect(
      ids(conMiJornadaPrimero(m("combustible", "checklists", "ordenes_trabajo"), "conductor_mina"))
    ).toEqual(["checklists", "combustible", "ordenes_trabajo"]);
  });

  it("si ya va primero, o no tiene Checklists, la lista queda igual", () => {
    const primero = m("checklists", "combustible");
    expect(conMiJornadaPrimero(primero, "conductor_mina")).toBe(primero);
    const sin = m("combustible", "ordenes_trabajo");
    expect(conMiJornadaPrimero(sin, "conductor_mina")).toBe(sin);
  });

  it("los dos líderes de mina la ven antes que los ecosistemas y lo demás (#785)", () => {
    const lista = m("mantenimiento", "checklists", "iperc", "ordenes_trabajo");
    for (const rol of ["leader_mina", "leader_mina2"]) {
      expect(ids(conMiJornadaPrimero(lista, rol)), rol).toEqual([
        "checklists",
        "mantenimiento",
        "iperc",
        "ordenes_trabajo",
      ]);
    }
    const sin = m("mantenimiento", "iperc");
    expect(conMiJornadaPrimero(sin, "leader_mina")).toBe(sin);
  });

  it("los demás perfiles conservan su orden", () => {
    const lista = m("combustible", "checklists");
    for (const rol of ["admin", "operador", "supervisor_ssoma", undefined]) {
      expect(conMiJornadaPrimero(lista, rol)).toBe(lista);
    }
  });

  it("el conductor de ruta la ve primero solo si tiene Checklists (#811)", () => {
    expect(ids(conMiJornadaPrimero(m("combustible", "checklists"), "conductor_ruta"))).toEqual([
      "checklists",
      "combustible",
    ]);
    const sin = m("combustible");
    expect(conMiJornadaPrimero(sin, "conductor_ruta")).toBe(sin);
  });

  it("solo los conductores de mina y de ruta y los líderes de mina arrancan en «Mi jornada»", () => {
    for (const rol of ["conductor_mina", "conductor_ruta", "leader_mina", "leader_mina2"]) {
      expect(arrancaEnMiJornada(rol), rol).toBe(true);
    }
    for (const rol of ["admin", "grifero", "operario", "supervisor_ssoma", null, undefined]) {
      expect(arrancaEnMiJornada(rol)).toBe(false);
    }
  });
});
