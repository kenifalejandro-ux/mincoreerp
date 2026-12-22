/** src/modules/ordenes_trabajo/ordenes_trabajo.mecanico.ts
 *
 * Lo que el perfil Mecánico puede hacer en una orden: solo en las que tiene ASIGNADAS inicia y completa, marca
 * tareas y anota los repuestos que usó. No ve precios ni costos. Corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import { AppError } from "../../server/shared/middlewares/error.middleware";
import { esLider } from "../../server/shared/utils/rolesDeLider";

export const esMecanico = (usuario: { rol: string } | undefined) => usuario?.rol === "mecanico";

/** Mecánico, personal de mina y el supervisor SSOMA consultan el trabajo, pero nunca los importes del mantenimiento. */
export const noVeCostosNiPrecios = (usuario: { rol: string } | undefined) =>
  usuario?.rol === "mecanico" ||
  usuario?.rol === "conductor_mina" ||
  usuario?.rol === "supervisor_ssoma" ||
  esLider(usuario?.rol);

/** Deja la orden bloqueada hasta el final de la transacción: nadie la reasigna mientras el mecánico la cambia.
 *  Una que no es suya es, para él, como si no existiera. */
export async function exigirAsignada(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  usuarioId: string
): Promise<void> {
  const r = await client.query(
    `SELECT 1 FROM ordenes_trabajo
      WHERE tenant_id = $1 AND id = $2 AND asignado_a = $3 FOR NO KEY UPDATE`,
    [tenantId, ordenId, usuarioId]
  );
  if (!r.rows[0]) throw new AppError(404, "Orden de trabajo no encontrada");
}

/** El mecánico solo quita las líneas que anotó él. */
export async function exigirLineaPropia(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  lineaId: number,
  usuarioId: string
): Promise<void> {
  const r = await client.query(
    `SELECT 1 FROM orden_trabajo_repuestos
      WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND id = $3 AND creado_por = $4`,
    [tenantId, ordenId, lineaId, usuarioId]
  );
  if (!r.rows[0]) throw new AppError(403, "Solo puedes quitar los repuestos que anotaste tú");
}
