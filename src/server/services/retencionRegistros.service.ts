/** src/server/services/retencionRegistros.service.ts
 *
 * Conservación de checklists e IPERC (#730). Acuerdo del 8-dic: se guardan 20 años (por empresa, en la configuración
 * de Mantenimiento). Antes del plazo NADIE los elimina, tampoco el administrador; al cumplirlo pasan a «vencidos» y
 * solo el administrador puede eliminarlos. Nada se borra solo, y «vencido» no es un dato guardado: sale de la fecha de
 * creación y del plazo de la empresa, así que cambiar el plazo lo recalcula todo.
 *
 * Es un servicio compartido porque lo usan Checklists, IPERC y (para mostrar el plazo) Mantenimiento, y los módulos
 * no se importan entre sí.
 */
import type { PoolClient } from "pg";

export const ANIOS_DE_RETENCION_POR_DEFECTO = 20;
export const ANIOS_MINIMOS_DE_RETENCION = 5;
export const ANIOS_MAXIMOS_DE_RETENCION = 50;

/** Los años que la empresa conserva sus registros. */
export async function aniosDeRetencion(client: PoolClient, tenantId: string): Promise<number> {
  const r = await client.query<{ retencion_anios: number }>(
    `SELECT retencion_anios FROM mantenimiento_config WHERE tenant_id = $1`,
    [tenantId]
  );
  return r.rows[0]?.retencion_anios ?? ANIOS_DE_RETENCION_POR_DEFECTO;
}

/** Condición SQL: el registro `c` ya cumplió el plazo de su empresa. `c` es un alias del código, nunca del usuario. */
export const condicionVencido = (c: string) =>
  `${c}.creado_en < now() - make_interval(years => COALESCE(
     (SELECT m.retencion_anios FROM mantenimiento_config m WHERE m.tenant_id = ${c}.tenant_id),
     ${ANIOS_DE_RETENCION_POR_DEFECTO}))`;

/** La columna `vencido` de una lista o un detalle. */
export const columnaVencido = (c = "c") => `(${condicionVencido(c)}) AS vencido`;

const TABLAS = { checklists: "checklists", ipercs: "ipercs" } as const;

/** ¿Ya se puede eliminar? `no_existe` si no hay tal registro. */
export async function estadoDeRetencion(
  client: PoolClient,
  tenantId: string,
  tabla: keyof typeof TABLAS,
  id: number
): Promise<"no_existe" | "vigente" | "vencido"> {
  const t = TABLAS[tabla];
  const r = await client.query<{ vencido: boolean }>(
    `SELECT ${columnaVencido("r")} FROM ${t} r WHERE r.tenant_id = $1 AND r.id = $2`,
    [tenantId, id]
  );
  if (!r.rows[0]) return "no_existe";
  return r.rows[0].vencido ? "vencido" : "vigente";
}
