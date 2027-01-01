// client/src/components/jornada/fatigaDeLaJornada.ts
//
// El test de fatiga y somnolencia del celular (FORM-SIG-SIC-22), sin React: las 8 preguntas, qué resultado da cada
// respuesta y cómo queda la jornada del día. Las preguntas y la regla son un espejo de las del servidor
// (src/modules/fatiga/fatiga.formato.ts) porque el test se llena también SIN señal; tests/fatiga-cliente.test.ts
// falla si alguna de las dos cambia sin la otra. Quien decide el resultado es el servidor: aquí solo se adelanta
// para que la persona vea qué le va a pasar antes de enviar.
import { deLaJornada, type ColorDeEstado } from "./jornadaAcceso";
import { vigenteDesde, type Turno } from "./jornadaTurnos";

export type RespuestaDeFatiga = "si" | "no";
export type ResultadoDeFatiga = "apto" | "no_conduce" | "evaluacion_medica";

export const LICENCIAS = ["A-I", "A-IIa", "A-IIb", "A-IIIa", "A-IIIb"] as const;

export interface PreguntaDeFatiga {
  n: number;
  texto: string;
  pesa: { con: RespuestaDeFatiga; da: "no_conduce" | "evaluacion_medica" } | null;
  detalleSiSi: boolean;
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

export interface RespuestaEscrita {
  respuesta: RespuestaDeFatiga;
  detalle?: string | null;
}

/** El resultado que le tocaría con estas respuestas (lo que detiene gana a la evaluación médica). */
export function resultadoDeFatiga(
  respuestas: readonly (RespuestaEscrita | undefined)[]
): ResultadoDeFatiga {
  let resultado: ResultadoDeFatiga = "apto";
  PREGUNTAS_DE_FATIGA.forEach((p, i) => {
    if (!p.pesa || respuestas[i]?.respuesta !== p.pesa.con) return;
    if (p.pesa.da === "no_conduce") resultado = "no_conduce";
    else if (resultado === "apto") resultado = "evaluacion_medica";
  });
  return resultado;
}

/** Lo que falta para poder pasar de la pregunta `i`: responder y, si dijo «sí» a medicamentos o a otra molestia,
 *  decir cuál. Devuelve el aviso, o null si puede seguir. */
export function faltaEnLaPregunta(i: number, r: RespuestaEscrita | undefined): string | null {
  const p = PREGUNTAS_DE_FATIGA[i];
  if (!r) return "Elige Sí o No.";
  if (p.detalleSiSi && r.respuesta === "si" && !r.detalle?.trim()) return "Escribe cuál.";
  return null;
}

/** ¿Tocar esta respuesta pasa solo a la siguiente pregunta (#769)? No, si es la última (esa pide «Revisar»: un toque
 *  de más no manda el test) ni si la respuesta pide un detalle que escribir (el «Sí» de medicamentos o molestia). */
export function avanzaSola(i: number, respuesta: "si" | "no"): boolean {
  if (i >= PREGUNTAS_DE_FATIGA.length - 1) return false;
  const p = PREGUNTAS_DE_FATIGA[i];
  return !(p.admiteDetalle && (!p.detalleSiSi || respuesta === "si"));
}

/** Lo que dice el celular de cada resultado. */
export const TEXTO_DEL_RESULTADO: Record<
  ResultadoDeFatiga,
  { titulo: string; detalle: string; color: ColorDeEstado }
> = {
  apto: {
    titulo: "Estás apto para conducir",
    detalle: "Sigue con el checklist.",
    color: "g",
  },
  no_conduce: {
    titulo: "Hoy no conduces",
    detalle: "Paraliza tu actividad del día.",
    color: "r",
  },
  evaluacion_medica: {
    titulo: "Necesitas evaluación médica",
    detalle: "Debes pasar por evaluación médica antes de conducir.",
    color: "a",
  },
};

/** El detalle con el aviso a quien la revisa (`aQuien`, ver quienLoRevisa) dicho como es: sin señal, el aviso todavía no
 *  salió del teléfono. */
export function detalleDelResultado(
  r: ResultadoDeFatiga,
  momento: "por_enviar" | "en_el_telefono" | "enviado",
  aQuien: string = "tu líder"
): string {
  const { detalle } = TEXTO_DEL_RESULTADO[r];
  if (r === "apto") return detalle;
  const aviso = {
    por_enviar: `Al enviarlo se avisa a ${aQuien}.`,
    en_el_telefono: `Avísale tú a ${aQuien}: por aquí le llega cuando vuelva la señal.`,
    enviado: `Se avisó a ${aQuien}.`,
  }[momento];
  return `${detalle} ${aviso}`;
}

export interface FatigaDeLaJornada {
  id?: number;
  resultado: ResultadoDeFatiga;
  creado_en: string;
  /** Cuándo llegó, si se llenó sin señal. */
  recibido_en?: string | null;
  /** Quién la llenó. Las del propio test vienen sin esto (solo se leen las suyas); al líder le llegan también las de
   *  su equipo. */
  usuario_id?: string;
  usuario_nombre?: string;
  /** Quién la revisa y si ya lo hizo (solo en lo que llega del servidor). */
  revisa?: "lider" | "ssoma";
  revision?: { firmado_en: string; por_nombre: string } | null;
  /** Cuándo la firmó quien la llenó; null = falta su firma. */
  firmada_en?: string | null;
  /** Se llenó sin señal y sigue en el teléfono (ver enElTelefono.ts). */
  sin_enviar?: boolean;
}

/** Las fatigas de la gente del líder que hoy no están aptas (la última de cada persona). Lo suyo no cuenta: su fatiga la
 *  revisa SSOMA. Las que esperan su firma las entrega el servidor (ver porConfirmar.ts). */
export function fatigasDelEquipo(
  lista: readonly FatigaDeLaJornada[],
  miId: string | undefined,
  ahora: Date = new Date(),
  turnos: readonly Turno[] = []
): { alertasDeHoy: FatigaDeLaJornada[] } {
  const ajenas = lista.filter((f) => f.usuario_id && f.usuario_id !== miId);
  // «De hoy», sin cortar a las 00:00 una noche que sigue abierta (#813).
  const desde = vigenteDesde(ahora, turnos);
  const ultimaDeCadaUno = new Map<string, FatigaDeLaJornada>();
  for (const f of [...ajenas].sort(
    (a, b) => new Date(a.creado_en).getTime() - new Date(b.creado_en).getTime()
  )) {
    if (new Date(f.creado_en).getTime() >= desde) ultimaDeCadaUno.set(f.usuario_id as string, f);
  }
  return {
    alertasDeHoy: [...ultimaDeCadaUno.values()].filter((f) => f.resultado !== "apto"),
  };
}

export interface EstadoDeLaFatiga {
  /** null = no se hizo hoy. */
  resultado: ResultadoDeFatiga | null;
  texto: string;
  color: ColorDeEstado;
}

/** Cómo está la fatiga de hoy según la más reciente. Sin ninguna, «Pendiente». */
export function estadoDeLaFatiga(
  lista: readonly FatigaDeLaJornada[],
  ahora: Date = new Date(),
  turnos: readonly Turno[] = [],
  otros: readonly string[] = []
): EstadoDeLaFatiga {
  const ultima = deLaJornada(lista, ahora, turnos, otros).sort(
    (a, b) => new Date(b.creado_en).getTime() - new Date(a.creado_en).getTime()
  )[0];
  if (!ultima) return { resultado: null, texto: "Pendiente", color: "m" };
  const textos: Record<ResultadoDeFatiga, string> = {
    apto: "Apto",
    no_conduce: "No conduces hoy",
    evaluacion_medica: "Evaluación médica",
  };
  return {
    resultado: ultima.resultado,
    texto: textos[ultima.resultado],
    color: TEXTO_DEL_RESULTADO[ultima.resultado].color,
  };
}

/** ¿Puede empezar el checklist? Sin el módulo, o sin poder leer la fatiga (sin señal), no se bloquea nada. Con la
 *  lista leída: solo después de una fatiga apta. */
export function puedeEmpezarElChecklist(
  conFatiga: boolean,
  lista: readonly FatigaDeLaJornada[] | null,
  ahora: Date = new Date(),
  turnos: readonly Turno[] = [],
  otros: readonly string[] = []
): boolean {
  if (!conFatiga || lista === null) return true;
  return estadoDeLaFatiga(lista, ahora, turnos, otros).resultado === "apto";
}
