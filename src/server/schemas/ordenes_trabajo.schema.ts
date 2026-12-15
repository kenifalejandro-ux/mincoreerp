import { z } from "zod";

import { sanitizeSingleLine } from "./formulario";

// Una hora escrita a mano: puede ser pasada (la oficina la anota después) pero no futura. Cinco minutos
// de margen por el reloj de un equipo desfasado. El piso atrapa el año mal tecleado (0202), que además
// de dar una duración absurda rompía la restauración del respaldo.
const horaDelTrabajo = z
  .string()
  .datetime({ offset: true, message: "La hora no es válida" })
  .refine((v) => new Date(v).getTime() >= Date.UTC(2000, 0, 1), "Revisa el año de la hora")
  .refine((v) => new Date(v).getTime() <= Date.now() + 5 * 60 * 1000, "La hora es futura");

const textoDeTarea = z.string().trim().min(1, "Escribe la tarea").max(300);
const tareaNueva = z.object({ descripcion: textoDeTarea, hecha: z.boolean().default(false) });
const idDeTarea = z.number().int().positive().max(2_000_000_000);
const fechaDia = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha va como AAAA-MM-DD")
  .refine((v) => {
    const fecha = new Date(`${v}T00:00:00.000Z`);
    return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === v;
  }, "La fecha no existe");

export const cambiarTareasSchema = z.object({
  agregar: z.array(tareaNueva).max(50, "Una orden admite hasta 50 tareas").default([]),
  marcar: z
    .array(z.object({ id: idDeTarea, hecha: z.boolean() }))
    .max(50)
    .default([]),
  quitar: z.array(idDeTarea).max(50).default([]),
});
export type CambiarTareasInput = z.infer<typeof cambiarTareasSchema>;

// La orden es sobre la unidad de Flota (`equipo_id`), sobre un texto libre (`activo_texto`,
// «Horno 4») o sobre las dos: hace falta al menos una (migración 0190). `equipo_id` es INMUTABLE
// después de crear (no aparece en actualizarOrdenTrabajoSchema) -- mismo criterio que IPERC, que
// no permite editar campos estructurales después de creado, solo cambiar estado.
export const crearOrdenTrabajoSchema = z
  .object({
    // Lo genera el dispositivo con crypto.randomUUID() al abrir el modal,
    // online u offline (ver client/src/offline/). Opcional a propósito: sin
    // él, la creación se comporta igual que siempre. Con él, un reintento del
    // mismo envío no duplica (ver idempotentInsert.ts).
    cliente_uuid: z.string().uuid().optional(),
    equipo_id: z.number().int().positive().optional(),
    activo_texto: z.string().trim().max(150).optional(),
    titulo: z.string().trim().min(1, "Título requerido").max(200),
    descripcion: z.string().trim().max(2000).optional(),
    tipo: z.enum(["correctivo", "preventivo"]).default("correctivo"),
    prioridad: z.enum(["baja", "media", "alta", "urgente"]).default("media"),
    iperc_id: z.number().int().positive().optional(),
    fecha_programada: z.string().min(1).optional(),
    fecha_limite: fechaDia.optional(),
    // Dueño de la OT -- distinto de quién la abrió (ver migrations/0051).
    // Opcional: una OT puede crearse sin asignar todavía.
    asignado_a: z.string().uuid().optional(),
    // Al CREAR, una hora que no sirve se descarta (queda sin hora, se escribe después): la orden pudo
    // llenarse sin señal en un equipo con el reloj adelantado, y rechazarla la haría perder entera.
    inicio_en: horaDelTrabajo.optional().catch(undefined),
    unidad_no_opera: z.boolean().optional(),
    // Sin señal viajan con la orden, en el mismo envío.
    tareas: z.array(tareaNueva).max(50, "Una orden admite hasta 50 tareas").optional(),
  })
  .refine((o) => o.equipo_id !== undefined || (o.activo_texto ?? "") !== "", {
    message: "Indica la unidad o escribe el activo o lugar de la orden",
    path: ["activo_texto"],
  });

export type CrearOrdenTrabajoInput = z.infer<typeof crearOrdenTrabajoSchema>;

// PUT de campos no-estado -- ni equipo_id (inmutable) ni estado (tiene su
// propio endpoint con la máquina de estados). Mismo criterio que
// actualizarDocumentoSchema: sin .strict(), y los campos ausentes quedan
// en NULL/default en el repository, no "sin cambios".
export const actualizarOrdenTrabajoSchema = z.object({
  // Texto libre del activo o lugar: sí se puede corregir (la unidad no). Una orden SIN unidad no
  // puede quedarse sin texto (el repository lo rechaza con 400; el CHECK de 0190 lo respalda).
  activo_texto: z.string().trim().max(150).optional(),
  titulo: z.string().trim().min(1, "Título requerido").max(200),
  descripcion: z.string().trim().max(2000).optional(),
  tipo: z.enum(["correctivo", "preventivo"]),
  prioridad: z.enum(["baja", "media", "alta", "urgente"]),
  iperc_id: z.number().int().positive().optional(),
  fecha_programada: z.string().min(1).optional(),
  fecha_limite: fechaDia.nullable().optional(),
  // Omitirlo en un PUT lo deja en NULL (desasigna) -- mismo criterio que
  // iperc_id arriba.
  asignado_a: z.string().uuid().optional(),
  // Estos tres, en cambio, si no vienen NO cambian (quien reasigna no debe borrar las horas). La hora de
  // inicio se puede quitar con null; la de cierre solo se corrige, en una orden ya cerrada.
  inicio_en: horaDelTrabajo.nullable().optional(),
  fecha_cierre: horaDelTrabajo.optional(),
  unidad_no_opera: z.boolean().optional(),
});

export type ActualizarOrdenTrabajoInput = z.infer<typeof actualizarOrdenTrabajoSchema>;

// 'abierta' no es un destino válido -- es solo el default de creación, no
// una transición (ver la tabla de orígenes permitidos en
// OrdenesTrabajoRepository.cambiarEstado).
export const cambiarEstadoOrdenTrabajoSchema = z
  .object({
    estado: z.enum(["en_progreso", "completada", "cancelada"]),
    observaciones_cierre: z.string().trim().max(2000).optional(),
    inicio_en: horaDelTrabajo.optional(),
    // Sin ella, la de cierre es la del momento.
    fecha_cierre: horaDelTrabajo.optional(),
  })
  .refine((c) => c.fecha_cierre === undefined || c.estado !== "en_progreso", {
    message: "La hora de cierre solo se anota al completar o cancelar",
    path: ["fecha_cierre"],
  });

export type CambiarEstadoOrdenTrabajoInput = z.infer<typeof cambiarEstadoOrdenTrabajoSchema>;

/** Un filtro vacío en la dirección es «sin filtro». */
const opcional = <T extends z.ZodTypeAny>(esquema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), esquema.optional());

/** Filtros de la lista de órdenes (la paginación y `equipo_id` se leen aparte). */
export const filtrosDeOrdenesSchema = z.object({
  q: opcional(z.string().trim().max(80)),
  estado: opcional(z.enum(["abierta", "en_progreso", "completada", "cancelada"])),
  tipo: opcional(z.enum(["correctivo", "preventivo"])),
  prioridad: opcional(z.enum(["baja", "media", "alta", "urgente"])),
  asignado_a: opcional(z.string().uuid("Mecánico no válido")),
  sin_asignar: opcional(z.enum(["true", "false"])),
  por_conformar: opcional(z.enum(["true", "false"])),
  por_liberar: opcional(z.enum(["true", "false"])),
  area_id: opcional(z.coerce.number().int().positive().max(2_000_000_000)),
});
export type FiltrosDeOrdenesInput = z.infer<typeof filtrosDeOrdenesSchema>;

/** Asignar un mecánico (o quitarlo con null) O mandar la orden a un taller externo, una de las dos cosas. Quitar
 *  (`asignado_a: null`) saca también el taller. Hay que mandar una: un cuerpo vacío no desasigna. */
export const asignarOrdenSchema = z
  .object({
    asignado_a: z.string().uuid().nullable().optional(),
    taller_externo: z
      .string()
      .transform(sanitizeSingleLine)
      .pipe(z.string().min(2, "Escribe el nombre del taller").max(150))
      .optional(),
  })
  .refine((d) => (d.asignado_a === undefined) !== (d.taller_externo === undefined), {
    message: "Elige un mecánico o escribe el taller externo",
  });
export type AsignarOrdenInput = z.infer<typeof asignarOrdenSchema>;

/** Pausar una orden (con su motivo: queda «En espera») o reanudarla. */
export const pausaOrdenSchema = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("pausar"),
    motivo: z
      .string()
      .transform(sanitizeSingleLine)
      .pipe(z.string().min(3, "Escribe por qué se pausa").max(200)),
  }),
  z.object({ accion: z.literal("reanudar") }),
]);
export type PausaOrdenInput = z.infer<typeof pausaOrdenSchema>;

/** Un repuesto usado en la orden: del catálogo de Almacén (`repuesto_id`) o en texto libre (`descripcion`), no ambos. */
export const anotarRepuestoSchema = z
  .strictObject({
    /** Lo manda la pantalla al abrir el formulario: un reintento no anota la línea dos veces. */
    cliente_uuid: z.string().uuid(),
    repuesto_id: z.number().int().positive().max(2_147_483_647).optional(),
    descripcion: z
      .string()
      .transform(sanitizeSingleLine)
      .pipe(z.string().min(1, "Escribe qué repuesto es").max(200))
      .optional(),
    cantidad: z.number().int().min(1, "La cantidad es de al menos 1").max(100_000),
    /** Lo escrito a mano manda sobre el del catálogo; sin él, se fija al completar la orden. */
    precio_unitario: z
      .number()
      .min(0, "El precio no puede ser negativo")
      .max(9_999_999.99)
      .transform((n) => Math.round(n * 100) / 100)
      .nullable()
      .optional(),
  })
  .refine((r) => (r.repuesto_id === undefined) !== (r.descripcion === undefined), {
    message: "Elige un repuesto del catálogo o escribe uno, no los dos ni ninguno",
    path: ["repuesto_id"],
  });
export type AnotarRepuestoInput = z.infer<typeof anotarRepuestoSchema>;

/** Horas de taller de una orden (M14). `mecanico_id` opcional: una persona de la empresa. */
export const anotarHorasSchema = z.strictObject({
  cliente_uuid: z.string().uuid(),
  mecanico_id: z.string().uuid().nullable().optional(),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha va como AAAA-MM-DD"),
  // Se redondea ANTES de validar: 0.004 h quedaría en 0 y la base lo rechazaría con un 500.
  horas: z
    .number()
    .transform((n) => Math.round(n * 100) / 100)
    .pipe(z.number().gt(0, "Las horas son más de 0").max(24, "Un día tiene 24 horas")),
  nota: z
    .string()
    .transform(sanitizeSingleLine)
    .pipe(z.string().max(200))
    .optional()
    .transform((v) => v || null),
});
export type AnotarHorasInput = z.infer<typeof anotarHorasSchema>;

/** Un servicio externo de una orden (M14): el proveedor se escribe a mano. Monto en soles. */
export const anotarServicioSchema = z.strictObject({
  cliente_uuid: z.string().uuid(),
  descripcion: z
    .string()
    .transform(sanitizeSingleLine)
    .pipe(z.string().min(1, "Escribe qué servicio fue").max(200)),
  proveedor: z
    .string()
    .transform(sanitizeSingleLine)
    .pipe(z.string().max(150))
    .optional()
    .transform((v) => v || null),
  monto: z
    .number()
    .min(0, "El monto no puede ser negativo")
    .max(9_999_999_999.99)
    .transform((n) => Math.round(n * 100) / 100),
});
export type AnotarServicioInput = z.infer<typeof anotarServicioSchema>;

/** El buscador del catálogo dentro de la orden. */
export const buscarCatalogoSchema = z.strictObject({
  q: z
    .string()
    .transform(sanitizeSingleLine)
    .pipe(z.string().max(60))
    .optional()
    .transform((v) => v ?? ""),
});
export type BuscarCatalogoInput = z.infer<typeof buscarCatalogoSchema>;
