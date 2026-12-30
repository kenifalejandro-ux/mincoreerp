// client/src/components/iperc/quienLaHace.ts
//
// «Asignado a» (#832), sin React para probarlo: qué perfiles hacen cada tarea o llenan cada formato de checklist
// (#833). Sin ninguno marcado, todos.
// Espejo de src/server/shared/utils/perfilesAsignados.ts.
import { esLider } from "../../modules/rolesDeLider";

/** Los dos líderes de mina son uno solo: hacen lo mismo. */
export const PERFILES_DE_TAREA = [
  { id: "conductor_mina", texto: "Conductor de mina" },
  { id: "leader_mina", texto: "Líder de mina" },
  { id: "conductor_ruta", texto: "Conductor de ruta" },
  { id: "operario", texto: "Operario" },
  { id: "mecanico", texto: "Mecánico" },
] as const;

export const perfilDeTarea = (rol: string | undefined) => (esLider(rol) ? "leader_mina" : rol);

/** A quién se asignó, para mostrarlo: un chip por perfil. */
export function asignados(
  perfiles: readonly string[] | undefined
): { id: string; texto: string }[] {
  const suyos = PERFILES_DE_TAREA.filter((p) => perfiles?.includes(p.id));
  return suyos.length === 0 ? [{ id: "todos", texto: "Todos" }] : suyos;
}
