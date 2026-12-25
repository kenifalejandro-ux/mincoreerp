// client/src/components/iperc/ipercCelular.ts
//
// El IPERC que el conductor y el líder de mina llenan en el celular (#771), sin React para probarlo. Parte de una línea
// base APROBADA (los peligros y controles los define el supervisor); la persona responde cada peligro («Comprendo y
// cumpliré») y firma. El sistema nunca marca por ella: el envío se apaga hasta que cada peligro tenga su respuesta.
import { apiFetch } from "../../services/apiClient";

export interface PeligroParaLlenar {
  id: number;
  etapa_actividad: string;
  peligro: string;
  riesgo: string;
  medidas_control: string;
  /** La evaluación 5×5 de la línea base aprobada (ranking 1-25 y banda A/M/B), inicial y residual. */
  ranking_inicial: number;
  banda_inicial: string;
  ranking_residual: number;
  banda_residual: string;
}

export interface TareaParaLlenar {
  id: number;
  proceso_actividad: string;
  area_frente: string | null;
  items: PeligroParaLlenar[];
}

export interface IpercDeLaPersona {
  id: number;
  fecha: string;
  area_frente: string;
  estado: "borrador" | "aprobado" | "rechazado";
  creado_en: string;
  origen?: string;
  /** Cuándo firmó quien lo llenó; null = la firma está pendiente. */
  firmada_en: string | null;
  linea_base_id: number | null;
}

/** Las líneas base aprobadas con sus peligros. null = no se pudo leer (sin señal y sin copia guardada). */
export async function leerTareasParaLlenar(): Promise<TareaParaLlenar[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc/para-llenar");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** Los IPERC de la persona (el servidor ya entrega solo lo suyo). null = no se pudo leer. */
export async function leerMisIperc(): Promise<IpercDeLaPersona[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc?pageSize=20");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** «Comprendo y cumpliré», por peligro: id del peligro → lo marcó. */
export type Comprendidos = Record<number, boolean>;

/** ¿Se puede enviar? Hay tarea, un lugar y cada peligro respondido. Sin huecos. */
export function puedeEnviarIperc(
  tarea: TareaParaLlenar | null,
  lugar: string,
  comprendidos: Comprendidos
): boolean {
  if (!tarea || tarea.items.length === 0 || !lugar.trim()) return false;
  return tarea.items.every((p) => comprendidos[p.id] === true);
}

/** Cuántos peligros faltan por responder. */
export const faltanPorResponder = (tarea: TareaParaLlenar, comprendidos: Comprendidos) =>
  tarea.items.filter((p) => comprendidos[p.id] !== true).length;

/** El cuerpo que se envía. El servidor copia los textos de la línea base: aquí solo viajan los ids y las respuestas. */
export function cuerpoDelIperc(
  tarea: TareaParaLlenar,
  lugar: string,
  comprendidos: Comprendidos,
  clienteUuid: string,
  iniciadoEn: string
) {
  return {
    cliente_uuid: clienteUuid,
    origen: "celular" as const,
    tipo: "continuo" as const,
    area_frente: lugar.trim(),
    linea_base_id: tarea.id,
    iniciado_en: iniciadoEn,
    items: tarea.items.map((p) => ({
      linea_base_item_id: p.id,
      comprendido: comprendidos[p.id] === true,
    })),
  };
}

/** Cómo se ve el estado de un IPERC para quien lo llenó. */
export function estadoDelIperc(i: Pick<IpercDeLaPersona, "estado" | "firmada_en">): {
  texto: string;
  color: "g" | "a" | "r";
} {
  if (i.estado === "aprobado") return { texto: "Aprobado", color: "g" };
  if (i.estado === "rechazado") return { texto: "Rechazado", color: "r" };
  return i.firmada_en
    ? { texto: "Esperando aprobación", color: "a" }
    : { texto: "Falta tu firma", color: "a" };
}
