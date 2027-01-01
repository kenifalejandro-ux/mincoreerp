/** src/server/services/vistoBuenoSsoma.service.ts
 *
 * El visto bueno de SSOMA al checklist de un líder de mina (#739). El líder firma su propio checklist; SSOMA le da
 * además su visto bueno con la firma digital de siempre. Es un visto bueno: NO frena la salida de la unidad (la
 * salida no mira nada de esto) y solo deja constancia.
 *
 * No hay tabla propia: es una firma (`firmas_registros`) de tipo `checklist_ssoma` sobre el checklist. Las firmas no
 * saben quién puede firmar qué, así que la regla vive aquí y se aplica al LEER: una firma `checklist_ssoma` solo
 * cuenta si la dio un supervisor SSOMA y NO es quien llenó el checklist (nadie firma como visto bueno lo suyo). Es
 * el mismo criterio con el que Órdenes de trabajo cuenta la firma del líder.
 *
 * Solo piden visto bueno los checklists de los líderes de las últimas `DIAS_DE_VISTO_BUENO` jornadas: lo anterior
 * no cuenta como pendiente (no tiene sentido llenar a SSOMA de atrasos).
 *
 * Vive en servicios compartidos porque lo leen Checklists (la lista y el detalle) y Mantenimiento (el Centro), y los
 * módulos no se importan entre sí.
 */
import type { PoolClient } from "pg";

import { llegoHaceMenosDe } from "../shared/utils/llenadoSinSenal";
import { ROLES_DE_LIDER_SQL } from "../shared/utils/rolesDeLider";

/** El tipo de firma del visto bueno; el checklist del líder, en cambio, lo firma él con el tipo `checklist`. */
export const FIRMA_VISTO_BUENO_SSOMA = "checklist_ssoma";
export const ROL_SSOMA = "supervisor_ssoma";
/** Cuántos días hacia atrás piden visto bueno los checklists de los líderes. */
export const DIAS_DE_VISTO_BUENO = 7;

/** La firma de SSOMA que sí cuenta sobre el checklist `c` (alias o tabla). Es una constante del código. */
const FIRMA_VALIDA = (c: string) => `
  FROM firmas_registros f
  JOIN usuarios s ON s.tenant_id = f.tenant_id AND s.id = f.usuario_id
 WHERE f.tenant_id = ${c}.tenant_id AND f.registro_tipo = '${FIRMA_VISTO_BUENO_SSOMA}'
   AND f.registro_id = ${c}.id::text AND s.rol = '${ROL_SSOMA}' AND f.usuario_id <> ${c}.usuario_id`;

/** Dos columnas para la lista y el detalle de un checklist: `de_lider` (¿lo llenó un líder?) y `visto_bueno`
 *  (quién y cuándo lo dio; null si falta). `c` es el alias de `checklists` y `u` el de quien lo llenó. */
export const columnasDeVistoBueno = (c = "c", u = "u") => `
  (${u}.rol IN (${ROLES_DE_LIDER_SQL})) AS de_lider,
  (SELECT json_build_object('firmado_en', f.firmado_en, 'por_nombre', f.usuario_nombre)
     ${FIRMA_VALIDA(c)}
    ORDER BY f.firmado_en LIMIT 1) AS visto_bueno`;

/** Cuándo firmó el checklist `c` quien lo llenó; null si falta su firma. */
export const columnaDeFirmaPropia = (c = "c") => `
  (SELECT p.firmado_en FROM firmas_registros p
    WHERE p.tenant_id = ${c}.tenant_id AND p.registro_tipo = 'checklist'
      AND p.registro_id = ${c}.id::text AND p.usuario_id = ${c}.usuario_id
    LIMIT 1) AS firmada_en`;

/** Condición SQL: el checklist `c` es de un líder, es de la última semana y todavía no tiene el visto bueno.
 *  No necesita unir `usuarios`: sirve igual sobre `checklists` sin alias. */
export const condicionSinVistoBueno = (c = "c") => `
  ${llegoHaceMenosDe(c, `${DIAS_DE_VISTO_BUENO} days`)}
  AND EXISTS (SELECT 1 FROM usuarios d
               WHERE d.tenant_id = ${c}.tenant_id AND d.id = ${c}.usuario_id
                 AND d.rol IN (${ROLES_DE_LIDER_SQL}))
  AND NOT EXISTS (SELECT 1 ${FIRMA_VALIDA(c)})`;

/** Cuántos checklists de líderes esperan el visto bueno. */
export async function contarSinVistoBueno(client: PoolClient, tenantId: string): Promise<number> {
  const r = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM checklists WHERE tenant_id = $1 AND ${condicionSinVistoBueno("checklists")}`,
    [tenantId]
  );
  return r.rows[0].n;
}
