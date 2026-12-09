/** tests/mantenimiento-alcance-lideres-cliente.test.ts
 *
 * La lógica del panel «Líderes y su alcance» (client/src/components/mantenimiento/alcanceDeLideres.ts): qué se
 * puede elegir para cada tipo de regla, cómo se resume lo que el líder alcanza y cuándo hay cambios sin guardar.
 */
import { describe, it, expect } from "vitest";

import {
  claveDeRegla,
  hayCambios,
  opcionesDe,
  resumenDeAlcance,
  type Catalogo,
} from "../client/src/components/mantenimiento/alcanceDeLideres";

const catalogo: Catalogo = {
  personas: [
    { id: "lider", nombre: "Líder Uno" },
    { id: "c1", nombre: "Conductor Uno" },
    { id: "c2", nombre: "Conductor Dos" },
  ],
  turnos: [
    { id: 1, nombre: "Turno A" },
    { id: 2, nombre: "Turno B" },
  ],
  equipos: [{ id: 10, placa_codigo: "VOL-001" }],
  areas: [{ id: 5, nombre: "Mina" }],
};

describe("alcance de los líderes (pantalla)", () => {
  it("las personas no incluyen al propio líder", () => {
    const o = opcionesDe("persona", catalogo, "lider", []);
    expect(o.map((x) => x.id)).toEqual(["c1", "c2"]);
  });

  it("lo ya elegido no se ofrece otra vez, y cada tipo ofrece lo suyo", () => {
    const reglas = [{ tipo: "turno" as const, id: 1, etiqueta: "Turno A" }];
    expect(opcionesDe("turno", catalogo, "lider", reglas).map((x) => x.id)).toEqual([2]);
    expect(opcionesDe("unidad", catalogo, "lider", reglas)).toEqual([
      { id: 10, etiqueta: "VOL-001" },
    ]);
    expect(opcionesDe("area", catalogo, "lider", reglas)).toEqual([{ id: 5, etiqueta: "Mina" }]);
  });

  it("un turno 1 y una persona con id 1 no se confunden (la clave lleva el tipo)", () => {
    expect(claveDeRegla({ tipo: "turno", id: 1 })).not.toBe(claveDeRegla({ tipo: "area", id: 1 }));
  });

  it("resume lo que alcanza, con singular y plural", () => {
    expect(resumenDeAlcance(0, 0)).toBe("Todavía no lidera a nadie");
    expect(resumenDeAlcance(1, 1)).toBe("1 persona y 1 unidad");
    expect(resumenDeAlcance(9, 0)).toBe("9 personas y 0 unidades");
  });

  it("detecta cambios sin guardar sin importar el orden", () => {
    const a = { tipo: "turno" as const, id: 1, etiqueta: "A" };
    const b = { tipo: "area" as const, id: 5, etiqueta: "Mina" };
    expect(hayCambios([a, b], [b, a])).toBe(false);
    expect(hayCambios([a], [a, b])).toBe(true);
    expect(hayCambios([a], [b])).toBe(true);
  });
});
