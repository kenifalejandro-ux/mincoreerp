/** src/modules/ordenes_trabajo/ordenes_trabajo.falla.ts
 *
 * Los pasos de la OT de falla (F4). Nada de esto detiene el taller: se asigna y se trabaja con pasos pendientes.
 * Lo único obligatorio es la firma de quien llenó el checklist (el conductor) para COMPLETAR la orden. Si la
 * empresa lo pide así, el líder además firma la recepción y la pasa al jefe: queda como registro.
 *
 * Las firmas las guarda el motor de Firmas (0226), que deja firmar cualquier registro a quien tenga el módulo.
 * Por eso aquí NO basta con que exista una firma: solo cuenta la de la persona que corresponde y hecha después
 * de que la orden existe.
 *
 * Los pasos valen mientras la empresa los tenga encendidos y tenga Mantenimiento y Firmas: apagar cualquiera
 * libera las órdenes, así ninguna queda sin salida. Todo corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import { AppError } from "../../server/shared/middlewares/error.middleware";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";
import { ROLES_DE_LIDER_SQL } from "../../server/shared/utils/rolesDeLider";

export const FIRMA_CONDUCTOR = "ot_confirmacion_conductor";
export const FIRMA_LIDER = "ot_recepcion";

/** Cómo quiere la empresa recibir las órdenes nuevas; null = sin pasos. */
export async function recepcionDeFallas(
  client: PoolClient,
  tenantId: string
): Promise<"lider" | "jefe" | null> {
  if (!(await empresaTieneModulo(client, tenantId, "mantenimiento"))) return null;
  if (!(await empresaTieneModulo(client, tenantId, "firmas"))) return null;
  const r = await client.query<{ recepcion_ot_falla: string }>(
    `SELECT recepcion_ot_falla FROM mantenimiento_config WHERE tenant_id = $1`,
    [tenantId]
  );
  const modo = r.rows[0]?.recepcion_ot_falla;
  return modo === "lider" || modo === "jefe" ? modo : null;
}

export interface PasosDeLaOrden {
  recepcion: "lider" | "jefe";
  /** Quien llenó el checklist: su firma es la del «conductor». */
  conductor: { id: string; nombre: string };
  conductor_firmo_en: Date | null;
  lider_firmo_en: Date | null;
  /** Quien consulta ya firmó la recepción: no se le ofrece firmar otra vez. */
  firme_recepcion: boolean;
  pasada_al_jefe_en: Date | null;
  /** Ya está la firma que hace falta para completarla. */
  puede_completarse: boolean;
}

/** null = esta orden no tiene pasos que cumplir. */
export async function pasosDeLaOrden(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  quienConsulta: string | null = null
): Promise<PasosDeLaOrden | null> {
  const r = await client.query<{
    recepcion_falla: "lider" | "jefe";
    pasada_al_jefe_en: Date | null;
    creado_en: Date;
    conductor_id: string;
    conductor_nombre: string;
  }>(
    `SELECT o.recepcion_falla, o.pasada_al_jefe_en, o.creado_en,
            u.id AS conductor_id, u.nombre AS conductor_nombre
       FROM ordenes_trabajo o
       JOIN checklists c ON c.tenant_id = o.tenant_id AND c.id = o.checklist_id
       JOIN usuarios u ON u.tenant_id = c.tenant_id AND u.id = c.usuario_id
      WHERE o.tenant_id = $1 AND o.id = $2 AND o.recepcion_falla IS NOT NULL`,
    [tenantId, ordenId]
  );
  const orden = r.rows[0];
  if (!orden || !(await recepcionDeFallas(client, tenantId))) return null;

  const firmas = await client.query<{
    conductor_en: Date | null;
    lider_en: Date | null;
    firme: boolean;
  }>(
    `SELECT min(f.firmado_en) FILTER (WHERE f.registro_tipo = $3 AND f.usuario_id = $5) AS conductor_en,
            min(f.firmado_en) FILTER (WHERE f.registro_tipo = $4 AND u.rol IN (${ROLES_DE_LIDER_SQL})) AS lider_en,
            count(*) FILTER (WHERE f.registro_tipo = $4 AND f.usuario_id = $7::uuid) > 0 AS firme
       FROM firmas_registros f
       JOIN usuarios u ON u.tenant_id = f.tenant_id AND u.id = f.usuario_id
      WHERE f.tenant_id = $1 AND f.registro_id = $2::text AND f.registro_tipo IN ($3, $4)
        AND f.firmado_en >= $6`,
    [
      tenantId,
      ordenId,
      FIRMA_CONDUCTOR,
      FIRMA_LIDER,
      orden.conductor_id,
      orden.creado_en,
      quienConsulta,
    ]
  );
  const { conductor_en, lider_en, firme } = firmas.rows[0];
  return {
    recepcion: orden.recepcion_falla,
    conductor: { id: orden.conductor_id, nombre: orden.conductor_nombre },
    conductor_firmo_en: conductor_en,
    lider_firmo_en: lider_en,
    firme_recepcion: firme,
    pasada_al_jefe_en: orden.pasada_al_jefe_en,
    puede_completarse: conductor_en !== null,
  };
}

/** El candado: una orden de falla no se completa sin la firma de quien llenó el checklist. */
export async function exigirFirmaParaCompletar(
  client: PoolClient,
  tenantId: string,
  ordenId: number
) {
  const pasos = await pasosDeLaOrden(client, tenantId, ordenId);
  if (!pasos || pasos.puede_completarse) return;
  throw new AppError(409, `Falta la firma de ${pasos.conductor.nombre}, que llenó el checklist`);
}

/** El líder pasa la orden al jefe. Pide las dos firmas. `cambio: false` si ya estaba pasada (un reenvío no se
 *  audita dos veces); null si la orden no existe. Que el líder pueda VER la orden lo comprueba la ruta. */
export async function pasarAlJefe(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  liderId: string
) {
  const orden = await client.query<{ estado: string }>(
    `SELECT estado FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`,
    [tenantId, ordenId]
  );
  if (!orden.rows[0]) return null;
  const pasos = await pasosDeLaOrden(client, tenantId, ordenId);
  if (!pasos || pasos.recepcion !== "lider") {
    throw new AppError(409, "Esta orden no pasa por el líder");
  }
  if (pasos.pasada_al_jefe_en) return { cambio: false };
  // El taller no espera al líder: puede pasarla aunque ya esté en curso o completada.
  if (orden.rows[0].estado === "cancelada") {
    throw new AppError(409, "La orden está cancelada");
  }
  const firmoEste = await client.query(
    `SELECT 1 FROM firmas_registros
      WHERE tenant_id = $1 AND registro_tipo = $2 AND registro_id = $3::text AND usuario_id = $4
        AND firmado_en >= (SELECT creado_en FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $3::int)`,
    [tenantId, FIRMA_LIDER, ordenId, liderId]
  );
  if (firmoEste.rows.length === 0)
    throw new AppError(409, "Primero firma la recepción de la orden");
  if (!pasos.conductor_firmo_en) {
    throw new AppError(409, `Falta la firma de ${pasos.conductor.nombre}, que llenó el checklist`);
  }
  await client.query(
    `UPDATE ordenes_trabajo SET pasada_al_jefe_en = now(), pasada_al_jefe_por = $3
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId, liderId]
  );
  return { cambio: true };
}
