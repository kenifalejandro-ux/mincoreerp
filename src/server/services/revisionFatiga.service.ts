/** src/server/services/revisionFatiga.service.ts
 *
 * Las firmas de la fatiga. Quien llena el test lo firma él mismo con la firma digital de siempre (tipo `fatiga`).
 * Después alguien de arriba lo revisa con su firma (tipo `fatiga_revision`):
 *   · la fatiga de un CONDUCTOR la revisa un líder de mina;
 *   · la fatiga de un LÍDER la revisa el supervisor SSOMA (acordado el 2026-12-22).
 * Nadie revisa lo suyo. Es una constancia: no cambia el resultado ni frena nada.
 *
 * Las firmas no saben quién puede firmar qué, así que la regla se aplica al LEER (una firma `fatiga_revision` solo
 * cuenta si la dio quien corresponde), igual que el visto bueno de SSOMA al checklist del líder y la firma del líder
 * en la orden de falla.
 *
 * Es un servicio compartido porque lo leen Fatiga (la lista y el detalle) y Mantenimiento (el Centro), y los módulos
 * no se importan entre sí.
 */
import { llegoHaceMenosDe } from "../shared/utils/llenadoSinSenal";
import { ROLES_DE_LIDER_SQL } from "../shared/utils/rolesDeLider";

export const FIRMA_DE_FATIGA = "fatiga";
export const FIRMA_DE_REVISION = "fatiga_revision";
export const DIAS_DE_REVISION = 7;

const ROL_SSOMA = "supervisor_ssoma";

/** Quién revisa la fatiga de la persona `u` (alias de `usuarios`): lo dice su rol. */
const QUIEN_REVISA = (u: string) =>
  `CASE WHEN ${u}.rol IN (${ROLES_DE_LIDER_SQL}) THEN 'ssoma' ELSE 'lider' END`;

/** FROM/WHERE de la firma de revisión que sí cuenta sobre la fatiga `r` de la persona `u`. */
const REVISION_VALIDA = (r: string, u: string) => `
  FROM firmas_registros f
  JOIN usuarios s ON s.tenant_id = f.tenant_id AND s.id = f.usuario_id
 WHERE f.tenant_id = ${r}.tenant_id AND f.registro_tipo = '${FIRMA_DE_REVISION}'
   AND f.registro_id = ${r}.id::text AND f.usuario_id <> ${r}.usuario_id
   AND CASE WHEN ${u}.rol IN (${ROLES_DE_LIDER_SQL}) THEN s.rol = '${ROL_SSOMA}'
            ELSE s.rol IN (${ROLES_DE_LIDER_SQL}) END`;

/** Las columnas de firmas de una lista o un detalle. `r` = fatiga_registros, `u` = quien la llenó. */
export const columnasDeFirmas = (r = "r", u = "u") => `
  ${QUIEN_REVISA(u)} AS revisa,
  (SELECT p.firmado_en FROM firmas_registros p
    WHERE p.tenant_id = ${r}.tenant_id AND p.registro_tipo = '${FIRMA_DE_FATIGA}'
      AND p.registro_id = ${r}.id::text AND p.usuario_id = ${r}.usuario_id
    LIMIT 1) AS firmada_en,
  (SELECT json_build_object('firmado_en', f.firmado_en, 'por_nombre', f.usuario_nombre)
     ${REVISION_VALIDA(r, u)}
    ORDER BY f.firmado_en LIMIT 1) AS revision`;

/** La fatiga `r` le toca revisarla a `quien` (el `$yo` es su id: nadie revisa lo suyo). */
export const condicionLeTocaA = (quien: "lider" | "ssoma", yo: string, r = "r", u = "u") => `
  ${r}.usuario_id <> ${yo}::uuid AND (${QUIEN_REVISA(u)}) = '${quien}'`;

/** La fatiga `r` es de la última semana y todavía no tiene su revisión. */
export const condicionSinRevision = (r = "r", u = "u") => `
  ${llegoHaceMenosDe(r, `${DIAS_DE_REVISION} days`)}
  AND NOT EXISTS (SELECT 1 ${REVISION_VALIDA(r, u)})`;
