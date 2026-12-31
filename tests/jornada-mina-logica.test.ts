/** tests/jornada-mina-logica.test.ts
 *
 * La lógica de «Mi jornada» y del checklist por pasos del celular de mina, sin pantalla (client/src/components/jornada):
 * quién entra por «Mi jornada», cómo está la jornada según el último checklist de hoy (con el día en hora de Lima),
 * y cuándo se puede pasar al paso siguiente del formulario.
 */
import { describe, it, expect } from "vitest";

import {
  areaDeLaUnidad,
  formatoParaArea,
  hayFormatosPorArea,
} from "../client/src/components/checklists/formatos";
import {
  decisionDeSalida,
  deHoy,
  diaEnLima,
  estadoDeLaJornada,
  etiquetaDeEntrada,
  unidadCambiada,
  unidadDe,
  usaMiJornada,
  type ChecklistDeLaJornada,
} from "../client/src/components/jornada/jornadaAcceso";
import {
  consecuenciaDeEnviar,
  criticasSinFoto,
  criticasSinResponder,
  resumenDeFallas,
  respuestaDe,
  turnoSegunLaHora,
  type PreguntaDelFormato,
  type RespuestasPorPregunta,
} from "../client/src/components/jornada/pasosDelChecklist";

// Un mediodía de Lima (UTC-5): las 17:00 UTC.
const AHORA = new Date("2026-12-18T17:00:00Z");

const checklist = (extra: Partial<ChecklistDeLaJornada>): ChecklistDeLaJornada => ({
  id: 1,
  equipo_id: 10,
  placa_codigo: "T0J-829",
  activo_texto: null,
  resultado: "bien",
  salida: null,
  creado_en: "2026-12-18T15:00:00Z",
  ...extra,
});

describe("la decisión de la salida", () => {
  it("dice quién, cuándo y por qué; sin decisión no dice nada", () => {
    expect(decisionDeSalida(undefined)).toBeNull();
    expect(decisionDeSalida(checklist({ salida: "pendiente" }))).toBeNull();
    const datos = {
      salida_por_nombre: "Líder Uno",
      salida_en: "2026-12-18T15:30:00Z",
      salida_motivo: " Falta el espejo ",
    };
    expect(decisionDeSalida(checklist({ salida: "rechazada", ...datos }))).toEqual({
      autorizada: false,
      titulo: "No autorizaron la salida de T0J-829",
      por: "Líder Uno",
      en: datos.salida_en,
      motivo: "Falta el espejo",
    });
    expect(decisionDeSalida(checklist({ salida: "autorizada", salida_motivo: "" }))).toEqual({
      autorizada: true,
      titulo: "Autorizaron la salida de T0J-829",
      por: null,
      en: null,
      motivo: null,
    });
  });
});

describe("quién entra por «Mi jornada»", () => {
  it("los conductores (mina y ruta) y el líder de mina", () => {
    expect(usaMiJornada("conductor_mina")).toBe(true);
    expect(usaMiJornada("conductor_ruta")).toBe(true);
    expect(usaMiJornada("leader_mina")).toBe(true);
    expect(usaMiJornada("leader_mina2")).toBe(true);
    for (const otro of ["admin", "operador", "lectura", "grifero", "operario", "mecanico"]) {
      expect(usaMiJornada(otro), otro).toBe(false);
    }
    expect(usaMiJornada(undefined)).toBe(false);
  });

  it("la entrada «Checklists» se llama «Mi jornada» solo para ellos", () => {
    expect(etiquetaDeEntrada("checklists", "Checklists", "conductor_mina")).toBe("Mi jornada");
    expect(etiquetaDeEntrada("checklists", "Checklists", "conductor_ruta")).toBe("Mi jornada");
    expect(etiquetaDeEntrada("checklists", "Checklists", "leader_mina")).toBe("Mi jornada");
    expect(etiquetaDeEntrada("checklists", "Checklists", "leader_mina2")).toBe("Mi jornada");
    expect(etiquetaDeEntrada("checklists", "Checklists", "admin")).toBe("Checklists");
    expect(etiquetaDeEntrada("iperc", "IPERC", "conductor_mina")).toBe("IPERC");
  });
});

describe("el día en hora de Lima", () => {
  it("las 23:30 de Lima siguen siendo del mismo día aunque en UTC ya sea el siguiente", () => {
    expect(diaEnLima("2026-12-19T04:30:00Z")).toBe("2026-12-18");
    expect(diaEnLima("2026-12-19T05:30:00Z")).toBe("2026-12-19");
  });

  it("la jornada no se corta a las 00:00: dura 16 horas sin turnos puestos (#813)", () => {
    const ayerNoche = checklist({ creado_en: "2026-12-18T04:30:00Z" }); // 17-dic 23:30 en Lima
    expect(deHoy([ayerNoche], AHORA)).toHaveLength(1);
    const ayerTarde = checklist({ creado_en: "2026-12-18T00:30:00Z" }); // 17-dic 19:30 en Lima
    expect(deHoy([ayerTarde], AHORA)).toHaveLength(0);
  });

  it("los de hoy salen del más nuevo al más viejo", () => {
    const a = checklist({ id: 1, creado_en: "2026-12-18T13:00:00Z" });
    const b = checklist({ id: 2, creado_en: "2026-12-18T16:00:00Z" });
    expect(deHoy([a, b], AHORA).map((c) => c.id)).toEqual([2, 1]);
  });
});

describe("cómo está la jornada", () => {
  const estado = (extra: Partial<ChecklistDeLaJornada>) =>
    estadoDeLaJornada([checklist(extra)], AHORA);

  it("sin checklist de hoy", () => {
    expect(estadoDeLaJornada([], AHORA)).toEqual({ texto: "Sin checklist hoy", color: "m" });
    // Uno de ayer no cuenta.
    expect(estadoDeLaJornada([checklist({ creado_en: "2026-12-17T15:00:00Z" })], AHORA).texto).toBe(
      "Sin checklist hoy"
    );
  });

  it.each([
    [{ resultado: "bien" }, "Apta: puede salir", "g"],
    [{ resultado: "observado" }, "Apta con observaciones", "g"],
    [{ resultado: "observado", salida: "por_autorizar" }, "Esperando autorización", "a"],
    [{ resultado: "observado", salida: "autorizada" }, "Salida autorizada", "g"],
    [{ resultado: "observado", salida: "rechazada" }, "Salida no autorizada", "r"],
    [{ resultado: "no_apta", salida: "no_sale" }, "Detenida: no sale", "r"],
    [{ resultado: "no_apta" }, "Detenida: no sale", "r"],
  ] as const)("%j → %s", (extra, texto, color) => {
    expect(estado({ ...extra })).toEqual({ texto, color });
  });

  it("manda el más reciente de hoy: uno bueno tras uno detenido libera la jornada", () => {
    const detenido = checklist({ id: 1, resultado: "no_apta", creado_en: "2026-12-18T13:00:00Z" });
    const bueno = checklist({ id: 2, resultado: "bien", creado_en: "2026-12-18T16:00:00Z" });
    expect(estadoDeLaJornada([detenido, bueno], AHORA).texto).toBe("Apta: puede salir");
    expect(estadoDeLaJornada([bueno, detenido], AHORA).texto).toBe("Apta: puede salir");
  });
});

describe("la unidad de la última vez", () => {
  it("muestra la placa de la unidad o el texto del activo", () => {
    expect(unidadDe({ placa_codigo: null, activo_texto: "Horno 4" })).toBe("Horno 4");
    expect(unidadDe({ placa_codigo: null, activo_texto: null })).toBe("—");
  });
});

describe("cuándo se puede pasar al paso siguiente del checklist", () => {
  const preguntas: PreguntaDelFormato[] = [
    { id: 1, descripcion: "Frenos", critica: true },
    { id: 2, descripcion: "Luces", critica: false },
    { id: 3, descripcion: "Cinturón", critica: true },
  ];
  const r = (x: RespuestasPorPregunta) => x;

  it("las críticas nacen sin responder y las demás en «bien»", () => {
    expect(respuestaDe(preguntas[0], {})).toBe("");
    expect(respuestaDe(preguntas[1], {})).toBe("bien");
    expect(criticasSinResponder(preguntas, {}).map((p) => p.id)).toEqual([1, 3]);
  });

  it("respondidas las críticas ya no faltan", () => {
    const resp = r({
      1: { estado: "bien", observacion: "" },
      3: { estado: "na", observacion: "" },
    });
    expect(criticasSinResponder(preguntas, resp)).toHaveLength(0);
  });

  it("la foto es obligatoria solo en una crítica que falla; en las demás es opcional", () => {
    const resp = r({
      1: { estado: "malo", observacion: "" },
      2: { estado: "malo", observacion: "" },
      3: { estado: "bien", observacion: "" },
    });
    expect(criticasSinFoto(preguntas, resp, {}).map((p) => p.id)).toEqual([1]);
    expect(criticasSinFoto(preguntas, resp, { 1: {} })).toHaveLength(0);
    // Una crítica en «bien» no pide foto.
    expect(
      criticasSinFoto(preguntas, r({ 1: { estado: "bien", observacion: "" } }), {})
    ).toHaveLength(0);
  });

  it("dice antes de enviar qué pasará con la unidad", () => {
    const sin = resumenDeFallas(
      preguntas,
      r({ 1: { estado: "bien", observacion: "" }, 3: { estado: "bien", observacion: "" } })
    );
    expect(consecuenciaDeEnviar(sin).color).toBe("g");

    const menor = resumenDeFallas(
      preguntas,
      r({
        1: { estado: "bien", observacion: "" },
        2: { estado: "malo", observacion: "" },
        3: { estado: "bien", observacion: "" },
      })
    );
    expect(consecuenciaDeEnviar(menor)).toMatchObject({ color: "a" });
    expect(consecuenciaDeEnviar(menor).texto).toMatch(/autoricen su salida/);

    const critica = resumenDeFallas(
      preguntas,
      r({
        1: { estado: "malo", observacion: "" },
        2: { estado: "malo", observacion: "" },
        3: { estado: "bien", observacion: "" },
      })
    );
    expect(consecuenciaDeEnviar(critica)).toMatchObject({ color: "r" });
    expect(consecuenciaDeEnviar(critica).texto).toMatch(/detenida/);
  });

  it("el turno sale por la hora: de mañana A, de tarde B", () => {
    expect(turnoSegunLaHora(new Date(2026, 11, 18, 6, 0))).toBe("A");
    expect(turnoSegunLaHora(new Date(2026, 11, 18, 13, 59))).toBe("A");
    expect(turnoSegunLaHora(new Date(2026, 11, 18, 14, 0))).toBe("B");
  });
});

describe("unidadCambiada (#786)", () => {
  const asignada = { equipo_id: 7, placa_codigo: "AKM-739" };

  it("sin checklist hoy no hay cambio: se ofrece «Empezar checklist»", () => {
    expect(unidadCambiada([], asignada)).toBeNull();
  });

  it("con la asignada ya revisada hoy no hay cambio", () => {
    expect(unidadCambiada([{ equipo_id: 7 }], asignada)).toBeNull();
    expect(unidadCambiada([{ equipo_id: 9 }, { equipo_id: 7 }], asignada)).toBeNull();
  });

  it("con otra unidad revisada y la asignada sin checklist: devuelve la asignada", () => {
    expect(unidadCambiada([{ equipo_id: 9 }], asignada)).toEqual(asignada);
    expect(unidadCambiada([{ equipo_id: null }], asignada)).toEqual(asignada);
  });

  it("sin unidad asignada no hay cambio que ofrecer", () => {
    expect(unidadCambiada([{ equipo_id: 9 }], null)).toBeNull();
  });
});

describe("formato por área (#770)", () => {
  const areas = {
    areas: [
      { id: 1, nombre: "Mina" },
      { id: 2, nombre: "Taller" },
    ],
    unidades: [{ equipo_id: 10, area_id: 1 }],
  };
  const f = (id: number, area_id: number | null, activa = true) => ({
    id,
    nombre: `F${id}`,
    tipo_equipo: null,
    area_id,
    creado_en: "2026-12-01T00:00:00Z",
    activa,
  });

  it("el área de la unidad, o null si no tiene", () => {
    expect(areaDeLaUnidad(areas, 10)).toBe(1);
    expect(areaDeLaUnidad(areas, 11)).toBeNull();
    expect(areaDeLaUnidad(areas, null)).toBeNull();
  });

  it("el formato del área: el activo de esa área, el más antiguo si hay varios", () => {
    expect(formatoParaArea([f(5, 1), f(3, 1), f(4, 2)], 1)?.id).toBe(3);
    expect(formatoParaArea([f(3, 1, false), f(5, 1)], 1)?.id).toBe(5);
  });

  it("sin formato para el área, o sin área, no hay formato propuesto: no hay respaldo por tipo", () => {
    expect(formatoParaArea([f(4, 2)], 1)).toBeNull();
    expect(formatoParaArea([f(4, 2)], null)).toBeNull();
    expect(formatoParaArea([{ ...f(6, null), tipo_equipo: "Volquete" }], 1)).toBeNull();
  });

  it("solo se pide el área cuando hay formatos ligados a un área y la empresa tiene áreas", () => {
    expect(hayFormatosPorArea([f(1, 1)], areas)).toBe(true);
    expect(hayFormatosPorArea([f(1, null)], areas)).toBe(false);
    expect(hayFormatosPorArea([f(1, 1, false)], areas)).toBe(false);
    expect(hayFormatosPorArea([f(1, 1)], { areas: [], unidades: [] })).toBe(false);
  });
});
