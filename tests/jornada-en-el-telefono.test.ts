/** tests/jornada-en-el-telefono.test.ts
 *
 * Lo que el conductor de mina llena sin señal, sin pantalla: se lee de la cola del teléfono, sigue mandando al volver a
 * abrir la app, y el IPERC no dice «Puedes empezar» si su fatiga o su unidad no lo dejan salir.
 */
import { describe, expect, it } from "vitest";

import { avisoDeSalida } from "../client/src/components/iperc/avisoDeSalida";
import { ipercPorEnviar } from "../client/src/components/iperc/copiaDeIperc";
import type { TareaParaLlenar } from "../client/src/components/iperc/ipercCelular";
import {
  conLoDelTelefono,
  leerEnElTelefono,
  sinRepetir,
  type EntradaEnCola,
} from "../client/src/components/jornada/enElTelefono";
import {
  detalleDelResultado,
  type FatigaDeLaJornada,
} from "../client/src/components/jornada/fatigaDeLaJornada";
import { impedimentoDeHoy } from "../client/src/components/jornada/impedimento";
import {
  unidadCambiada,
  type ChecklistDeLaJornada,
} from "../client/src/components/jornada/jornadaAcceso";
import { lineasDelResumen } from "../client/src/components/jornada/resumenDeJornada";
import { quienLoRevisa } from "../client/src/modules/rolesDeLider";

const AHORA = new Date("2026-12-31T15:00:00-05:00");
const HOY = "2026-12-31T08:00:00-05:00";
const MS = Date.parse(HOY);

const entrada = (ruta: string, cuerpo: unknown, cambios: Partial<EntradaEnCola> = {}) => ({
  clienteUuid: "u-1",
  url: `/api/erp/${ruta}`,
  metodo: "POST",
  body: JSON.stringify(cuerpo),
  creadoEn: MS,
  ...cambios,
});
/** La pregunta 1 es «¿Has descansado?» y la 2 «¿Tienes sueño?». */
const respuestas = (sueno: "si" | "no") =>
  Array.from({ length: 8 }, (_, i) => ({ respuesta: i === 0 ? "si" : i === 1 ? sueno : "no" }));

const checklist = (cambios: Partial<ChecklistDeLaJornada> = {}): ChecklistDeLaJornada => ({
  id: 1,
  equipo_id: 7,
  placa_codigo: "VQ-101",
  activo_texto: null,
  resultado: "bien",
  salida: "libre",
  creado_en: HOY,
  ...cambios,
});
const fatiga = (resultado: FatigaDeLaJornada["resultado"]): FatigaDeLaJornada => ({
  id: 1,
  resultado,
  creado_en: HOY,
});

describe("lo que sigue en la cola del teléfono", () => {
  it("la fatiga sale con el mismo resultado que dará el servidor", () => {
    const { fatigas } = leerEnElTelefono([
      entrada("fatiga", { respuestas: respuestas("si") }),
      entrada("fatiga", { respuestas: respuestas("no") }, { creadoEn: MS + 1 }),
    ]);
    expect(fatigas.map((f) => [f.resultado, f.sin_enviar])).toEqual([
      ["no_conduce", true],
      ["apto", true],
    ]);
    expect(fatigas[0].creado_en).toBe(new Date(HOY).toISOString());
  });

  it("el checklist toma la nota del teléfono; sin ella, algo malo espera autorización", () => {
    const e = entrada("checklists", { equipo_id: 7, items: [{ estado: "malo" }] });
    const nota = { resultado: "no_apta" as const, placa: "VQ-101", creadoEn: MS };
    expect(leerEnElTelefono([e], { "u-1": nota }).checklists[0]).toMatchObject({
      equipo_id: 7,
      placa_codigo: "VQ-101",
      resultado: "no_apta",
      salida: "no_sale",
      sin_enviar: true,
    });
    expect(leerEnElTelefono([e]).checklists[0]).toMatchObject({
      resultado: "observado",
      salida: "por_autorizar",
    });
    const bien = entrada("checklists", { activo_texto: "Volquete", items: [{ estado: "bien" }] });
    expect(leerEnElTelefono([bien]).checklists[0]).toMatchObject({ salida: "libre" });
  });

  it("ignora lo que no es un registro nuevo y un cuerpo que no se puede leer no lo rompe", () => {
    const leido = leerEnElTelefono([
      entrada("fatiga", {}, { metodo: "PATCH" }),
      entrada("checklists/5/salida", {}),
      entrada("iperc/9/estado", {}),
      entrada("iperc", null, { body: "{roto" }),
    ]);
    expect(leido.fatigas).toEqual([]);
    expect(leido.checklists).toEqual([]);
    expect(leido.ipercs).toHaveLength(1);
  });

  it("se suma a lo leído sin repetir: el mismo registro del servidor y de la copia es uno", () => {
    const telefono = leerEnElTelefono([entrada("checklists", { items: [] })]);
    const { checklists } = conLoDelTelefono(
      { usuario_id: "u1", usuario_nombre: "C", checklists: [checklist({ salida: "libre" })] },
      telefono
    );
    const juntos = sinRepetir([checklist({ salida: "autorizada" })], checklists);
    expect(juntos.map((c) => c.salida)).toEqual(["autorizada", "libre"]);
    expect(juntos[1].sin_enviar).toBe(true);
  });
});

describe("el resumen del día con lo del teléfono", () => {
  const lineas = (cola: EntradaEnCola[], notas = {}) =>
    Object.fromEntries(
      lineasDelResumen({
        jornada: null,
        porEnviar: {
          fatiga: cola.some((e) => e.url.endsWith("/fatiga")),
          checklist: cola.some((e) => e.url.endsWith("/checklists")),
          iperc: false,
        },
        telefono: leerEnElTelefono(cola, notas),
        con: { fatiga: true, checklists: true, iperc: true },
        propio: true,
      }).map((l) => [l.clave, l.texto])
    );

  it("un «Hoy no conduces» sin enviar detiene la jornada igual que uno enviado", () => {
    expect(lineas([entrada("fatiga", { respuestas: respuestas("si") })])).toMatchObject({
      fatiga: "No conduce hoy",
      checklist: "No aplica",
      iperc: "No aplica",
    });
  });

  it("una unidad detenida se dice ya; el resto espera el envío", () => {
    const e = entrada("checklists", { items: [{ estado: "malo" }] });
    const nota = { resultado: "no_apta", placa: "VQ-101", creadoEn: MS };
    expect(lineas([e], { "u-1": nota })).toMatchObject({
      checklist: "Unidad no apta",
      salida: "Detenida: no sale",
    });
    expect(lineas([e])).toMatchObject({
      checklist: "Guardado, falta enviar",
      salida: "Se sabe al enviar",
    });
  });
});

describe("lo que impide empezar la tarea", () => {
  const de = (fatigas: FatigaDeLaJornada[], checklists: ChecklistDeLaJornada[]) =>
    impedimentoDeHoy({ fatigas, checklists }, AHORA, []);

  it("nada: apto y con la unidad libre o autorizada, o todavía sin llenarlos", () => {
    expect(de([], [])).toBeNull();
    expect(de([fatiga("apto")], [checklist()])).toBeNull();
    expect(de([fatiga("apto")], [checklist({ salida: "autorizada" })])).toBeNull();
  });

  it("no sale: la fatiga, la unidad detenida o la salida rechazada, con cada motivo", () => {
    expect(de([fatiga("no_conduce")], [checklist({ resultado: "no_apta" })])).toEqual({
      tono: "r",
      motivos: ["Tu test de fatiga: hoy no conduces", "VQ-101 está detenida por una falla crítica"],
    });
    expect(de([fatiga("evaluacion_medica")], [])?.tono).toBe("r");
    expect(de([], [checklist({ salida: "rechazada" })])).toEqual({
      tono: "r",
      motivos: ["No autorizaron la salida de VQ-101"],
    });
  });

  it("espera: la salida por autorizar; vale el checklist más nuevo y lo de ayer no cuenta", () => {
    expect(de([], [checklist({ salida: "por_autorizar" })])?.tono).toBe("a");
    const nuevo = checklist({ id: 2, creado_en: "2026-12-31T09:00:00-05:00" });
    expect(de([], [checklist({ salida: "rechazada" }), nuevo])).toBeNull();
    const ayer = "2026-12-30T06:00:00-05:00";
    expect(de([{ ...fatiga("no_conduce"), creado_en: ayer }], [])).toBeNull();
  });
});

describe("el aviso del IPERC con un impedimento", () => {
  const hora = (iso: string) => iso;
  const base = { estado: "borrador" as const, firmada_en: HOY, salida: "sale" as const };
  const rojo = { tono: "r" as const, motivos: ["Tu test de fatiga: hoy no conduces"] };
  const ambar = { tono: "a" as const, motivos: ["Falta que autoricen la salida de VQ-101"] };

  it("nunca dice «Puedes empezar», ni con el IPERC aprobado", () => {
    expect(avisoDeSalida(base, true, hora)?.titulo).toBe("Puedes empezar la tarea");
    for (const estado of ["borrador", "aprobado"] as const) {
      expect(avisoDeSalida({ ...base, estado }, true, hora, rojo)).toMatchObject({
        tono: "r",
        titulo: "No empieces la tarea",
        motivos: rojo.motivos,
        corregir: false,
      });
      expect(avisoDeSalida({ ...base, estado }, true, hora, ambar)).toMatchObject({
        tono: "a",
        titulo: "Todavía no empieces la tarea",
        motivos: ambar.motivos,
      });
    }
  });

  it("si ya esperaba algo, suma el motivo; si el IPERC no lo deja salir, manda el IPERC", () => {
    const espera = { ...base, salida: "espera" as const, salida_motivos: ["Trabajos en altura"] };
    expect(avisoDeSalida(espera, true, hora, ambar)?.motivos).toEqual([
      "Trabajos en altura",
      ...ambar.motivos,
    ]);
    const noSale = { ...base, salida: "no_sale" as const, salida_motivos: ["Herramientas"] };
    expect(avisoDeSalida(noSale, true, hora, rojo)).toEqual(avisoDeSalida(noSale, true, hora));
  });

  it("el que no es de un conductor de mina sigue sin aviso", () => {
    expect(avisoDeSalida({ ...base, salida: null }, true, hora, rojo)).toBeNull();
  });
});

describe("los IPERC por enviar en «Mis IPERC»", () => {
  const tarea = {
    id: 3,
    proceso_actividad: "Carguío",
    area_frente: "Cantera",
    items: [{ id: 1, peligro: "Caída de rocas", banda_residual: "B" }],
  } as TareaParaLlenar;
  const cuerpo = {
    linea_base_id: 3,
    area_frente: "Cantera",
    requiere_petar: false,
    verificacion: { riesgos_criticos: { trabajos_altura: true } },
  };
  const uno = [{ id: MS, creado_en: HOY, cuerpo }];

  it("salen con su resultado; sin la tarea en el teléfono, sin aviso", () => {
    expect(ipercPorEnviar(uno, [tarea], null, true)[0]).toMatchObject({
      sin_enviar: true,
      area_frente: "Cantera",
      salida: "espera",
      salida_motivos: ["Trabajos en altura"],
    });
    expect(ipercPorEnviar(uno, null, null, true)[0].salida).toBeNull();
  });

  it("usan las reglas de la empresa, y el del líder no lleva aviso", () => {
    const reglas = { "riesgos_criticos.trabajos_altura": "sale" } as const;
    expect(ipercPorEnviar(uno, [tarea], reglas, true)[0].salida).toBe("sale");
    expect(ipercPorEnviar(uno, [tarea], null, false)[0].salida).toBeNull();
  });
});

describe("textos y unidad", () => {
  it("«Se avisó a tu líder» solo cuando ya se envió", () => {
    expect(detalleDelResultado("no_conduce", "enviado")).toContain("Se avisó a tu líder");
    for (const momento of ["por_enviar", "en_el_telefono"] as const) {
      expect(detalleDelResultado("no_conduce", momento)).not.toContain("Se avisó");
    }
    expect(detalleDelResultado("apto", "enviado")).toBe("Sigue con el checklist.");
    // Lo del líder lo ve SSOMA, no «su líder».
    for (const momento of ["por_enviar", "en_el_telefono", "enviado"] as const) {
      const delLider = detalleDelResultado("no_conduce", momento, quienLoRevisa("leader_mina2"));
      expect(delLider).toContain("SSOMA");
      expect(delLider).not.toContain("tu líder");
    }
    expect(quienLoRevisa("conductor_mina")).toBe("tu líder");
  });

  it("la copia del teléfono, que solo trae la placa, no parece un cambio de unidad", () => {
    const asignada = { equipo_id: 7, placa_codigo: "VQ-101" };
    const copia = { equipo_id: undefined as unknown as null, placa_codigo: "VQ-101" };
    expect(unidadCambiada([copia], asignada)).toBeNull();
    expect(unidadCambiada([{ ...copia, placa_codigo: "VQ-102" }], asignada)).toEqual(asignada);
  });
});
