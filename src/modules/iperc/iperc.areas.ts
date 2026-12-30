/** src/modules/iperc/iperc.areas.ts
 *
 * Las áreas para elegir en una tarea de la línea base (#832). Son las de Mantenimiento («Configuración · Áreas»): aquí se
 * leen solo si la empresa tiene ese módulo (`opcionales` en registry.ts). Sin él, el área se escribe a mano. La tarea
 * guarda el NOMBRE, no el id: así IPERC no depende de Mantenimiento. */
import type { PoolClient } from "pg";

import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";

export async function leerAreasParaIperc(
  client: PoolClient,
  tenantId: string
): Promise<{ con_mantenimiento: boolean; areas: string[] }> {
  if (!(await empresaTieneModulo(client, tenantId, "mantenimiento"))) {
    return { con_mantenimiento: false, areas: [] };
  }
  const r = await client.query<{ nombre: string }>(
    `SELECT nombre FROM mantenimiento_areas WHERE tenant_id = $1 ORDER BY lower(nombre), id`,
    [tenantId]
  );
  return { con_mantenimiento: true, areas: r.rows.map((a) => a.nombre) };
}
