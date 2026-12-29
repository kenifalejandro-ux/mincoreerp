/** tests/turno-noche-jornada.test.ts
 *
 * El turno noche (#813): lo que se llenó al empezar el turno tiene que seguir contando pasada la medianoche.
 * Horas fijas, escritas en hora de Lima (UTC-5).
 */
import { describe, it, expect } from "vitest";

import { estadoDeLaFatiga } from "../client/src/components/jornada/fatigaDeLaJornada";
import {
  estadoDeLaJornada,
  type ChecklistDeLaJornada,
} from "../client/src/components/jornada/jornadaAcceso";
import * as celular from "../client/src/components/jornada/jornadaTurnos";
import { porEnviarDeHoy } from "../client/src/components/jornada/resumenDeJornada";
import * as servidor from "../src/server/shared/utils/jornadaTurnos";

const lima = (diaHora: string) => new Date(`${diaHora}:00-05:00`);

// El turno empieza el lunes por la tarde; se mira el celular ya el martes, en plena noche.
const FATIGA = lima("2026-12-28T17:40").toISOString();
const CHECKLIST = lima("2026-12-28T17:50").toISOString();
const MADRUGADA = lima("2026-12-29T00:30");

const checklist: ChecklistDeLaJornada = {
  id: 1,
  equipo_id: 10,
  placa_codigo: "T0J-829",
  activo_texto: null,
  resultado: "bien",
  salida: null,
  creado_en: CHECKLIST,
};

describe("turno noche: pasada la medianoche", () => {
  it("la fatiga hecha al empezar el turno sigue valiendo", () => {
    expect(estadoDeLaFatiga([{ resultado: "apto", creado_en: FATIGA }], MADRUGADA).resultado).toBe(
      "apto"
    );
  });

  it("el checklist del turno sigue contando: no se le pide otro", () => {
    expect(estadoDeLaJornada([checklist], MADRUGADA).texto).toBe("Apta: puede salir");
  });

  it("lo guardado sin señal antes de las 00:00 sigue apareciendo como pendiente de enviar", () => {
    const cola = [{ url: "/api/erp/checklists", metodo: "POST", creadoEn: Date.parse(CHECKLIST) }];
    expect(porEnviarDeHoy(cola, MADRUGADA).checklist).toBe(true);
  });
});

const TURNOS = [
  { nombre: "Día", inicio: "06:00", fin: "18:00" },
  { nombre: "Noche", inicio: "18:00", fin: "06:00" },
];
const enLima = (ms: number) => new Date(ms - 5 * 3_600_000).toISOString().slice(0, 16);

describe("hasta cuándo dura la jornada", () => {
  const fin = (inicio: string, turnos = TURNOS) =>
    enLima(servidor.finDeJornada(lima(inicio), turnos));

  it("sin turnos puestos, 16 horas desde el primer registro", () => {
    expect(fin("2026-12-28T17:40", [])).toBe("2026-12-29T09:40");
    expect(fin("2026-12-28T05:00", [])).toBe("2026-12-28T21:00");
  });

  it("con turnos, 3 horas después de que acaba el suyo", () => {
    // Llegó temprano a la noche, y en plena noche.
    expect(fin("2026-12-28T17:40")).toBe("2026-12-29T09:00");
    expect(fin("2026-12-29T00:30")).toBe("2026-12-29T09:00");
    // El de día: temprano y tarde (a las 14:00 sigue siendo su turno de día).
    expect(fin("2026-12-28T05:00")).toBe("2026-12-28T21:00");
    expect(fin("2026-12-28T14:00")).toBe("2026-12-28T21:00");
  });

  it("fuera de todo turno, 16 horas", () => {
    expect(fin("2026-12-28T20:00", [TURNOS[0]])).toBe("2026-12-29T12:00");
  });

  it("el primer registro del día siguiente abre una jornada nueva", () => {
    const grupos = servidor.agruparEnJornadas(
      ["2026-12-28T17:40", "2026-12-29T00:30", "2026-12-29T17:30"].map(lima),
      (m) => m,
      TURNOS
    );
    expect(grupos.map((g) => g.registros.length)).toEqual([2, 1]);
  });
});

describe("lo «de hoy» para quien vigila", () => {
  const desde = (ahora: string, turnos = TURNOS) =>
    enLima(servidor.vigenteDesde(lima(ahora), turnos));

  it("con un turno noche abierto, empieza en la tarde de ayer; cerrado, a las 00:00", () => {
    expect(desde("2026-12-29T00:30")).toBe("2026-12-28T16:00");
    expect(desde("2026-12-29T08:59")).toBe("2026-12-28T16:00");
    expect(desde("2026-12-29T09:00")).toBe("2026-12-29T00:00");
  });

  it("una empresa solo de día no cambia", () => {
    expect(desde("2026-12-29T07:00", [TURNOS[0]])).toBe("2026-12-29T00:00");
  });

  it("sin turnos puestos, solo antes de las 06:00 mira la tarde anterior", () => {
    expect(desde("2026-12-29T05:59", [])).toBe("2026-12-28T15:00");
    expect(desde("2026-12-29T06:00", [])).toBe("2026-12-29T00:00");
  });
});

describe("el celular decide igual que el servidor", () => {
  it("la misma respuesta cada media hora durante dos días, con y sin turnos", () => {
    for (const turnos of [[], TURNOS, [TURNOS[0]]]) {
      for (let i = 0; i < 96; i++) {
        const t = lima("2026-12-28T00:00").getTime() + i * 1_800_000;
        expect(celular.finDeJornada(t, turnos)).toBe(servidor.finDeJornada(t, turnos));
        expect(celular.vigenteDesde(t, turnos)).toBe(servidor.vigenteDesde(t, turnos));
      }
    }
  });
});
