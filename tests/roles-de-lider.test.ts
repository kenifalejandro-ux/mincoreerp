/** Los perfiles de líder de mina (src/server/shared/utils/rolesDeLider.ts): hay dos, con los mismos permisos, y se
 *  nombran en un solo sitio. */
import { describe, it, expect } from "vitest";

import { puedeLiberar } from "../client/src/components/ordenes_trabajo/liberacion";
import { gruposDelMenu } from "../client/src/components/mantenimiento/menuMantenimiento";
import {
  ROLES_DE_LIDER as ROLES_DE_LIDER_CLIENTE,
  esLider as esLiderCliente,
} from "../client/src/modules/rolesDeLider";
import { tieneUnidades } from "../client/src/modules/tieneModulo";
import {
  ROLES_DE_LIDER,
  ROLES_DE_LIDER_SQL,
  esLider,
} from "../src/server/shared/utils/rolesDeLider";

describe("roles de líder", () => {
  it("son leader_mina y leader_mina2", () => {
    expect([...ROLES_DE_LIDER]).toEqual(["leader_mina", "leader_mina2"]);
  });

  it("esLider acepta los dos y rechaza a los demás perfiles", () => {
    expect(esLider("leader_mina")).toBe(true);
    expect(esLider("leader_mina2")).toBe(true);
    for (const rol of [
      "conductor_mina",
      "supervisor_ssoma",
      "jefe_mantenimiento",
      "admin",
      "lider",
      "",
      undefined,
      null,
    ]) {
      expect(esLider(rol), String(rol)).toBe(false);
    }
  });

  it("la lista para SQL trae cada rol entre comillas", () => {
    expect(ROLES_DE_LIDER_SQL).toBe("'leader_mina', 'leader_mina2'");
  });
});

describe("roles de líder en el cliente", () => {
  it("la lista del cliente es la misma que la del servidor", () => {
    expect([...ROLES_DE_LIDER_CLIENTE]).toEqual([...ROLES_DE_LIDER]);
    expect(esLiderCliente("leader_mina2")).toBe(true);
    expect(esLiderCliente("conductor_mina")).toBe(false);
    expect(esLiderCliente(undefined)).toBe(false);
  });

  it("los dos líderes liberan unidades; el conductor no", () => {
    expect(puedeLiberar({ rol: "leader_mina" })).toBe(true);
    expect(puedeLiberar({ rol: "leader_mina2" })).toBe(true);
    expect(puedeLiberar({ rol: "admin" })).toBe(true);
    expect(puedeLiberar({ rol: "conductor_mina" })).toBe(false);
  });

  it("los dos eligen la unidad al llenar el checklist, sin Flota ni Mantenimiento", () => {
    expect(tieneUnidades({ modulosPermitidos: [], rol: "leader_mina" })).toBe(true);
    expect(tieneUnidades({ modulosPermitidos: [], rol: "leader_mina2" })).toBe(true);
  });

  it("en Mantenimiento los dos líderes ven el Centro, Checklists y Jornadas de su equipo, e Indicadores", () => {
    const ids = (rol: string) =>
      gruposDelMenu({ modulosPermitidos: ["mantenimiento", "checklists"], rol }).flatMap((g) =>
        g.entradas.map((e) => e.id)
      );
    expect(ids("leader_mina2")).toEqual(ids("leader_mina"));
    expect(ids("leader_mina2").sort()).toEqual(["centro", "checklists", "indicadores", "jornadas"]);
  });
});
