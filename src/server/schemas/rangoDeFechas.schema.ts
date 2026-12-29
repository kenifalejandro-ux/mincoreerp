import { z } from "zod";

export const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha con formato AAAA-MM-DD");

/** El rango de días de un resumen en PDF (hasta 92 días, ambos extremos incluidos). */
export const rangoDeFechasSchema = z
  .object({ desde: dia, hasta: dia })
  .refine((r) => r.desde <= r.hasta, { message: "«desde» no puede ser posterior a «hasta»" })
  .refine((r) => (Date.parse(r.hasta) - Date.parse(r.desde)) / 86_400_000 <= 92, {
    message: "El rango no puede pasar de 92 días",
  });
export type RangoDeFechasInput = z.infer<typeof rangoDeFechasSchema>;
