import { z } from "zod";

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha con formato AAAA-MM-DD");

/** El día del que se pide el resumen de la jornada (en hora de Lima). */
export const jornadaSchema = z.object({ fecha: dia });
export type JornadaInput = z.infer<typeof jornadaSchema>;

/** El PDF de una persona; sin `usuarioId` es el propio. */
export const jornadaPdfSchema = z.object({ fecha: dia, usuarioId: z.string().uuid().optional() });
export type JornadaPdfInput = z.infer<typeof jornadaPdfSchema>;
