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
  { permitido: true } | { permitido: false; estado: 403 | 404 | 409; mensaje: string };

export async function veredictoDeAprobacion(
  client: PoolClient,
  tenantId: string,
  usuario: { id: string; rol: string },
  ipercId: number
): Promise<VeredictoDeAprobacion> {
  if (!puedeIntentarAprobar(usuario.rol)) {
    return { permitido: false, estado: 403, mensaje: "Tu perfil no aprueba IPERC" };
  }
  const { rows } = await client.query<{
    usuario_id: string | null;
    equipo_id: number | null;
    sin_firma: boolean;
  }>(
    `SELECT i.usuario_id, i.equipo_id,
            (i.origen = 'celular' AND NOT EXISTS (
               SELECT 1 FROM firmas_registros f
                WHERE f.tenant_id = i.tenant_id AND f.registro_tipo = 'iperc'
                  AND f.registro_id = i.id::text AND f.usuario_id = i.usuario_id)) AS sin_firma
       FROM ipercs i WHERE i.tenant_id = $1 AND i.id = $2`,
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
  // El IPERC del celular se aprueba firmado: la firma del propio trabajador es lo que prueba que conocía los peligros.
  if (iperc.sin_firma) {
    return {
      permitido: false,
      estado: 409,
      mensaje: "El IPERC todavía no está firmado por quien lo llenó",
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

/** ¿Es un IPERC que no deja salir (#803)? No se aprueba: se rechaza con el motivo y el conductor lo corrige. Es el mismo
 *  criterio del checklist, donde una falla crítica tampoco se autoriza. */
export async function impideLaTarea(
  client: PoolClient,
  tenantId: string,
  ipercId: number
): Promise<boolean> {
  const { rows } = await client.query<{ salida: string | null }>(
    `SELECT salida FROM ipercs WHERE tenant_id = $1 AND id = $2 AND estado = 'borrador'`,
    [tenantId, ipercId]
  );
  return rows[0]?.salida === "no_sale";
}

/**
 * ¿Falta la firma de quien va a APROBAR? Quien autoriza la tarea firma el IPERC: su firma queda impresa junto a su
 * nombre en el formato. Solo se exige si la empresa tiene el módulo de firmas (sin él nadie puede firmar, y el IPERC
 * se aprueba como siempre). Rechazar no pide firma.
 */
export async function faltaLaFirmaDelAprobador(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  ipercId: number
): Promise<boolean> {
  const { rows } = await client.query<{ falta: boolean }>(
    `SELECT (EXISTS (SELECT 1 FROM ipercs i WHERE i.tenant_id = $1 AND i.id = $3)
             AND EXISTS (SELECT 1 FROM tenant_modulos tm
                      WHERE tm.tenant_id = $1 AND tm.modulo = 'firmas' AND tm.estado <> 'deshabilitado')
             AND NOT EXISTS (SELECT 1 FROM firmas_registros f
                              WHERE f.tenant_id = $1 AND f.registro_tipo = 'iperc'
                                AND f.registro_id = $3::text AND f.usuario_id = $2)) AS falta`,
    [tenantId, usuarioId, ipercId]
  );
  return rows[0]?.falta === true;
}
