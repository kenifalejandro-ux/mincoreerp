/** src/server/services/jornadaTurnos.service.ts
 *
 * Los horarios que la jornada usa (#813). Salen de los turnos de la empresa (mantenimiento_turnos, que se editan en
 * Mantenimiento → Configuración). Un turno sin horas no cuenta: sin ninguno rige la regla de las 16 horas.
 */
import type { PoolClient } from "pg";

import type { Turno } from "../shared/utils/jornadaTurnos";

export async function leerTurnos(client: PoolClient, tenantId: string): Promise<Turno[]> {
  const r = await client.query<Turno>(
    `SELECT nombre, to_char(hora_inicio, 'HH24:MI') AS inicio, to_char(hora_fin, 'HH24:MI') AS fin
       FROM mantenimiento_turnos
      WHERE tenant_id = $1 AND hora_inicio IS NOT NULL
      ORDER BY hora_inicio, id`,
    [tenantId]
  );
  return r.rows;
}
