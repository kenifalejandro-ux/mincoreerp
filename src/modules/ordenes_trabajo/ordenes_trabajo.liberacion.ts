/** src/modules/ordenes_trabajo/ordenes_trabajo.liberacion.ts
 *
 * La liberación de la unidad (F5): con la regla encendida, completar la orden (y recibir la conformidad del
 * jefe, si también se exige) no devuelve la unidad al trabajo: el líder la libera con un botón. Todo corre
 * dentro de `withTenant`. Quién puede (el líder que ve la orden, y el administrador) lo comprueba la ruta. */
import type { PoolClient } from "pg";

import { AppError } from "../../server/shared/middlewares/error.middleware";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";

/** La regla es de Mantenimiento: sin ese módulo (o sin haberla encendido) no se exige. */
export async function exigeLiberacion(client: PoolClient, tenantId: string) {
  if (!(await empresaTieneModulo(client, tenantId, "mantenimiento"))) return false;
  const r = await client.query<{ exige_liberacion: boolean }>(
    `SELECT exige_liberacion FROM mantenimiento_config WHERE tenant_id = $1`,
    [tenantId]
  );
  return r.rows[0]?.exige_liberacion ?? false;
}

/** `cambio: false` si ya estaba liberada (un reenvío no se audita dos veces); null si la orden no existe. */
export async function liberarUnidad(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  usuarioId: string
) {
  // La orden bloqueada: dos personas a la vez no la liberan las dos.
  const r = await client.query<{
    estado: string;
    requiere_liberacion: boolean;
    requiere_conformidad: boolean;
    conformidad_en: Date | null;
    liberada_en: Date | null;
  }>(
    `SELECT estado, requiere_liberacion, requiere_conformidad, conformidad_en, liberada_en
       FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`,
    [tenantId, ordenId]
  );
  const orden = r.rows[0];
  if (!orden) return null;
  if (orden.estado !== "completada" || !orden.requiere_liberacion) {
    throw new AppError(409, "Esta orden no está esperando que se libere la unidad");
  }
  const leer = async () => {
    const fila = await client.query<{ liberada_en: Date; liberada_por_nombre: string | null }>(
      `SELECT o.liberada_en, u.nombre AS liberada_por_nombre
         FROM ordenes_trabajo o
         LEFT JOIN usuarios u ON u.tenant_id = o.tenant_id AND u.id = o.liberada_por
        WHERE o.tenant_id = $1 AND o.id = $2`,
      [tenantId, ordenId]
    );
    return fila.rows[0];
  };
  if (orden.liberada_en) return { cambio: false, orden: await leer() };
  if (orden.requiere_conformidad && !orden.conformidad_en) {
    throw new AppError(409, "Falta la conformidad del jefe antes de liberar la unidad");
  }
  await client.query(
    `UPDATE ordenes_trabajo SET liberada_por = $3, liberada_en = now()
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId, usuarioId]
  );
  return { cambio: true, orden: await leer() };
}
