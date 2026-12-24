/** src/modules/checklists/checklists.areas.ts
 *
 * El formato del checklist según el ÁREA de la unidad (#770). Las áreas y el área de cada unidad son de Mantenimiento
 * (`mantenimiento_areas`, `mantenimiento_equipo_datos`): aquí se leen solo si la empresa tiene ese módulo (`opcionales`
 * en registry.ts). Sin él no hay áreas y el formato se elige a mano, como siempre. */
import type { PoolClient } from "pg";

import { AppError } from "../../server/shared/middlewares/error.middleware";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";

export interface AreasParaChecklist {
  areas: { id: number; nombre: string }[];
  /** El área de cada unidad que tiene una; las demás no aparecen. */
  unidades: { equipo_id: number; area_id: number }[];
}

/** Las áreas de la empresa y el área de cada unidad. Vacío sin el módulo Mantenimiento. */
export async function leerAreasParaChecklist(
  client: PoolClient,
  tenantId: string
): Promise<AreasParaChecklist> {
  if (!(await empresaTieneModulo(client, tenantId, "mantenimiento"))) {
    return { areas: [], unidades: [] };
  }
  const areas = await client.query<{ id: number; nombre: string }>(
    `SELECT id::int AS id, nombre FROM mantenimiento_areas
      WHERE tenant_id = $1 ORDER BY lower(nombre), id`,
    [tenantId]
  );
  const unidades = await client.query<{ equipo_id: number; area_id: number }>(
    `SELECT d.equipo_id::int AS equipo_id, d.area_id::int AS area_id
       FROM mantenimiento_equipo_datos d
       JOIN equipos e ON e.id = d.equipo_id AND e.tenant_id = d.tenant_id AND e.activo
      WHERE d.tenant_id = $1 AND d.area_id IS NOT NULL`,
    [tenantId]
  );
  return { areas: areas.rows, unidades: unidades.rows };
}

/** Liga un formato a un área (o lo deja sin área con null). Devuelve false si el formato no existe. */
export async function asignarAreaAlFormato(
  client: PoolClient,
  tenantId: string,
  plantillaId: number,
  areaId: number | null
): Promise<boolean> {
  if (areaId !== null) {
    const area = await client.query(
      `SELECT 1 FROM mantenimiento_areas WHERE tenant_id = $1 AND id = $2`,
      [tenantId, areaId]
    );
    if (area.rows.length === 0) throw new AppError(400, "Esa área no existe en esta empresa");
  }
  const existe = await client.query(
    `SELECT 1 FROM checklist_plantillas WHERE tenant_id = $1 AND id = $2`,
    [tenantId, plantillaId]
  );
  if (existe.rows.length === 0) return false;
  if (areaId === null) {
    await client.query(
      `DELETE FROM mantenimiento_area_formatos WHERE tenant_id = $1 AND plantilla_id = $2`,
      [tenantId, plantillaId]
    );
  } else {
    await client.query(
      `INSERT INTO mantenimiento_area_formatos (tenant_id, area_id, plantilla_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, plantilla_id) DO UPDATE SET area_id = EXCLUDED.area_id`,
      [tenantId, areaId, plantillaId]
    );
  }
  return true;
}

/** El aviso cuando la unidad no tiene área y quien llena la eligió a mano: oficina debe asignársela. */
export async function avisoDeAreaManual(
  client: PoolClient,
  tenantId: string,
  equipoId: number,
  areaId: number
): Promise<string | null> {
  const r = await client.query<{ placa: string; tiene_area: boolean; area: string | null }>(
    `SELECT COALESCE(e.placa_codigo, e.codigo_interno) AS placa,
            (d.area_id IS NOT NULL) AS tiene_area,
            (SELECT a.nombre FROM mantenimiento_areas a WHERE a.tenant_id = $1 AND a.id = $3) AS area
       FROM equipos e
       LEFT JOIN mantenimiento_equipo_datos d ON d.tenant_id = e.tenant_id AND d.equipo_id = e.id
      WHERE e.tenant_id = $1 AND e.id = $2`,
    [tenantId, equipoId, areaId]
  );
  const f = r.rows[0];
  if (!f || f.tiene_area || !f.area) return null;
  return `La unidad ${f.placa} no tiene área: se eligió «${f.area}» a mano. Oficina debe asignarle su área.`;
}
