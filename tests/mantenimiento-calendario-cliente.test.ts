/** tests/mantenimiento-calendario-cliente.test.ts
 *
 * M10 PR2: la lógica del calendario del preventivo (client/src/components/mantenimiento/calendarioPreventivo.ts),
 * sin pantalla: fechas en UTC, las cinco semanas, el «hoy» de Lima y qué cae en cada día.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  diaDeLaSemana,
  diasDelCalendario,
  eventosPorDia,
  filasDePreparacion,
  hoyEnLima,
  lunesDe,
  nombreDelDia,
  rangoDelCalendario,
  rotuloDelDia,
  sumarDias,
  textoDelRango,
  type CalendarioPreventivo,
  type PorProgramar,
  type ProgramadoDelCalendario,
} from "../client/src/components/mantenimiento/calendarioPreventivo";

afterEach(() => vi.useRealTimers());

describe("Calendario: fechas", () => {
  it("suma días cruzando mes, año y 29 de febrero", () => {
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(sumarDias("2027-01-01", -1)).toBe("2026-12-31");
    expect(sumarDias("2028-02-28", 1)).toBe("2028-02-29");
    expect(sumarDias("2027-02-28", 1)).toBe("2027-03-01");
    expect(sumarDias("2026-12-01", 0)).toBe("2026-12-01");
    expect(sumarDias("2026-01-31", 400)).toBe("2027-03-07");
  });

  it("la semana empieza el lunes y el domingo es el día 6", () => {
    expect(diaDeLaSemana("2026-11-30")).toBe(0); // lunes
    expect(diaDeLaSemana("2026-12-06")).toBe(6); // domingo
    expect(lunesDe("2026-11-30")).toBe("2026-11-30");
    expect(lunesDe("2026-12-01")).toBe("2026-11-30");
    expect(lunesDe("2026-12-06")).toBe("2026-11-30");
    expect(lunesDe("2027-01-01")).toBe("2026-12-28");
  });

  it("dibuja 35 días seguidos desde el lunes de la semana de hoy", () => {
    const dias = diasDelCalendario("2026-12-01", 0);
    expect(dias).toHaveLength(35);
    expect(dias[0]).toBe("2026-11-30");
    expect(dias[34]).toBe("2027-01-03");
    expect(dias.map(diaDeLaSemana).slice(0, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
    expect(dias.indexOf("2026-12-01")).toBe(1);
    expect(rangoDelCalendario(dias)).toEqual({ desde: "2026-11-30", hasta: "2027-01-03" });
  });

  it("las flechas saltan cuatro semanas y el rango pedido nunca pasa del tope del servidor", () => {
    const antes = diasDelCalendario("2026-12-01", -4);
    const hoy = diasDelCalendario("2026-12-01", 0);
    const despues = diasDelCalendario("2026-12-01", 4);
    expect(antes[0]).toBe(sumarDias(hoy[0], -28));
    expect(despues[0]).toBe(sumarDias(hoy[0], 28));
    // Cuatro semanas de salto con cinco de ancho: la última semana se repite, no queda un hueco.
    expect(antes[28]).toBe(hoy[0]);
    for (const d of [antes, hoy, despues]) {
      const { desde, hasta } = rangoDelCalendario(d);
      expect((Date.parse(hasta) - Date.parse(desde)) / 86_400_000).toBeLessThanOrEqual(92);
    }
  });

  it("no depende de la zona horaria ni del cambio de hora del equipo", () => {
    const original = process.env.TZ;
    try {
      for (const tz of [
        "America/Lima",
        "Pacific/Kiritimati",
        "Pacific/Pago_Pago",
        "Europe/Madrid",
      ]) {
        process.env.TZ = tz;
        expect(diasDelCalendario("2026-10-25", 0)[0]).toBe("2026-10-19");
        expect(sumarDias("2026-03-28", 2)).toBe("2026-03-30");
        expect(diasDelCalendario("2026-12-01", 0)).toHaveLength(35);
      }
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  it("«hoy» es el de Lima: de noche allá ya es mañana en UTC y sigue siendo hoy", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T03:00:00Z")); // 22:00 del 1 en Lima
    expect(hoyEnLima()).toBe("2026-12-01");
    vi.setSystemTime(new Date("2026-12-02T04:59:00Z")); // 23:59 del 1
    expect(hoyEnLima()).toBe("2026-12-01");
    vi.setSystemTime(new Date("2026-12-02T05:00:00Z")); // 00:00 del 2
    expect(hoyEnLima()).toBe("2026-12-02");
  });

  it("los rótulos salen en español", () => {
    expect(textoDelRango("2026-11-30", "2027-01-03")).toMatch(/^30 nov\.? – 3 ene\.? 2027$/);
    expect(rotuloDelDia("2026-12-01", false)).toMatch(/^1 dic/);
    expect(rotuloDelDia("2026-12-02", false)).toBe("2");
    expect(rotuloDelDia("2026-11-30", true)).toMatch(/^30 nov/);
    expect(nombreDelDia("2026-12-01")).toMatch(/^mar/);
  });
});

const prog = (extra: Partial<ProgramadoDelCalendario> = {}): ProgramadoDelCalendario => ({
  id: 1,
  orden_trabajo_id: 10,
  equipo_id: 100,
  placa_codigo: "P-1",
  tipo: "Volquete",
  nivel: 2,
  paso: 1,
  fecha: "2026-12-03",
  hora: "07:30",
  lugar: "Taller",
  duracion_horas: 4,
  orden_estado: "abierta",
  asignado_a: null,
  mecanico: null,
  atrasado: false,
  faltan_repuestos: [],
  ...extra,
});
const por = (extra: Partial<PorProgramar> = {}): PorProgramar => ({
  equipo_id: 200,
  placa_codigo: "E-1",
  tipo: "Volquete",
  area: null,
  estado: "proximo",
  nivel: 2,
  paso: 1,
  medida: "horometro",
  lectura: 1230,
  en_lectura: 1250,
  faltan: 20,
  dias_estimados: 2,
  fecha_estimada: "2026-12-03",
  faltan_repuestos: [],
  ...extra,
});
const calendario = (extra: Partial<CalendarioPreventivo> = {}): CalendarioPreventivo => ({
  hoy: "2026-12-01",
  desde: "2026-11-30",
  hasta: "2027-01-03",
  puede_programar: true,
  con_almacen: false,
  repuestos_revisados: false,
  programados: [],
  por_programar: [],
  por_registrar: [],
  ...extra,
});
const DIAS = diasDelCalendario("2026-12-01", 0);

describe("Calendario: qué cae en cada día", () => {
  it("lo programado va en su día; lo estimado, en el suyo; lo vencido, hoy", () => {
    const { porDia, sinFecha } = eventosPorDia(
      calendario({
        programados: [prog()],
        por_programar: [
          por({ equipo_id: 201, placa_codigo: "E-2", fecha_estimada: "2026-12-10" }),
          por({ equipo_id: 202, placa_codigo: "V-1", estado: "vencido", faltan: -5 }),
        ],
      }),
      DIAS
    );
    expect(sinFecha).toBe(0);
    expect(porDia.get("2026-12-03")!.map((e) => e.tipo)).toEqual(["programado"]);
    expect(porDia.get("2026-12-10")!.map((e) => e.tipo)).toEqual(["estimado"]);
    expect(porDia.get("2026-12-01")!.map((e) => e.tipo)).toEqual(["vencido"]);
    expect(porDia.get("2026-12-03")![0].texto).toBe("P-1 · MP2 · 07:30");
  });

  it("lo atrasado se muestra hoy, aunque su fecha sea de hace semanas", () => {
    const { porDia } = eventosPorDia(
      calendario({ programados: [prog({ fecha: "2026-10-01", atrasado: true })] }),
      DIAS
    );
    expect(porDia.get("2026-12-01")![0]).toMatchObject({ tipo: "atrasado" });
    expect(porDia.get("2026-12-01")![0].detalle).toContain("sigue abierto");
  });

  it("una orden sin fecha no se dibuja y se cuenta", () => {
    const { porDia, sinFecha } = eventosPorDia(
      calendario({ programados: [prog({ fecha: null }), prog({ id: 2, fecha: null })] }),
      DIAS
    );
    expect(sinFecha).toBe(2);
    expect(porDia.size).toBe(0);
  });

  it("lo que cae fuera de las cinco semanas no se dibuja", () => {
    const { porDia } = eventosPorDia(
      calendario({
        programados: [prog({ fecha: "2027-01-04" }), prog({ id: 2, fecha: "2026-11-29" })],
        por_programar: [por({ fecha_estimada: "2027-03-01" })],
      }),
      DIAS
    );
    expect(porDia.size).toBe(0);
  });

  it("al mirar otras semanas, lo vencido (que vive en hoy) no aparece en cualquier día", () => {
    const lejos = diasDelCalendario("2026-12-01", 4);
    const { porDia } = eventosPorDia(
      calendario({ por_programar: [por({ estado: "vencido", faltan: -1 })] }),
      lejos
    );
    expect(porDia.size).toBe(0);
  });

  it("dentro de un día, primero lo atrasado, luego lo programado, lo vencido y lo estimado", () => {
    const { porDia } = eventosPorDia(
      calendario({
        programados: [
          prog({ id: 1, fecha: "2026-12-01", placa_codigo: "B" }),
          prog({ id: 2, fecha: "2026-10-01", atrasado: true, placa_codigo: "A" }),
        ],
        por_programar: [
          por({ equipo_id: 1, placa_codigo: "Z", fecha_estimada: "2026-12-01" }),
          por({ equipo_id: 2, placa_codigo: "Y", estado: "vencido", faltan: -1 }),
        ],
      }),
      DIAS
    );
    expect(porDia.get("2026-12-01")!.map((e) => e.tipo)).toEqual([
      "atrasado",
      "programado",
      "vencido",
      "estimado",
    ]);
  });

  it("cada etiqueta tiene una clave propia, aunque el mismo equipo salga en dos cosas", () => {
    const { porDia } = eventosPorDia(
      calendario({
        programados: [prog({ id: 7, equipo_id: 5, fecha: "2026-12-01" })],
        por_programar: [por({ equipo_id: 5, estado: "vencido", faltan: -1 })],
      }),
      DIAS
    );
    const claves = porDia.get("2026-12-01")!.map((e) => e.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });

  it("un calendario vacío da un mapa vacío", () => {
    const { porDia, sinFecha } = eventosPorDia(calendario(), DIAS);
    expect(porDia.size).toBe(0);
    expect(sinFecha).toBe(0);
  });
});

describe("Próximos 7 días: la preparación", () => {
  const HOY = "2026-12-01";

  it("un servicio programado con mecánico está listo; sin él, con restricción", () => {
    const filas = filasDePreparacion(
      calendario({
        programados: [
          prog({ id: 1, equipo_id: 1, placa_codigo: "A", asignado_a: "u", mecanico: "Pepe" }),
          prog({ id: 2, equipo_id: 2, placa_codigo: "B", asignado_a: null, mecanico: null }),
        ],
      }),
      HOY
    );
    expect(filas.map((f) => [f.placa_codigo, f.estado, f.detalle])).toEqual([
      ["A", "listo", "Pepe"],
      ["B", "restriccion", "falta mecánico"],
    ]);
  });

  it("mira desde hoy hasta 7 días después, ni uno más", () => {
    const filas = filasDePreparacion(
      calendario({
        programados: [
          prog({ id: 1, fecha: "2026-12-08", placa_codigo: "EN-EL-LIMITE" }),
          prog({ id: 2, fecha: "2026-12-09", placa_codigo: "UN-DIA-DESPUES" }),
        ],
        por_programar: [
          por({ equipo_id: 5, placa_codigo: "ESTIMADO-8", fecha_estimada: "2026-12-08" }),
          por({ equipo_id: 6, placa_codigo: "ESTIMADO-9", fecha_estimada: "2026-12-09" }),
        ],
      }),
      HOY
    );
    expect(filas.map((f) => f.placa_codigo).sort()).toEqual(["ESTIMADO-8", "EN-EL-LIMITE"].sort());
  });

  it("lo vencido y lo atrasado cuentan desde hoy, y lo atrasado va primero", () => {
    const filas = filasDePreparacion(
      calendario({
        programados: [
          prog({ id: 1, fecha: "2026-10-01", atrasado: true, placa_codigo: "ATRASADO" }),
        ],
        por_programar: [
          por({ equipo_id: 9, placa_codigo: "VENCIDO", estado: "vencido", faltan: -5 }),
        ],
      }),
      HOY
    );
    expect(filas.map((f) => [f.placa_codigo, f.estado, f.fecha])).toEqual([
      ["ATRASADO", "atrasado", HOY],
      ["VENCIDO", "vencido", HOY],
    ]);
  });

  it("ordena por día y hora; lo que no tiene hora va al final del día", () => {
    const filas = filasDePreparacion(
      calendario({
        programados: [
          prog({ id: 1, fecha: "2026-12-03", hora: "15:00", placa_codigo: "TARDE" }),
          prog({ id: 2, fecha: "2026-12-03", hora: "07:00", placa_codigo: "TEMPRANO" }),
        ],
        por_programar: [
          por({ equipo_id: 3, placa_codigo: "SIN-HORA", fecha_estimada: "2026-12-03" }),
        ],
      }),
      HOY
    );
    expect(filas.map((f) => f.placa_codigo)).toEqual(["TEMPRANO", "TARDE", "SIN-HORA"]);
  });

  it("una orden sin fecha no entra; un equipo cuya orden ya se completó no sale como vencido", () => {
    const base = calendario({
      programados: [prog({ fecha: null })],
      por_programar: [por({ equipo_id: 7, placa_codigo: "ESPERA", estado: "vencido", faltan: -1 })],
      por_registrar: [
        {
          orden_trabajo_id: 1,
          equipo_id: 7,
          placa_codigo: "ESPERA",
          nivel: 2,
          paso: 1,
          cerrada_en: "2026-12-01T15:00:00Z",
        },
      ],
    });
    expect(filasDePreparacion(base, HOY)).toEqual([]);
    expect(eventosPorDia(base, diasDelCalendario(HOY, 0)).porDia.size).toBe(0);
  });
});
