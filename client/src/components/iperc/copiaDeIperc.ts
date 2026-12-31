// client/src/components/iperc/copiaDeIperc.ts
//
// Lo del IPERC que queda en el teléfono para verlo sin señal, sin React: la última lista de «Mis IPERC», las reglas de
// salida de la empresa (#817) y los que se llenaron sin señal y siguen por enviar.
import type { IpercDeLaPersona, TareaParaLlenar } from "./ipercCelular";
import { calcularSalida, type ReglasDeSalida } from "./salida";
import { apiFetch } from "../../services/apiClient";
import type { IpercEnElTelefono } from "../jornada/enElTelefono";

function leer<T>(clave: string, sirve: (x: unknown) => boolean): T | null {
  try {
    const leido = JSON.parse(localStorage.getItem(clave) ?? "null");
    return sirve(leido) ? (leido as T) : null;
  } catch {
    return null;
  }
}
function guardar(clave: string, valor: unknown) {
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // Sin espacio o en modo privado: solo se pierde la copia para ver sin señal.
  }
}

const claveDeMios = (usuarioId: string) => `mincore.misIperc.${usuarioId}`;
export const copiaDeMisIperc = (usuarioId: string) =>
  leer<IpercDeLaPersona[]>(claveDeMios(usuarioId), Array.isArray);
export const guardarMisIperc = (usuarioId: string, lista: IpercDeLaPersona[]) =>
  guardar(claveDeMios(usuarioId), lista);

const claveDeReglas = (usuarioId: string) => `mincore.reglasSalida.${usuarioId}`;
export const copiaDeReglas = (usuarioId: string) =>
  leer<ReglasDeSalida>(claveDeReglas(usuarioId), (x) => !!x && typeof x === "object");

export const RUTA_DE_REGLAS = "/api/erp/iperc/reglas-salida";

/** Lee las reglas de la empresa y las deja en el teléfono. null = no se pudo leer. */
export async function bajarReglas(usuarioId: string): Promise<ReglasDeSalida | null> {
  try {
    const res = await apiFetch(RUTA_DE_REGLAS);
    if (!res.ok) return null;
    const { reglas } = await res.json();
    if (!reglas) return null;
    guardar(claveDeReglas(usuarioId), reglas);
    return reglas;
  } catch {
    return null;
  }
}

/** Los que siguen por enviar, como los demás de la lista y con el mismo resultado que se leyó al llenarlos. */
export function ipercPorEnviar(
  enElTelefono: readonly IpercEnElTelefono[],
  tareas: readonly TareaParaLlenar[] | null,
  reglas: ReglasDeSalida | null,
  /** Solo el del conductor de mina dice si puede empezar (#803). */
  conSalida: boolean
): IpercDeLaPersona[] {
  return enElTelefono.map(({ id, creado_en, cuerpo }) => {
    const tarea = tareas?.find((t) => t.id === cuerpo.linea_base_id);
    const resultado =
      conSalida && tarea
        ? calcularSalida(
            cuerpo.verificacion as Parameters<typeof calcularSalida>[0],
            cuerpo.requiere_petar as boolean | undefined,
            tarea.items,
            reglas ?? undefined
          )
        : null;
    return {
      id,
      fecha: creado_en,
      creado_en,
      area_frente: String(cuerpo.area_frente ?? ""),
      estado: "borrador",
      firmada_en: null,
      linea_base_id: typeof cuerpo.linea_base_id === "number" ? cuerpo.linea_base_id : null,
      salida: resultado?.salida ?? null,
      salida_motivos: resultado?.motivos ?? null,
      sin_enviar: true,
    };
  });
}
