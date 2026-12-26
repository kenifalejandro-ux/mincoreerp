// client/src/components/iperc/ipercCelular.ts
//
// El IPERC que el conductor y el líder de mina llenan en el celular (#771), sin React para probarlo. Parte de una línea
// base APROBADA (los peligros y controles los define el supervisor); la persona responde cada peligro («Comprendo y
// cumpliré») y firma. El sistema nunca marca por ella: el envío se apaga hasta que cada peligro tenga su respuesta.
import {
  faltanPorVerificar,
  gruposAResponder,
  type Clasificacion,
  type OtrosTextos,
  type Verificacion,
} from "./formatoSic013";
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

/** La cabecera del formato que la persona llena: lo que el papel pide antes de la tabla de peligros. */
export interface DatosDelTrabajo {
  lugar: string;
  clasificacion: Clasificacion | "";
  /** «Indicar el PETS»: texto libre mientras no haya catálogo de PETS. */
  pets: string;
  /** «Además del PETS requiere PETAR»: null = sin responder (no se premarca). */
  requierePetar: boolean | null;
  ordenTrabajo: string;
  equipos: string;
  herramientas: string;
  materiales: string;
}

export const DATOS_VACIOS: DatosDelTrabajo = {
  lugar: "",
  clasificacion: "",
  pets: "",
  requierePetar: null,
  ordenTrabajo: "",
  equipos: "",
  herramientas: "",
  materiales: "",
};

/** ¿Está completa la cabecera? Lugar, clasificación y PETAR sí/no son obligatorios; lo demás se llena si aplica. */
export const datosCompletos = (d: DatosDelTrabajo) =>
  d.lugar.trim() !== "" && d.clasificacion !== "" && d.requierePetar !== null;

/** ¿Se puede enviar? Hay tarea, la cabecera completa, cada peligro respondido y cada verificación respondida. Sin huecos. */
export function puedeEnviarIperc(
  tarea: TareaParaLlenar | null,
  datos: DatosDelTrabajo,
  comprendidos: Comprendidos,
  verificacion: Verificacion,
  otros: OtrosTextos = {}
): boolean {
  if (!tarea || tarea.items.length === 0 || !datosCompletos(datos)) return false;
  if (faltanPorVerificar(verificacion, datos.requierePetar, otros) > 0) return false;
  return tarea.items.every((p) => comprendidos[p.id] === true);
}

/** Cuántos peligros faltan por responder. */
export const faltanPorResponder = (tarea: TareaParaLlenar, comprendidos: Comprendidos) =>
  tarea.items.filter((p) => comprendidos[p.id] !== true).length;

/** El cuerpo que se envía. El servidor copia los textos de la línea base: aquí solo viajan los ids y las respuestas. */
export function cuerpoDelIperc(
  tarea: TareaParaLlenar,
  datos: DatosDelTrabajo,
  comprendidos: Comprendidos,
  verificacion: Verificacion,
  clienteUuid: string,
  iniciadoEn: string,
  otros: OtrosTextos = {}
) {
  const opcional = (t: string) => (t.trim() === "" ? undefined : t.trim());
  return {
    cliente_uuid: clienteUuid,
    origen: "celular" as const,
    tipo: "continuo" as const,
    // El ÁREA del formato sale de la línea base; si no la trae, vale el lugar.
    area_frente: (tarea.area_frente ?? "").trim() || datos.lugar.trim(),
    lugar: datos.lugar.trim(),
    clasificacion: datos.clasificacion || undefined,
    pets: opcional(datos.pets),
    requiere_petar: datos.requierePetar ?? undefined,
    orden_trabajo: opcional(datos.ordenTrabajo),
    equipos_usados: opcional(datos.equipos),
    herramientas_usadas: opcional(datos.herramientas),
    materiales_usados: opcional(datos.materiales),
    // Si no lleva PETAR, las respuestas de ese grupo no viajan aunque se hayan tocado antes.
    verificacion: Object.fromEntries(
      gruposAResponder(datos.requierePetar)
        .filter((g) => verificacion[g.id])
        .map((g) => [g.id, verificacion[g.id]])
    ),
    // Lo escrito en las líneas «Otros:»; solo las que tienen texto y corresponden a un grupo que se respondió.
    verificacion_otros: Object.fromEntries(
      gruposAResponder(datos.requierePetar)
        .filter((g) => (otros[g.id] ?? "").trim() !== "")
        .map((g) => [g.id, otros[g.id].trim()])
    ),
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
