/** src/server/services/firmaDelLider.service.ts
 *
 * La firma del líder de mina en el checklist de su conductor de mina (acordado con el cliente el 2026-12-08), tenga o no
 * fallas. Es una constancia: NO frena la salida de la unidad, que se sigue decidiendo como siempre.
 *
 * No hay tabla propia: es una firma (`firmas_registros`) de tipo `checklist_lider` sobre el checklist. Las firmas no saben
 * quién puede firmar qué, así que la regla se aplica al LEER: solo cuenta la de un líder de mina sobre el checklist de un
 * conductor de mina. Es el mismo criterio del visto bueno de SSOMA (al checklist del líder) y de la revisión de la fatiga.
 *
 * La piden solo las empresas con el módulo de firmas: sin él no hay con qué firmar y nada queda pendiente.
 */
import type { PoolClient } from "pg";

import { llegoHaceMenosDe } from "../shared/utils/llenadoSinSenal";
import { ROLES_DE_LIDER_SQL } from "../shared/utils/rolesDeLider";
import type { Visibilidad } from "./soloLoSuyo.service";

export const FIRMA_DEL_LIDER = "checklist_lider";
/** Cuántos días hacia atrás cuentan como pendientes; lo anterior se firma abriéndolo, pero no se reclama. */
export const DIAS_DE_FIRMA_DEL_LIDER = 7;

const ROL_CONDUCTOR = "conductor_mina";

const EMPRESA_CON_FIRMAS = `EXISTS (
  SELECT 1 FROM tenant_modulos tm_firmas
   WHERE tm_firmas.tenant_id = current_setting('app.tenant_id')::uuid
     AND tm_firmas.modulo = 'firmas' AND tm_firmas.estado <> 'deshabilitado')`;

/** FROM/WHERE de la firma que sí cuenta sobre el checklist `c` (alias o tabla) de la persona con el rol `rol`. */
const FIRMA_VALIDA = (c: string, rol: string) => `
  FROM firmas_registros f
  JOIN usuarios s ON s.tenant_id = f.tenant_id AND s.id = f.usuario_id
 WHERE f.tenant_id = ${c}.tenant_id AND f.registro_tipo = '${FIRMA_DEL_LIDER}'
   AND f.registro_id = ${c}.id::text AND f.usuario_id <> ${c}.usuario_id
   AND s.rol IN (${ROLES_DE_LIDER_SQL}) AND ${rol} = '${ROL_CONDUCTOR}'`;

/** Dos columnas para la lista y el detalle: `pide_firma_lider` (¿es de los que firma el líder?) y `firma_lider` (quién y
 *  cuándo; null si falta). `c` es el alias de `checklists` y `u` el de quien lo llenó. */
export const columnasDeFirmaDelLider = (c = "c", u = "u") => `
  (${u}.rol = '${ROL_CONDUCTOR}' AND ${EMPRESA_CON_FIRMAS}) AS pide_firma_lider,
  (SELECT json_build_object('firmado_en', f.firmado_en, 'por_nombre', f.usuario_nombre)
     ${FIRMA_VALIDA(c, `${u}.rol`)}
    ORDER BY f.firmado_en LIMIT 1) AS firma_lider`;

/** Condición SQL: el checklist `c` de la persona `u` es de la última semana y le falta la firma de un líder. */
export const condicionSinFirmaDelLider = (c = "c", u = "u") => `
  ${u}.rol = '${ROL_CONDUCTOR}' AND ${EMPRESA_CON_FIRMAS}
  AND ${llegoHaceMenosDe(c, `${DIAS_DE_FIRMA_DEL_LIDER} days`)}
  AND NOT EXISTS (SELECT 1 ${FIRMA_VALIDA(c, `${u}.rol`)})`;

/** Cuántos de los checklists que esta persona puede ver esperan la firma del líder. */
export async function contarSinFirmaDelLider(
  client: PoolClient,
  tenantId: string,
  visibilidad: Visibilidad | null
): Promise<number> {
  const r = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM checklists c JOIN usuarios u ON u.tenant_id = c.tenant_id AND u.id = c.usuario_id
      WHERE c.tenant_id = $1 AND ${condicionSinFirmaDelLider()}
        AND ($2::uuid[] IS NULL OR c.usuario_id = ANY($2::uuid[]) OR c.equipo_id = ANY($3::int[]))`,
    [tenantId, visibilidad?.usuarioIds ?? null, visibilidad?.equipoIds ?? []]
  );
  return r.rows[0].n;
}

/** El trazo de la firma que cuenta, para imprimirlo en el PDF; null si falta o si confirmó con su dispositivo. */
export async function trazoDeFirmaDelLider(
  client: PoolClient,
  tenantId: string,
  checklistId: number
): Promise<string | null> {
  const r = await client.query<{ png: string | null }>(
    `SELECT (SELECT f.evidencia->>'firmaPng' ${FIRMA_VALIDA("c", "u.rol")} ORDER BY f.firmado_en LIMIT 1) AS png
       FROM checklists c JOIN usuarios u ON u.tenant_id = c.tenant_id AND u.id = c.usuario_id
      WHERE c.tenant_id = $1 AND c.id = $2`,
    [tenantId, checklistId]
  );
  return r.rows[0]?.png ?? null;
}
