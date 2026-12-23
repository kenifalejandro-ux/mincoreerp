/** src/modules/fatiga/fatiga.formato.ts
 *
 * El test de fatiga y somnolencia de Cushuro (FORM-SIG-SIC-22): sus 8 preguntas y la regla del resultado. El
 * servidor calcula el resultado con las respuestas; el dispositivo no decide si alguien puede conducir.
 *
 *   «no_conduce»         descanso menor a 7 h (1), sueño ahora (2), problemas personales (4) o síntomas en la
 *                        última semana (5): no conduce, se paraliza su actividad del día.
 *   «evaluacion_medica»  medicamentos (3) u otra molestia de salud sin atención (6): pasa por evaluación médica.
 *   «apto»               ninguna de las anteriores. Las preguntas 7 y 8 se registran pero no cambian el resultado.
 */
export const FORMATO_DE_FATIGA = "FORM-SIG-SIC-22";
export const LICENCIAS = ["A-I", "A-IIa", "A-IIb", "A-IIIa", "A-IIIb"] as const;

export type Respuesta = "si" | "no";
export type ResultadoDeFatiga = "apto" | "no_conduce" | "evaluacion_medica";

export interface PreguntaDeFatiga {
  n: number;
  texto: string;
  /** Con qué respuesta la pregunta pesa en el resultado, y cómo. */
  pesa: { con: Respuesta; da: "no_conduce" | "evaluacion_medica" } | null;
  /** El detalle es obligatorio si se responde «sí» (medicamentos, molestia de salud). */
  detalleSiSi: boolean;
  /** Admite un detalle escrito, aunque no sea obligatorio. */
  admiteDetalle: boolean;
}

export const PREGUNTAS_DE_FATIGA: readonly PreguntaDeFatiga[] = [
  {
    n: 1,
    texto: "¿Has descansado 7 horas consecutivas antes de tu jornada laboral?",
    pesa: { con: "no", da: "no_conduce" },
    detalleSiSi: false,
    admiteDetalle: false,
  },
  {
    n: 2,
    texto: "¿Tienes o sientes sueño ahora?",
    pesa: { con: "si", da: "no_conduce" },
    detalleSiSi: false,
    admiteDetalle: false,
  },
  {
    n: 3,
    texto:
      "¿Has ingerido medicamentos durante el día u horas previas al servicio? Si es afirmativo, detalla cuáles.",
    pesa: { con: "si", da: "evaluacion_medica" },
    detalleSiSi: true,
    admiteDetalle: true,
  },
  {
    n: 4,
    texto:
      "En los dos últimos días, ¿has tenido problemas personales en casa o con alguien del trabajo que dificulten tu concentración o interrumpan tu sueño?",
    pesa: { con: "si", da: "no_conduce" },
    detalleSiSi: false,
    admiteDetalle: false,
  },
  {
    n: 5,
    texto:
      "¿Tienes o sientes sueño, cansancio, te tiemblan los párpados, tienes temblor en piernas o brazos o bostezos constantes durante la última semana?",
    pesa: { con: "si", da: "no_conduce" },
    detalleSiSi: false,
    admiteDetalle: false,
  },
  {
    n: 6,
    texto: "¿Tienes o sientes otra molestia de salud que no haya recibido atención? Especifica.",
    pesa: { con: "si", da: "evaluacion_medica" },
    detalleSiSi: true,
    admiteDetalle: true,
  },
  {
    n: 7,
    texto:
      "¿Has hecho actividad física o ejercicio más de lo habitual antes de tu turno de trabajo?",
    pesa: null,
    detalleSiSi: false,
    admiteDetalle: false,
  },
  {
    n: 8,
    texto: "En caso de sentir fatiga o somnolencia, ¿sabes lo que tienes que hacer? Detalla.",
    pesa: null,
    detalleSiSi: false,
    admiteDetalle: true,
  },
];

export interface RespuestaDeFatiga {
  respuesta: Respuesta;
  detalle?: string | null;
}

/** El resultado del test: lo que detiene gana a la evaluación médica, y esta a «apto». */
export function resultadoDeFatiga(respuestas: readonly RespuestaDeFatiga[]): ResultadoDeFatiga {
  let resultado: ResultadoDeFatiga = "apto";
  PREGUNTAS_DE_FATIGA.forEach((p, i) => {
    if (!p.pesa || respuestas[i]?.respuesta !== p.pesa.con) return;
    if (p.pesa.da === "no_conduce") resultado = "no_conduce";
    else if (resultado === "apto") resultado = "evaluacion_medica";
  });
  return resultado;
}
