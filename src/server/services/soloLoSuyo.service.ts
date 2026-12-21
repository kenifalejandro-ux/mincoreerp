/** src/server/services/soloLoSuyo.service.ts
 *
 * «Solo lo suyo» (F2b-2a): qué registros de Checklists y de Órdenes de trabajo ve cada perfil del flujo de mina.
 *
 *   · mecanico       → solo las órdenes que tiene asignadas.
 *   · conductor_mina → solo lo que él hizo o le tocó.
 *   · leader_mina    → lo suyo y lo de su gente y sus unidades, según el alcance que el administrador le configuró
 *                      (mantenimiento.lideres.ts). Un líder sin reglas ve solo lo suyo.
 *   · cualquier otro perfil → sin restricción (`null`): admin, operador y el resto siguen viendo lo de la empresa.
 *
 * Los módulos reciben el resultado como datos simples (listas de ids), no importan Mantenimiento: así Checklists y
 * Órdenes de trabajo siguen siendo autónomos. Esto es solo para LEER; quién puede escribir lo decide cada ruta.
 */
import type { PoolClient } from "pg";

import { alcanceDelLider } from "../../modules/mantenimiento/mantenimiento.lideres";
import { esLider } from "../shared/utils/rolesDeLider";

export interface Visibilidad {
  /** Las personas cuyos registros se ven (siempre incluye a quien consulta). */
  usuarioIds: string[];
  /** Las unidades cuyos registros se ven, aunque los haya hecho otra persona. */
  equipoIds: number[];
  /** En las órdenes cuenta solo a quién están asignadas, no quién las abrió. */
  soloAsignadas?: boolean;
}

export async function visibilidadDe(
  client: PoolClient,
  tenantId: string,
  usuario: { id: string; rol: string }
): Promise<Visibilidad | null> {
  if (usuario.rol === "mecanico") {
    return { usuarioIds: [usuario.id], equipoIds: [], soloAsignadas: true };
  }
  if (usuario.rol === "conductor_mina") return { usuarioIds: [usuario.id], equipoIds: [] };
  if (esLider(usuario.rol)) {
    const alcance = await alcanceDelLider(client, tenantId, usuario.id);
    return { usuarioIds: [usuario.id, ...alcance.personas], equipoIds: alcance.equipos };
  }
  return null;
}
