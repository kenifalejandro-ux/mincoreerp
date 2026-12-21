/** Los perfiles de líder de mina (src/server/shared/utils/rolesDeLider.ts): hay dos, con los mismos permisos, y se
 *  nombran en un solo sitio. */
import { describe, it, expect } from "vitest";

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
