/** src/server/schemas/mantenimientoProgramacion.schema.ts
 *
 * Validación de los servicios de preventivo programados y de las fechas del calendario (M10). */
import { z } from "zod";

import { sanitizeSingleLine } from "./formulario";

/** Antes de esto es un año mal escrito. */
const DESDE = Date.UTC(2000, 0, 1);
const DIA_MS = 24 * 60 * 60 * 1000;
/** Lo más lejos que se mira o se programa: un año y un poco más. */
export const MAX_DIAS_ADELANTE = 400;
/** Lo más ancho que se pide al calendario de una vez (5 semanas con holgura). */
export const MAX_DIAS_DEL_CALENDARIO = 92;

/** «2026-12-01», y que el día exista (el 31 de febrero no). */
export const fechaDelDia = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida")
  .refine((v) => {
    const t = Date.parse(`${v}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v && t >= DESDE;
  }, "La fecha no es válida");

/** Milisegundos de un día «YYYY-MM-DD» (en UTC, solo para restar fechas). */
export const msDelDia = (v: string) => Date.parse(`${v}T00:00:00Z`);

const entero = z.number().int().positive().max(2_147_483_647);

export const programarServicioSchema = z.strictObject({
  /** Lo manda la pantalla al abrir el formulario: un reintento no programa el servicio dos veces. */
  cliente_uuid: z.string().uuid(),
  equipo_id: entero,
  /** Si no viene, el que toca. */
  nivel: z.number().int().min(1).max(3).optional(),
  fecha: fechaDelDia,
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "La hora no es válida"),
  lugar: z
    .string()
    .transform(sanitizeSingleLine)
    .pipe(z.string().min(1, "Escribe el lugar").max(100)),
  duracion_horas: z.number().int().min(1).max(72),
  /** El mecánico; sin él, la orden queda sin asignar. */
  asignado_a: z.string().uuid().optional(),
});
export type ProgramarServicioInput = z.infer<typeof programarServicioSchema>;

export const filtrosDelCalendarioSchema = z
  .strictObject({ desde: fechaDelDia, hasta: fechaDelDia })
  .refine((f) => msDelDia(f.hasta) >= msDelDia(f.desde), {
    message: "«hasta» no puede ser antes que «desde»",
    path: ["hasta"],
  })
  .refine((f) => (msDelDia(f.hasta) - msDelDia(f.desde)) / DIA_MS <= MAX_DIAS_DEL_CALENDARIO, {
    message: `El calendario no pasa de ${MAX_DIAS_DEL_CALENDARIO} días`,
    path: ["hasta"],
  });
export type FiltrosDelCalendarioInput = z.infer<typeof filtrosDelCalendarioSchema>;
