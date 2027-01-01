// client/src/components/jornada/ordenesDeMina.ts
//
// Las órdenes de trabajo que esperan algo de la gente de mina, sin React: qué le toca al líder en cada una y cómo se dice.
import { apiFetch } from "../../services/apiClient";

/** La orden de un checklist suyo que espera la firma de quien lo llenó. */
export interface OrdenPorFirmar {
  id: number;
  titulo: string;
  placa_codigo: string | null;
  activo_texto: string | null;
  creado_en: string;
}

/** La orden de su equipo que espera algo del líder. */
export interface OrdenPorConfirmar extends OrdenPorFirmar {
  conductor_id: string | null;
  conductor_nombre: string | null;
  por_recibir: boolean;
  firme: boolean;
  conductor_firmo: boolean;
  por_liberar: boolean;
}

/** Lo que cambia estas listas y se escucha en vivo (ver useEnVivo). */
export const EVENTOS_DE_ORDENES = [
  "ordenes_trabajo.creada",
  "ordenes_trabajo.actualizada",
  "ordenes_trabajo.estado_cambiado",
  "ordenes_trabajo.eliminada",
  "ordenes_trabajo.firmada",
] as const;

export const unidadDeLaOrden = (o: Pick<OrdenPorFirmar, "placa_codigo" | "activo_texto">) =>
  o.placa_codigo ?? o.activo_texto ?? "Sin unidad";

/** Qué le toca al líder con la recepción: `espera` = ya firmó y falta la firma de quien llenó el checklist. */
export function pasoDeRecepcion(
  o: Pick<OrdenPorConfirmar, "por_recibir" | "firme" | "conductor_firmo">
): "firmar" | "pasar" | "espera" | null {
  if (!o.por_recibir) return null;
  if (!o.firme) return "firmar";
  return o.conductor_firmo ? "pasar" : "espera";
}

/** ¿Puede hacer algo ahora? La que solo espera a su conductor se muestra, pero no se cuenta como pendiente suyo. */
export const leTocaAlLider = (o: OrdenPorConfirmar) =>
  o.por_liberar || (o.por_recibir && pasoDeRecepcion(o) !== "espera");

/** Las firmas que le faltan a esta persona. null = no se pudo leer (¿sin señal?). */
export async function leerOrdenesPorFirmar(): Promise<OrdenPorFirmar[] | null> {
  try {
    const res = await apiFetch("/api/erp/ordenes_trabajo/por-firmar");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}
