/** src/server/services/soloLoSuyo.service.ts
 *
 * «Solo lo suyo» (F2b-2a): qué registros de Checklists y de Órdenes de trabajo ve cada perfil del flujo de mina.
 *
 *   · mecanico       → solo las órdenes que tiene asignadas.
 *   · conductor_mina y conductor_ruta → solo lo que él hizo o le tocó.
 *   · leader_mina    → lo suyo y lo de su gente y sus unidades, según el alcance que el administrador le configuró
 *                      (mantenimiento.lideres.ts). Un líder sin reglas ve solo lo suyo.
 *   · supervisor_ssoma → checklists de todos; de las órdenes, solo las que nacieron de un checklist (`visibilidadDeOrdenes`).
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
  /** Quien consulta (solo en los perfiles que tienen «lo suyo»): el IPERC lo deja abrir también a quien debe firmarlo. */
  yoId?: string;
  /** Las unidades cuyos registros se ven, aunque los haya hecho otra persona. */
  equipoIds: number[];
  /** En las órdenes cuenta solo a quién están asignadas, no quién las abrió. */
  soloAsignadas?: boolean;
  /** Solo las órdenes que nacieron de un checklist (el supervisor SSOMA); no mira personas ni unidades. */
  soloDeChecklist?: boolean;
}

/** Lo mismo para las ÓRDENES DE TRABAJO: además, el supervisor SSOMA ve solo las que nacieron de un checklist (el resto
 *  del taller no es su área). Checklists sigue con `visibilidadDe`, donde SSOMA lo ve todo. */
export async function visibilidadDeOrdenes(
  client: PoolClient,
  tenantId: string,
  usuario: { id: string; rol: string }
): Promise<Visibilidad | null> {
  if (usuario.rol === "supervisor_ssoma") {
    return { usuarioIds: [], equipoIds: [], soloDeChecklist: true };
  }
  return visibilidadDe(client, tenantId, usuario);
}

export async function visibilidadDe(
  client: PoolClient,
  tenantId: string,
  usuario: { id: string; rol: string }
): Promise<Visibilidad | null> {
  if (usuario.rol === "mecanico") {
    return { usuarioIds: [usuario.id], equipoIds: [], soloAsignadas: true, yoId: usuario.id };
  }
  if (usuario.rol === "conductor_mina" || usuario.rol === "conductor_ruta") {
    return { usuarioIds: [usuario.id], equipoIds: [], yoId: usuario.id };
  }
  if (esLider(usuario.rol)) {
    const alcance = await alcanceDelLider(client, tenantId, usuario.id);
    return {
      usuarioIds: [usuario.id, ...alcance.personas],
      equipoIds: alcance.equipos,
      yoId: usuario.id,
    };
  }
  return null;
}
