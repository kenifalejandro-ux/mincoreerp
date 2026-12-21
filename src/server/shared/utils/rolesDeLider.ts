// src/server/shared/utils/rolesDeLider.ts
//
// Los perfiles de líder de mina. Hay dos (`leader_mina` y `leader_mina2`) con los mismos permisos: esta lista es el
// único sitio donde se nombran, para que un líder más no pida tocar veinte archivos. Cualquier pregunta «¿es un
// líder?» pasa por aquí, no por comparar con un nombre de rol.

export const ROLES_DE_LIDER = ["leader_mina", "leader_mina2"] as const;

export type RolDeLider = (typeof ROLES_DE_LIDER)[number];

/** ¿Este perfil es un líder de mina? */
export function esLider(rol: string | undefined | null): rol is RolDeLider {
  return !!rol && (ROLES_DE_LIDER as readonly string[]).includes(rol);
}

/** La misma lista para escribirla dentro de un SQL: `u.rol IN (${ROLES_DE_LIDER_SQL})`. Son constantes del
 *  código, nunca texto del usuario. */
export const ROLES_DE_LIDER_SQL = ROLES_DE_LIDER.map((rol) => `'${rol}'`).join(", ");
