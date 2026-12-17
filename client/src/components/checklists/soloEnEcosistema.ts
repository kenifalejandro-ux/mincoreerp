// client/src/components/checklists/soloEnEcosistema.ts
//
// Quién tiene Checklists solo dentro del ecosistema y no como entrada aparte. Vive con Checklists porque la
// pantalla principal no puede importar de la carpeta de un ecosistema (tests/ecosistemas.test.ts).

import { puedeVerMantenimiento } from "../mantenimiento/mantenimientoAcceso";

/** M15: el administrador y el perfil Lectura que entran al ecosistema tienen Checklists ahí adentro, así que
 *  la entrada suelta del menú sobra. Los demás la conservan (el conductor y el líder llenan desde ella). La
 *  dirección del módulo no se toca. */
export function checklistsSoloEnEcosistema(
  usuario: { modulosPermitidos: string[]; rol: string } | null | undefined
): boolean {
  return !!usuario && ["admin", "lectura"].includes(usuario.rol) && puedeVerMantenimiento(usuario);
}
