import { apiFetch } from "../../services/apiClient";

export async function llamarFirmas<T>(ruta: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/erp/firmas${ruta}`, init);
  const contenido: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const data =
      typeof contenido === "object" && contenido !== null
        ? (contenido as { message?: unknown; errors?: { message?: unknown }[] })
        : null;
    const mensaje =
      (typeof data?.message === "string" && data.message) ||
      (typeof data?.errors?.[0]?.message === "string" && data.errors[0].message) ||
      `No se pudo completar la acción (HTTP ${response.status}).`;
    throw new Error(mensaje);
  }
  if (contenido === null) throw new Error("El servidor devolvió una respuesta vacía.");
  return contenido as T;
}

export interface CredencialPersonal {
  id: string;
  credential_device_type: "singleDevice" | "multiDevice";
  credential_backed_up: boolean;
  creado_en: string;
}

export interface FirmaGuardada {
  registro_tipo: string;
  registro_id: string;
  usuario_id: string | null;
  usuario_nombre: string;
  usuario_email: string | null;
  firmado_en: string;
  metodo: "webauthn" | "dibujada";
  evidencia: { firmaPng?: string };
}

/** Fecha y hora de la firma, día primero y en la hora de Lima, sin depender del idioma del teléfono. */
export function fechaDeFirma(iso: string): string {
  return new Date(iso).toLocaleString("es-PE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Lima",
  });
}
