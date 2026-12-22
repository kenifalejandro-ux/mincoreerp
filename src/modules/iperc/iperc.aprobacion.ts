/** src/modules/iperc/iperc.aprobacion.ts
 *
 * Quién aprueba o rechaza un IPERC (#728):
 *   · administrador       → cualquiera (como hasta ahora; si fue su propio autor se audita como «autoaprobado»).
 *   · líder de mina (1 y 2) → el de su gente o el de sus unidades, según el alcance que el administrador le dio;
 *                           nunca el que él mismo redactó.
 *   · supervisor SSOMA    → cualquiera (aprueba a los líderes y respalda a todos si hay una incidencia); nunca el suyo.
 *   · cualquier otro perfil → no aprueba.
 *
 * Las funciones devuelven el veredicto y no lanzan: el controlador del módulo contesta él mismo (404 si el IPERC no es
 * de su alcance, para no revelar que existe; 403 si es el suyo).
 */
import type { PoolClient } from "pg";

import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { esLider } from "../../server/shared/utils/rolesDeLider";

/** Los perfiles a los que la ruta deja intentarlo; el veredicto fino lo da `veredictoDeAprobacion`. */
export const puedeIntentarAprobar = (rol: string | undefined | null): boolean =>
  rol === "admin" || rol === "supervisor_ssoma" || esLider(rol);

export type VeredictoDeAprobacion =
  { permitido: true } | { permitido: false; estado: 403 | 404; mensaje: string };

export async function veredictoDeAprobacion(
  client: PoolClient,
  tenantId: string,
  usuario: { id: string; rol: string },
  ipercId: number
): Promise<VeredictoDeAprobacion> {
  if (!puedeIntentarAprobar(usuario.rol)) {
    return { permitido: false, estado: 403, mensaje: "Tu perfil no aprueba IPERC" };
  }
  const { rows } = await client.query<{ usuario_id: string | null; equipo_id: number | null }>(
    `SELECT usuario_id, equipo_id FROM ipercs WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ipercId]
  );
  const iperc = rows[0];
  // Inexistente: lo dice el flujo normal (404 «no encontrado»).
  if (!iperc) return { permitido: true };
  if (usuario.rol === "admin") return { permitido: true };

  if (iperc.usuario_id === usuario.id) {
    return {
      permitido: false,
      estado: 403,
      mensaje: "No puedes aprobar un IPERC que tú mismo redactaste",
    };
  }
  if (usuario.rol === "supervisor_ssoma") return { permitido: true };

  // Líder: solo lo de su alcance (las personas y las unidades que el administrador le configuró).
  const alcance = await visibilidadDe(client, tenantId, usuario);
  const esDeSuGente = iperc.usuario_id !== null && !!alcance?.usuarioIds.includes(iperc.usuario_id);
  const esDeSusUnidades =
    iperc.equipo_id !== null && !!alcance?.equipoIds.includes(iperc.equipo_id);
  if (esDeSuGente || esDeSusUnidades) return { permitido: true };
  return { permitido: false, estado: 404, mensaje: "IPERC no encontrado" };
}
