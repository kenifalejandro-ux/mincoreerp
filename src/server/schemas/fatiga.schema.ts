import { z } from "zod";
import { dia } from "./rangoDeFechas.schema";

import { LICENCIAS, PREGUNTAS_DE_FATIGA } from "../../modules/fatiga/fatiga.formato";

const respuestaSchema = z.object({
  respuesta: z.enum(["si", "no"]),
  detalle: z.string().trim().max(500).nullish(),
});

/** El test completo: las 8 respuestas en orden. Quien responde «sí» a medicamentos o a otra molestia dice cuál. */
export const crearFatigaSchema = z
  .object({
    // Lo genera el dispositivo al enviar, con o sin señal: un reintento del mismo envío no duplica.
    cliente_uuid: z.string().uuid().optional(),
    equipo_id: z.number().int().positive().optional(),
    activo_texto: z.string().trim().max(120).optional(),
    // Por qué no es la unidad asignada (opcional): va en el aviso que ven líder, SSOMA y oficina.
    unidad_motivo: z.string().trim().max(300).optional(),
    licencia: z.enum(LICENCIAS),
    respuestas: z.array(respuestaSchema).length(8, "El test tiene 8 preguntas"),
  })
  .superRefine((datos, ctx) => {
    PREGUNTAS_DE_FATIGA.forEach((p, i) => {
      const r = datos.respuestas[i];
      if (p.detalleSiSi && r?.respuesta === "si" && !r.detalle?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["respuestas", i, "detalle"],
          message: `Pregunta ${p.n}: detalla cuál`,
        });
      }
    });
  });
export type CrearFatigaInput = z.infer<typeof crearFatigaSchema>;

/** Filtros de la lista. `revision=pendiente`: lo de la última semana que todavía no tiene la revisión de arriba.
 *  `revision=mia`: de eso, lo que le toca firmar a quien consulta (#776). */
export const filtrosDeFatigaSchema = z.object({
  /** `alerta` = todo lo que no es «apto»: quien no conduce o necesita evaluación médica. */
  resultado: z.enum(["apto", "no_conduce", "evaluacion_medica", "alerta"]).optional(),
  revision: z.enum(["pendiente", "mia"]).optional(),
  /** Días de Lima, ambos incluidos, y quién la llenó (#776). */
  desde: dia.optional(),
  hasta: dia.optional(),
  usuario_id: z.string().uuid().optional(),
});
export type FiltrosDeFatigaInput = z.infer<typeof filtrosDeFatigaSchema>;
