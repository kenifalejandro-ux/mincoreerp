/** src/modules/combustible/tanquetasPorPerfil.ts
 *
 * Quién usa tanquetas en cada empresa (migración 0229).
 *
 * Cushuro solo las usa en los volquetes de mina y en la maquinaria pesada de la cantera; sus conductores
 * de ruta cargan en grifos. Otras empresas pueden usarlas con sus conductores de ruta, así que es un
 * interruptor por empresa y por perfil y no una regla fija.
 *
 * Esta pieza SOLO lee y guarda los interruptores. Aplicarlos a las rutas y a las pantallas del conductor
 * se hace en las entregas siguientes.
 *
 * Una empresa sin fila en `combustible_config` usa los valores por defecto (COALESCE, como el resto de la
 * configuración): no hace falta sembrarle nada al darla de alta.
 */
import type { Request, Response } from "express";
import type { PoolClient } from "pg";
import { withTenant } from "../../server/config/database";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { getTenantId } from "../../server/shared/utils/request";
import { logger } from "../../server/config/logger";
import type { TanquetasPorPerfilInput } from "../../server/schemas/combustible.schema";

/** Los perfiles a los que se les puede dar la pestaña Tanquetas. */
export const PERFILES_CON_TANQUETA = ["conductor_ruta", "conductor_mina", "operario"] as const;
export type PerfilConTanqueta = (typeof PERFILES_CON_TANQUETA)[number];

export type InterruptoresDeTanquetas = Record<PerfilConTanqueta, boolean>;

/** Lo que usa una empresa que nunca tocó este ajuste. */
export const TANQUETAS_POR_DEFECTO: InterruptoresDeTanquetas = {
  conductor_ruta: false,
  conductor_mina: true,
  operario: true,
};

/** ¿Este rol es de los que pueden tener tanquetas? */
export function esPerfilConTanqueta(rol: string): rol is PerfilConTanqueta {
  return (PERFILES_CON_TANQUETA as readonly string[]).includes(rol);
}

/** ¿Los interruptores dejan a este rol usar tanquetas? Cualquier otro rol (grifero, admin…) queda fuera:
 *  esto solo decide para los tres perfiles de conductor. */
export function usaTanquetas(interruptores: InterruptoresDeTanquetas, rol: string): boolean {
  return esPerfilConTanqueta(rol) && interruptores[rol];
}

/** Los tres interruptores de la empresa, con el valor por defecto si nunca los tocó. */
export async function leerInterruptoresDeTanquetas(
  client: PoolClient,
  tenantId: string
): Promise<InterruptoresDeTanquetas> {
  const r = await client.query<{
    tanquetas_conductor_ruta: boolean;
    tanquetas_conductor_mina: boolean;
    tanquetas_operario: boolean;
  }>(
    `SELECT tanquetas_conductor_ruta, tanquetas_conductor_mina, tanquetas_operario
       FROM combustible_config WHERE tenant_id = $1`,
    [tenantId]
  );
  const fila = r.rows[0];
  if (!fila) return { ...TANQUETAS_POR_DEFECTO };
  return {
    conductor_ruta: fila.tanquetas_conductor_ruta,
    conductor_mina: fila.tanquetas_conductor_mina,
    operario: fila.tanquetas_operario,
  };
}

/** Guarda los tres interruptores. Crea la fila de la empresa si no la tenía (el resto de sus columnas
 *  nace con su valor por defecto) y no toca los demás ajustes de Combustible. */
export async function guardarInterruptoresDeTanquetas(
  client: PoolClient,
  tenantId: string,
  valores: InterruptoresDeTanquetas,
  usuarioId: string
): Promise<InterruptoresDeTanquetas> {
  await client.query(
    `INSERT INTO combustible_config
       (tenant_id, tanquetas_conductor_ruta, tanquetas_conductor_mina, tanquetas_operario,
        actualizado_en, actualizado_por)
     VALUES ($1, $2, $3, $4, now(), $5)
     ON CONFLICT (tenant_id) DO UPDATE SET
       tanquetas_conductor_ruta = EXCLUDED.tanquetas_conductor_ruta,
       tanquetas_conductor_mina = EXCLUDED.tanquetas_conductor_mina,
       tanquetas_operario = EXCLUDED.tanquetas_operario,
       actualizado_en = now(),
       actualizado_por = EXCLUDED.actualizado_por`,
    [tenantId, valores.conductor_ruta, valores.conductor_mina, valores.operario, usuarioId]
  );
  return leerInterruptoresDeTanquetas(client, tenantId);
}

/** GET /combustible/config/tanquetas */
export async function getTanquetasPorPerfil(req: Request, res: Response) {
  try {
    const tenantId = getTenantId(req);
    const valores = await withTenant(tenantId, (client) =>
      leerInterruptoresDeTanquetas(client, tenantId)
    );
    res.json(valores);
  } catch (err) {
    logger.error({ err }, "No se pudo leer quién usa tanquetas");
    res.status(500).json({ error: "Error al obtener quién usa tanquetas" });
  }
}

/** PUT /combustible/config/tanquetas -- solo el administrador. Queda en la bitácora con lo que había y lo
 *  que quedó: quitarle o darle las tanquetas a un perfil cambia lo que ve toda esa gente. */
export async function guardarTanquetasPorPerfil(req: Request, res: Response) {
  try {
    const tenantId = getTenantId(req);
    const nuevos = req.validatedBody as TanquetasPorPerfilInput;
    const { antes, despues } = await withTenant(tenantId, async (client) => {
      const antes = await leerInterruptoresDeTanquetas(client, tenantId);
      const despues = await guardarInterruptoresDeTanquetas(
        client,
        tenantId,
        nuevos,
        req.usuario!.id
      );
      return { antes, despues };
    });
    await registrarAuditoria({
      accion: "combustible.tanquetas_por_perfil_actualizar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { antes, despues },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json(despues);
  } catch (err) {
    logger.error({ err }, "No se pudo guardar quién usa tanquetas");
    res.status(500).json({ error: "Error al guardar quién usa tanquetas" });
  }
}
