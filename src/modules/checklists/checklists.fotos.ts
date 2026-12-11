/** src/modules/checklists/checklists.fotos.ts
 *
 * La foto de una falla (0223): opcional, una por pregunta marcada «malo», y la sube quien llenó el checklist. El
 * celular la identifica por el código del checklist (el que generó al llenarlo) y la pregunta: así funciona sin
 * señal, enviándose después de su checklist. Todo corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import {
  borrarArchivoDocumento,
  construirKeyFotoDeFalla,
  guardarArchivoDocumento,
  type DriverDocumento,
} from "../../server/services/documentStorage";
import { AppError } from "../../server/shared/middlewares/error.middleware";

export async function agregarFotoDeFalla(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  clienteUuid: string,
  pregunta: string,
  archivo: { buffer: Buffer; mimetype: string; originalname: string }
) {
  // El checklist por el código con que se registró (la clave con la que ya se evita duplicarlo).
  const checklist = await client.query<{ id: number }>(
    `SELECT c.id FROM idempotency_keys k
       JOIN checklists c ON c.tenant_id = k.tenant_id AND c.id = k.fila_id
      WHERE k.tenant_id = $1 AND k.modulo = 'checklists' AND k.cliente_uuid = $2 AND c.usuario_id = $3`,
    [tenantId, clienteUuid, usuarioId]
  );
  if (!checklist.rows[0]) throw new AppError(404, "No se encontró el checklist de esta foto");
  const checklistId = checklist.rows[0].id;
  const falla = await client.query<{ descripcion: string }>(
    `SELECT descripcion FROM checklist_items
      WHERE tenant_id = $1 AND checklist_id = $2 AND estado = 'malo' AND descripcion = $3 LIMIT 1`,
    [tenantId, checklistId, pregunta]
  );
  if (!falla.rows[0]) throw new AppError(409, "Esa pregunta no tiene una falla en el checklist");

  const ya = await client.query<{ id: number }>(
    "SELECT id FROM checklist_fotos WHERE tenant_id = $1 AND checklist_id = $2 AND descripcion = $3",
    [tenantId, checklistId, pregunta]
  );
  if (ya.rows[0]) return { id: ya.rows[0].id, checklistId, creada: false };

  const key = construirKeyFotoDeFalla(tenantId, checklistId, archivo.originalname);
  const { driver, bytes } = await guardarArchivoDocumento(key, archivo.buffer, archivo.mimetype);
  try {
    const r = await client.query<{ id: number }>(
      `INSERT INTO checklist_fotos
         (tenant_id, checklist_id, descripcion, storage_driver, storage_key, mime, bytes, subido_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (tenant_id, checklist_id, descripcion) DO NOTHING
       RETURNING id`,
      [tenantId, checklistId, pregunta, driver, key, archivo.mimetype, bytes, usuarioId]
    );
    if (!r.rows[0]) {
      // Dos envíos a la vez: quedó el otro; este archivo sobra.
      await borrarArchivoDocumento(driver, key);
      return { id: null, checklistId, creada: false };
    }
    return { id: r.rows[0].id, checklistId, creada: true };
  } catch (error) {
    await borrarArchivoDocumento(driver, key);
    throw error;
  }
}

export async function fotosDelChecklist(client: PoolClient, tenantId: string, checklistId: number) {
  const r = await client.query<{ id: number; descripcion: string }>(
    `SELECT id, descripcion FROM checklist_fotos
      WHERE tenant_id = $1 AND checklist_id = $2 ORDER BY id`,
    [tenantId, checklistId]
  );
  return r.rows;
}

export async function leerFotoDeFalla(
  client: PoolClient,
  tenantId: string,
  checklistId: number,
  fotoId: number
) {
  const r = await client.query<{
    storage_driver: DriverDocumento;
    storage_key: string;
    mime: string;
  }>(
    `SELECT storage_driver, storage_key, mime FROM checklist_fotos
      WHERE tenant_id = $1 AND checklist_id = $2 AND id = $3`,
    [tenantId, checklistId, fotoId]
  );
  if (!r.rows[0]) throw new AppError(404, "Esa foto no está en el checklist");
  return r.rows[0];
}

/** Quita las filas de un checklist y devuelve sus archivos, para borrarlos cuando el borrado se confirmó. */
export async function quitarFotosDelChecklist(
  client: PoolClient,
  tenantId: string,
  checklistId: number
) {
  const r = await client.query<{ storage_driver: DriverDocumento; storage_key: string }>(
    `DELETE FROM checklist_fotos WHERE tenant_id = $1 AND checklist_id = $2
     RETURNING storage_driver, storage_key`,
    [tenantId, checklistId]
  );
  return r.rows;
}
