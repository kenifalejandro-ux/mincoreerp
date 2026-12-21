// Qué dice la orden sobre la liberación de la unidad (F5), sin React, para probarlo.
import { esLider } from "../../modules/rolesDeLider";

export interface OrdenParaLiberar {
  estado: string;
  requiere_conformidad?: boolean;
  conformidad_en?: string | null;
  requiere_liberacion?: boolean;
  liberada_en?: string | null;
  liberada_por_nombre?: string | null;
}

export type EstadoDeLiberacion =
  | { tipo: "ninguna" }
  | { tipo: "espera_conformidad" }
  | { tipo: "por_liberar" }
  | { tipo: "liberada"; por: string | null; en: string };

/** `ninguna`: la orden no pide liberación (regla apagada al completarse, o aún sin completar). */
export function estadoDeLiberacion(o: OrdenParaLiberar): EstadoDeLiberacion {
  if (o.estado !== "completada" || !o.requiere_liberacion) return { tipo: "ninguna" };
  if (o.liberada_en)
    return { tipo: "liberada", por: o.liberada_por_nombre ?? null, en: o.liberada_en };
  if (o.requiere_conformidad && !o.conformidad_en) return { tipo: "espera_conformidad" };
  return { tipo: "por_liberar" };
}

/** Solo el líder (y el administrador) pulsan el botón; el servidor decide si la orden es de su alcance. */
export const puedeLiberar = (usuario: { rol: string } | null | undefined) =>
  esLider(usuario?.rol) || usuario?.rol === "admin";
