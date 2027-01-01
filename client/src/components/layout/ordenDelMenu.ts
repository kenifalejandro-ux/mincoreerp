// client/src/components/layout/ordenDelMenu.ts
//
// El orden de los módulos en el menú del ERP. Los ecosistemas (ver ecosistemas/ecosistemas.ts) van justo debajo
// de «Bandeja»: la Bandeja se dibuja pegada al Dashboard (o primera, si la persona no tiene Dashboard), así que
// los ecosistemas son los primeros módulos después de ese lugar. El resto conserva el orden del registro. Sin
// React.

import { ROLES_DE_LIDER } from "../../modules/rolesDeLider";

/** Mueve los módulos de ecosistema (`idsDeEcosistemas`) al lugar justo después del Dashboard (o al primero si no
 *  hay Dashboard), en el orden en que venían. Sin ninguno en la lista, la devuelve igual. No modifica la lista
 *  que recibe. */
export function conEcosistemasBajoBandeja<T extends { id: string }>(
  modulos: T[],
  idsDeEcosistemas: readonly string[]
): T[] {
  const deEcosistemas = modulos.filter((m) => idsDeEcosistemas.includes(m.id));
  if (deEcosistemas.length === 0) return modulos;
  const resto = modulos.filter((m) => !idsDeEcosistemas.includes(m.id));
  const dashboard = resto.findIndex((m) => m.id === "dashboard");
  return [...resto.slice(0, dashboard + 1), ...deEcosistemas, ...resto.slice(dashboard + 1)];
}

/** Perfiles que entran por «Mi jornada»: es lo primero que ven, antes de Tanquetas y de lo demás. El conductor de mina
 *  (#781), el de ruta (#811) y los dos líderes de mina (#785). */
const PERFILES_CON_MI_JORNADA_PRIMERO: readonly string[] = [
  "conductor_mina",
  "conductor_ruta",
  ...ROLES_DE_LIDER,
];

/** Pone «Mi jornada» (el módulo `checklists`) de primero para los perfiles que entran por ella. Para el resto, o si
 *  la persona no tiene Checklists, devuelve la lista igual. No modifica la lista que recibe. */
export function conMiJornadaPrimero<T extends { id: string }>(
  modulos: T[],
  rol: string | undefined | null
): T[] {
  if (!rol || !PERFILES_CON_MI_JORNADA_PRIMERO.includes(rol)) return modulos;
  const indice = modulos.findIndex((m) => m.id === "checklists");
  if (indice <= 0) return modulos;
  return [modulos[indice], ...modulos.slice(0, indice), ...modulos.slice(indice + 1)];
}

/** ¿Este perfil arranca en «Mi jornada»? Lo usa la pantalla de inicio (App.tsx). */
export function arrancaEnMiJornada(rol: string | undefined | null): boolean {
  return !!rol && PERFILES_CON_MI_JORNADA_PRIMERO.includes(rol);
}
