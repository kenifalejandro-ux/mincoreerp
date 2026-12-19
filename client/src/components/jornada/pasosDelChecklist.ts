// client/src/components/jornada/pasosDelChecklist.ts
//
// Las reglas del checklist por pasos del celular (conductor y líder de mina), sin React: qué falta responder,
// qué falla necesita su foto y qué pasa con la unidad según lo que se marcó.
//
// Las respuestas, las fotos y el envío son los de siempre (ver checklists/registro.ts y fotosDeFalla.ts): aquí
// solo se decide cuándo se puede pasar al paso siguiente.
import { respuestaInicial, type Respuesta } from "../checklists/registro";

export interface PreguntaDelFormato {
  id: number;
  descripcion: string;
  critica?: boolean;
}

export type RespuestasPorPregunta = Record<number, { estado: Respuesta; observacion: string }>;

/** La respuesta de una pregunta: la elegida o, si no se tocó, la inicial (las críticas nacen sin responder). */
export function respuestaDe(p: PreguntaDelFormato, r: RespuestasPorPregunta): Respuesta {
  return r[p.id]?.estado ?? respuestaInicial(p.critica);
}

/** Las críticas que todavía no tienen respuesta: sin ellas no se pasa a revisar. */
export function criticasSinResponder(
  preguntas: PreguntaDelFormato[],
  r: RespuestasPorPregunta
): PreguntaDelFormato[] {
  return preguntas.filter((p) => p.critica && respuestaDe(p, r) === "");
}

/** Las críticas marcadas «malo» sin su foto: es la evidencia de la falla, así que es obligatoria. En las demás
 *  fallas la foto es opcional. */
export function criticasSinFoto(
  preguntas: PreguntaDelFormato[],
  r: RespuestasPorPregunta,
  fotos: Record<number, unknown>
): PreguntaDelFormato[] {
  return preguntas.filter((p) => p.critica && respuestaDe(p, r) === "malo" && !fotos[p.id]);
}

export interface ResumenDeFallas {
  criticas: PreguntaDelFormato[];
  menores: PreguntaDelFormato[];
}

export function resumenDeFallas(
  preguntas: PreguntaDelFormato[],
  r: RespuestasPorPregunta
): ResumenDeFallas {
  const malas = preguntas.filter((p) => respuestaDe(p, r) === "malo");
  return { criticas: malas.filter((p) => p.critica), menores: malas.filter((p) => !p.critica) };
}

/** Lo que va a pasar con la unidad al enviar, dicho antes de enviar. El servidor es el que decide de verdad. */
export function consecuenciaDeEnviar(f: ResumenDeFallas): {
  texto: string;
  color: "g" | "a" | "r";
} {
  if (f.criticas.length > 0) {
    return {
      texto: "Falló un punto crítico: la unidad queda detenida y se crea una orden de trabajo.",
      color: "r",
    };
  }
  if (f.menores.length > 0) {
    return {
      texto: "Hay una falla menor: la unidad espera a que autoricen su salida.",
      color: "a",
    };
  }
  return { texto: "Sin fallas: la unidad queda apta.", color: "g" };
}

/** El turno por la hora: de mañana A, de tarde B (se puede cambiar). */
export function turnoSegunLaHora(ahora: Date = new Date()): "A" | "B" {
  return ahora.getHours() < 14 ? "A" : "B";
}
