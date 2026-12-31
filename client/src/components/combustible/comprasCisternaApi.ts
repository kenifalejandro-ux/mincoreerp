// Las llamadas sobre una compra de cisterna que usa «Gestión de operaciones» desde más de una pantalla.
import { apiFetch } from "../../services/apiClient";
import { mensajeDeError } from "../../utils/mensajeDeError";

/** La cancha la ve antes del día. Devuelve el mensaje de error, o null si quedó habilitada. */
export async function habilitarCompra(id: string): Promise<string | null> {
  try {
    const res = await apiFetch(`/api/erp/combustible/compras-cisterna/${id}/habilitar`, {
      method: "PATCH",
    });
    if (res.ok) return null;
    return mensajeDeError(await res.json().catch(() => ({})), "No se pudo habilitar.");
  } catch {
    return "Sin señal: no se pudo habilitar.";
  }
}
