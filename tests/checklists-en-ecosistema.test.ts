import { describe, expect, it } from "vitest";

import { checklistsSoloEnEcosistema } from "../client/src/components/mantenimiento/mantenimientoAcceso";

const con = ["mantenimiento", "checklists"];

describe("M15: Checklists solo dentro de Gestión de mantenimiento", () => {
  it("al administrador y a Lectura que entran al ecosistema no se les repite en el menú", () => {
    for (const rol of ["admin", "lectura"]) {
      expect(checklistsSoloEnEcosistema({ rol, modulosPermitidos: con })).toBe(true);
    }
  });

  it("sin Gestión de mantenimiento, o en los demás perfiles, se queda en el menú", () => {
    expect(checklistsSoloEnEcosistema({ rol: "admin", modulosPermitidos: ["checklists"] })).toBe(
      false
    );
    for (const rol of ["operador", "conductor_mina", "leader_mina", "mecanico"]) {
      expect(checklistsSoloEnEcosistema({ rol, modulosPermitidos: con })).toBe(false);
    }
    expect(checklistsSoloEnEcosistema(null)).toBe(false);
  });
});
