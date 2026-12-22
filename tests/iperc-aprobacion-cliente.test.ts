/** tests/iperc-aprobacion-cliente.test.ts
 *
 * Qué personas ven «Aprobar» y «Rechazar» en un IPERC (client/src/components/iperc/aprobacionIperc.ts).
 */
import { describe, it, expect } from "vitest";

import { puedeAprobarIperc } from "../client/src/components/iperc/aprobacionIperc";

const borrador = { estado: "borrador", usuario_id: "otro" };
const persona = (rol: string, id = "yo") => ({ id, rol });

describe("botones de aprobar el IPERC", () => {
  it("los dos líderes y SSOMA aprueban el de otra persona, aunque solo consulten", () => {
    for (const rol of ["leader_mina", "leader_mina2", "supervisor_ssoma"]) {
      expect(puedeAprobarIperc(persona(rol), borrador, false), rol).toBe(true);
    }
  });

  it("nunca el que redactaron ellos mismos", () => {
    for (const rol of ["leader_mina", "leader_mina2", "supervisor_ssoma"]) {
      expect(puedeAprobarIperc(persona(rol), { ...borrador, usuario_id: "yo" }, false), rol).toBe(
        false
      );
    }
  });

  it("el administrador aprueba si puede escribir", () => {
    expect(puedeAprobarIperc(persona("admin"), borrador, true)).toBe(true);
    expect(puedeAprobarIperc(persona("admin"), borrador, false)).toBe(false);
    expect(puedeAprobarIperc(persona("admin"), { ...borrador, usuario_id: "yo" }, true)).toBe(true);
  });

  it("solo un borrador se aprueba; los demás perfiles no", () => {
    expect(
      puedeAprobarIperc(persona("leader_mina"), { ...borrador, estado: "aprobado" }, false)
    ).toBe(false);
    for (const rol of ["operador", "lectura", "conductor_mina", "mecanico", "jefe_mantenimiento"]) {
      expect(puedeAprobarIperc(persona(rol), borrador, true), rol).toBe(false);
    }
    expect(puedeAprobarIperc(null, borrador, true)).toBe(false);
  });
});
