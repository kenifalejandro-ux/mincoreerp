/** tests/mantenimiento-personal-turnos-cliente.test.ts
 *
 * Qué personas se muestran al asignar turnos (client/src/components/mantenimiento/personalYTurnos.ts): por
 * defecto el personal del flujo de mina; «ver todo» abre la lista completa; y los conteos de lo que falta.
 */
import { describe, it, expect } from "vitest";

import {
  ROLES_CON_TURNO_POR_DEFECTO,
  personalAMostrar,
  personasOcultas,
  sinTurno,
} from "../client/src/components/mantenimiento/personalYTurnos";

const gente = [
  { id: "1", rol: "conductor_mina", turno_id: 1 },
  { id: "2", rol: "leader_mina", turno_id: null },
  { id: "3", rol: "grifero", turno_id: null },
  { id: "4", rol: "operador", turno_id: 2 },
];

describe("personal al que se le asigna turno", () => {
  it("por defecto solo los conductores y líderes de mina", () => {
    expect(ROLES_CON_TURNO_POR_DEFECTO).toEqual(["conductor_mina", "leader_mina", "leader_mina2"]);
    expect(personalAMostrar(gente, false).map((p) => p.id)).toEqual(["1", "2"]);
  });

  it("«ver todo» trae a todos y no cambia el orden", () => {
    expect(personalAMostrar(gente, true).map((p) => p.id)).toEqual(["1", "2", "3", "4"]);
  });

  it("no modifica la lista que recibe", () => {
    const copia = JSON.parse(JSON.stringify(gente));
    personalAMostrar(gente, true);
    personalAMostrar(gente, false);
    expect(gente).toEqual(copia);
  });

  it("cuenta las personas ocultas por defecto", () => {
    expect(personasOcultas(gente)).toBe(2);
    expect(personasOcultas([])).toBe(0);
  });

  it("cuenta las que no tienen turno", () => {
    expect(sinTurno(gente)).toBe(2);
    expect(sinTurno(personalAMostrar(gente, false))).toBe(1);
    expect(sinTurno([])).toBe(0);
  });
});
