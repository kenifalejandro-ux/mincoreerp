/** tests/mantenimiento-alerta-repuestos-cliente.test.ts
 *
 * Cierre de M10 PR3: la alerta de falta de repuestos en la preparación de los servicios, sin pantalla
 * (client/src/components/mantenimiento/calendarioPreventivo.ts). Lo básico; los ataques los agrega QA.
 */
import { describe, expect, it } from "vitest";

import {
  filasDePreparacion,
  revisionDeRepuestos,
  textoDeRepuestosFaltantes,
  type CalendarioPreventivo,
  type ProgramadoDelCalendario,
  type PorProgramar,
  type RepuestoFaltante,
} from "../client/src/components/mantenimiento/calendarioPreventivo";

const HOY = "2026-12-01";
const falta = (codigo: string, hay: number | null, necesita = 2): RepuestoFaltante => ({
  codigo,
  nombre: hay === null ? null : `Repuesto ${codigo}`,
  necesita,
  hay,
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
  asignado_a: "u1",
  mecanico: "Juan",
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
  hoy: HOY,
  desde: "2026-11-30",
  hasta: "2027-01-03",
  puede_programar: true,
  con_almacen: true,
  repuestos_revisados: true,
  programados: [],
  por_programar: [],
  por_registrar: [],
  ...extra,
});

describe("alerta de repuestos · texto", () => {
  it("dice cuánto hay y cuánto se necesita, y cuando el repuesto ya no está en el catálogo", () => {
    expect(textoDeRepuestosFaltantes([falta("A", 1, 3)])).toBe("A (hay 1, se necesitan 3)");
    expect(textoDeRepuestosFaltantes([falta("Z", null)])).toBe("Z (ya no está en el catálogo)");
  });

  it("muestra hasta tres y cuenta el resto", () => {
    const cinco = ["A", "B", "C", "D", "E"].map((c) => falta(c, 0));
    const texto = textoDeRepuestosFaltantes(cinco);
    expect(texto).toContain("C (hay 0");
    expect(texto).not.toContain("D (");
    expect(texto.endsWith("y 2 más")).toBe(true);
  });
});

describe("alerta de repuestos · cómo está la revisión", () => {
  it("revisados, sin Almacén o regla apagada", () => {
    expect(revisionDeRepuestos({ con_almacen: true, repuestos_revisados: true })).toBe("revisados");
    expect(revisionDeRepuestos({ con_almacen: false, repuestos_revisados: false })).toBe(
      "sin_almacen"
    );
    expect(revisionDeRepuestos({ con_almacen: true, repuestos_revisados: false })).toBe(
      "regla_apagada"
    );
  });
});

describe("alerta de repuestos · preparación de los servicios", () => {
  it("con mecánico y repuestos completos está Listo", () => {
    const [f] = filasDePreparacion(calendario({ programados: [prog()] }), HOY);
    expect(f.estado).toBe("listo");
    expect(f.detalle).toBe("Juan");
    expect(f.faltan_repuestos).toBe(0);
  });

  it("con mecánico pero faltando repuestos queda Con restricción y dice cuáles", () => {
    const [f] = filasDePreparacion(
      calendario({ programados: [prog({ faltan_repuestos: [falta("FIL", 0, 1)] })] }),
      HOY
    );
    expect(f.estado).toBe("restriccion");
    expect(f.detalle).toBe("Juan · faltan repuestos: FIL (hay 0, se necesitan 1)");
    expect(f.faltan_repuestos).toBe(1);
  });

  it("sin mecánico y sin repuestos dice las dos cosas; sin mecánico y sin faltas, como antes", () => {
    const sin = prog({ asignado_a: null, mecanico: null });
    expect(filasDePreparacion(calendario({ programados: [sin] }), HOY)[0].detalle).toBe(
      "falta mecánico"
    );
    const ambas = prog({ asignado_a: null, mecanico: null, faltan_repuestos: [falta("A", 0)] });
    expect(filasDePreparacion(calendario({ programados: [ambas] }), HOY)[0].detalle).toMatch(
      /^falta mecánico · faltan repuestos: A/
    );
  });

  it("un servicio atrasado sigue atrasado aunque falten repuestos", () => {
    const [f] = filasDePreparacion(
      calendario({
        programados: [
          prog({ atrasado: true, fecha: "2026-11-29", faltan_repuestos: [falta("A", 0)] }),
        ],
      }),
      HOY
    );
    expect(f.estado).toBe("atrasado");
    expect(f.faltan_repuestos).toBe(1);
  });

  it("lo que aún no está programado también muestra qué repuestos faltan", () => {
    const [f] = filasDePreparacion(
      calendario({ por_programar: [por({ faltan_repuestos: [falta("B", 1)] })] }),
      HOY
    );
    expect(f.estado).toBe("sin_programar");
    expect(f.detalle).toBe("sin fecha ni mecánico · faltan repuestos: B (hay 1, se necesitan 2)");
  });

  it("una respuesta vieja sin `faltan_repuestos` no rompe la pantalla", () => {
    const viejo = { ...prog() } as Partial<ProgramadoDelCalendario>;
    delete viejo.faltan_repuestos;
    const [f] = filasDePreparacion(
      calendario({ programados: [viejo as ProgramadoDelCalendario] }),
      HOY
    );
    expect(f.estado).toBe("listo");
  });
});
