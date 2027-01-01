// client/src/components/jornada/unidadAsignada.ts
//
// La unidad que Equipos le asignó a quien llena «Mi jornada» (#764): se propone en la fatiga y en el checklist, y si
// la persona elige otra se le dice que se avisará (el servidor deja el aviso en el registro, ver
// src/server/services/unidadAsignada.service.ts: la misma regla, aquí solo para decírselo antes de enviar).
import { apiFetch } from "../../services/apiClient";

export interface UnidadAsignada {
  equipo_id: number;
  placa_codigo: string;
}

const claveCache = (usuarioId: string) => `unidad-asignada:${usuarioId}`;

/** La última unidad asignada que se supo en este teléfono: sin señal, «Mi jornada» sigue proponiéndola. */
export function unidadAsignadaGuardada(usuarioId: string | undefined): UnidadAsignada | null {
  if (!usuarioId) return null;
  try {
    const crudo = localStorage.getItem(claveCache(usuarioId));
    return crudo ? (JSON.parse(crudo) as UnidadAsignada) : null;
  } catch {
    return null;
  }
}

function guardar(usuarioId: string, unidad: UnidadAsignada | null) {
  try {
    if (unidad) localStorage.setItem(claveCache(usuarioId), JSON.stringify(unidad));
    else localStorage.removeItem(claveCache(usuarioId));
  } catch {
    // Sin almacenamiento (modo privado): solo se pierde la propuesta sin señal.
  }
}

/** Lee la unidad asignada, por la ruta del módulo que la pide. `undefined` = no se pudo leer (sin señal): se queda lo que había. `null` = no tiene. */
export async function leerUnidadAsignada(
  usuarioId: string | undefined,
  ruta = "/api/erp/checklists/mi-unidad"
): Promise<UnidadAsignada | null | undefined> {
  if (!usuarioId) return undefined;
  try {
    const res = await apiFetch(ruta);
    if (!res.ok) return undefined;
    const cuerpo = await res.json();
    const d = cuerpo?.data;
    const unidad: UnidadAsignada | null =
      d && d.equipo_id != null
        ? { equipo_id: Number(d.equipo_id), placa_codigo: String(d.placa_codigo ?? "") }
        : null;
    guardar(usuarioId, unidad);
    return unidad;
  } catch {
    return undefined;
  }
}

export type AvisoDeUnidad =
  { tipo: "propia"; texto: string } | { tipo: "distinta" | "sin_registrar"; texto: string };

/** Lo que se le dice a la persona según la unidad que eligió. null = nada que decir. */
export function avisoDeLaUnidad(
  asignada: UnidadAsignada | null,
  equipoId: string,
  activoTexto: string,
  deUnLider = false
): AvisoDeUnidad | null {
  // Lo del líder no lo ve otro líder: va a SSOMA y a oficina.
  const alLider = deUnLider ? "" : "a tu líder y ";
  if (!equipoId) {
    return activoTexto.trim()
      ? {
          tipo: "sin_registrar",
          texto: `Esa unidad no está registrada. Se avisa a oficina para que la cree, y se avisa también ${alLider}a SSOMA.`,
        }
      : null;
  }
  if (!asignada) return null;
  if (Number(equipoId) === asignada.equipo_id) {
    return { tipo: "propia", texto: `Es tu unidad asignada: ${asignada.placa_codigo}.` };
  }
  return {
    tipo: "distinta",
    texto: `No es tu unidad asignada (${asignada.placa_codigo}). Se avisa ${deUnLider ? "" : "a tu líder, "}a SSOMA y a oficina.`,
  };
}

/** El motivo que viaja con el registro: solo si hay aviso (la unidad no es la asignada o no está registrada). */
export function motivoParaEnviar(
  conUnidades: boolean,
  asignada: UnidadAsignada | null,
  equipoId: string,
  activoTexto: string,
  motivo: string
): string | undefined {
  if (!conUnidades) return undefined;
  const aviso = avisoDeLaUnidad(asignada, equipoId, activoTexto);
  if (!aviso || aviso.tipo === "propia") return undefined;
  return motivo.trim() || undefined;
}
