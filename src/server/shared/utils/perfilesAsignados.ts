/** src/server/shared/utils/perfilesAsignados.ts
 *
 * «Asignado a»: qué perfiles hacen cada tarea de la línea base del IPERC (#832) o llenan cada formato de checklist (#833).
 * Sin ninguno marcado, todos. Está aquí porque la usan los dos módulos y ninguno depende del otro.
 * Espejo en client/src/components/iperc/quienLaHace.ts.
 */
import { esLider } from "./rolesDeLider";

/** Los perfiles que se pueden marcar. Los dos líderes de mina son uno solo: hacen lo mismo. */
export const PERFILES_DE_TAREA = [
  "conductor_mina",
  "leader_mina",
  "conductor_ruta",
  "operario",
  "mecanico",
] as const;
export type PerfilDeTarea = (typeof PERFILES_DE_TAREA)[number];

/** Los que arman o revisan las tareas: las ven todas, sean de quien sean. */
const VEN_TODAS = ["admin", "operador", "lectura", "supervisor_ssoma", "jefe_mantenimiento"];

/** Con qué perfil se le buscan las tareas a esta persona; null = las ve todas. */
export function perfilParaTareas(rol: string): string | null {
  if (VEN_TODAS.includes(rol)) return null;
  return esLider(rol) ? "leader_mina" : rol;
}

/** ¿Puede enviar un IPERC de esta tarea? `vistaEn` es el `perfiles_en` que tenía su teléfono (undefined = no lo dijo). */
export function puedeLlenarLaTarea(
  rol: string,
  tarea: { perfiles: string[]; perfiles_en: Date | null },
  vistaEn: string | null | undefined
): boolean {
  const perfil = perfilParaTareas(rol);
  if (perfil === null || tarea.perfiles.length === 0 || tarea.perfiles.includes(perfil))
    return true;
  // Llenó con la lista anterior al cambio (sin señal, o ya la tenía abierta): su trabajo no se pierde.
  if (vistaEn === undefined || tarea.perfiles_en === null) return false;
  return vistaEn === null || Date.parse(vistaEn) < tarea.perfiles_en.getTime();
}
