// client/src/modules/rolesDeLider.ts
//
// Los perfiles de líder de mina. Espejo de src/server/shared/utils/rolesDeLider.ts: un tercer líder se agrega
// en los dos archivos y en ningún otro sitio. Los dos perfiles hacen exactamente lo mismo; el reparto del
// equipo de cada uno lo da el alcance por usuario (Mantenimiento → Líderes), no el perfil.

export const ROLES_DE_LIDER: readonly string[] = ["leader_mina", "leader_mina2"];

/** ¿Este perfil es de líder de mina (cualquiera de los dos)? */
export function esLider(rol: string | undefined | null): boolean {
  return rol != null && ROLES_DE_LIDER.includes(rol);
}

/** A quién se le avisa lo que esta persona llena: lo del líder lo ve SSOMA; lo de los demás, su líder. */
export function quienLoRevisa(rol: string | undefined | null): "SSOMA" | "tu líder" {
  return esLider(rol) ? "SSOMA" : "tu líder";
}
