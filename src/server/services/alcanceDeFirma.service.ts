/** src/server/services/alcanceDeFirma.service.ts
 *
 * Un líder solo firma lo que puede ver: lo suyo, lo de su gente y lo de sus unidades (soloLoSuyo.service.ts), más el
 * IPERC en el que lo eligieron como firmante. Las firmas son genéricas y no saben de quién es cada registro; sin esto, un
 * líder podía dejar su firma en el checklist, la fatiga, el IPERC o la orden de otro equipo.
 *
 * Se revisa al GUARDAR y solo para los líderes. Las reglas de lectura no cambian: una firma dada antes de que la unidad
 * pasara a otro líder sigue valiendo. Los tipos que no están aquí (los de otros módulos) se firman como siempre.
 */
import type { PoolClient } from "pg";

import { FIRMA_DEL_LIDER } from "./firmaDelLider.service";
import { FIRMA_DE_FATIGA, FIRMA_DE_REVISION } from "./revisionFatiga.service";
import { visibilidadDe } from "./soloLoSuyo.service";
import { AppError } from "../shared/middlewares/error.middleware";
import { esLider } from "../shared/utils/rolesDeLider";

/** `$2` = el registro, `$3` = sus personas, `$4` = sus unidades, `$5` = el líder. Cada consulta espeja la de su lista. */
const DE_PERSONA_O_UNIDAD = "(r.usuario_id = ANY($3::uuid[]) OR r.equipo_id = ANY($4::int[]))";
const CHECKLIST = `SELECT 1 FROM checklists r WHERE r.tenant_id = $1 AND r.id = $2::bigint AND ${DE_PERSONA_O_UNIDAD}`;
const FATIGA = `SELECT 1 FROM fatiga_registros r WHERE r.tenant_id = $1 AND r.id = $2::bigint AND ${DE_PERSONA_O_UNIDAD}`;
const IPERC = `SELECT 1 FROM ipercs r WHERE r.tenant_id = $1 AND r.id = $2::bigint
  AND (${DE_PERSONA_O_UNIDAD}
       OR EXISTS (SELECT 1 FROM iperc_firmantes x
                   WHERE x.tenant_id = r.tenant_id AND x.iperc_id = r.id AND x.usuario_id = $5::uuid))`;
const ORDEN = `SELECT 1 FROM ordenes_trabajo r WHERE r.tenant_id = $1 AND r.id = $2::bigint
  AND (r.creado_por = ANY($3::uuid[]) OR r.asignado_a = ANY($3::uuid[]) OR r.equipo_id = ANY($4::int[]))`;

const CONSULTA_POR_TIPO: Readonly<Record<string, string>> = {
  checklist: CHECKLIST,
  [FIRMA_DEL_LIDER]: CHECKLIST,
  [FIRMA_DE_FATIGA]: FATIGA,
  [FIRMA_DE_REVISION]: FATIGA,
  iperc: IPERC,
  ot_recepcion: ORDEN,
};

/** Corta con 404 (igual que al abrirlo) si el registro no es de su equipo. */
export async function exigirQueSeaDeSuEquipo(
  client: PoolClient,
  tenantId: string,
  usuario: { id: string; rol: string },
  referencia: { tipo: string; id: string }
): Promise<void> {
  const consulta = esLider(usuario.rol) ? CONSULTA_POR_TIPO[referencia.tipo] : undefined;
  if (!consulta) return;
  const suyo = await visibilidadDe(client, tenantId, usuario);
  const id = Number(referencia.id);
  const params = [tenantId, id, suyo?.usuarioIds ?? [], suyo?.equipoIds ?? []];
  const r =
    Number.isSafeInteger(id) && id > 0
      ? await client.query(consulta, consulta === IPERC ? [...params, usuario.id] : params)
      : null;
  if (!r?.rowCount) throw new AppError(404, "Ese registro no es de tu equipo.");
}
