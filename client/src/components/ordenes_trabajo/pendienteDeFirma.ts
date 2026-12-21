// Qué firma le falta a quien mira una orden de falla (para el aviso de la tarjeta). Sin React, para probarlo.
import { esLider } from "../../modules/rolesDeLider";

export interface PasosParaAviso {
  recepcion: "lider" | "jefe";
  conductor: { id: string; nombre: string };
  conductor_firmo_en: string | null;
  lider_firmo_en: string | null;
  pasada_al_jefe_en: string | null;
}

/** Qué le falta a esta persona; null = nada. */
export function pendienteDe(
  pasos: PasosParaAviso,
  usuario: { id: string; rol: string } | null | undefined
): string | null {
  if (!usuario) return null;
  const faltas: string[] = [];
  if (!pasos.conductor_firmo_en && pasos.conductor.id === usuario.id) {
    faltas.push("tu firma de confirmación");
  }
  if (esLider(usuario.rol) && pasos.recepcion === "lider" && !pasos.pasada_al_jefe_en) {
    faltas.push(pasos.lider_firmo_en ? "pasarla al jefe" : "tu firma de recepción");
  }
  return faltas.length > 0 ? `Falta ${faltas.join(" y ")}` : null;
}

/** Lo que falta para que el taller pueda COMPLETAR la orden (para el mecánico, que no firma); null = nada. */
export function faltaParaCompletar(pasos: PasosParaAviso): string | null {
  return pasos.conductor_firmo_en
    ? null
    : `Para completarla falta la firma de ${pasos.conductor.nombre}, que llenó el checklist`;
}
