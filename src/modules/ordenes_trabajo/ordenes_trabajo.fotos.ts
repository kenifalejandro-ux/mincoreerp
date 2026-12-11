/** src/modules/ordenes_trabajo/ordenes_trabajo.fotos.ts
 *
 * Las fotos de una orden (0222, F8). La imagen va al almacenamiento de archivos; aquí queda la fila que la
 * referencia. Se suben y se borran mientras la orden no está cerrada: al cerrar, lo que hay es la evidencia.
 * Corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import {
  borrarArchivoDocumento,
  construirKeyFotoDeOrden,
  guardarArchivoDocumento,
  type DriverDocumento,
} from "../../server/services/documentStorage";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";

export const MAX_FOTOS_POR_ORDEN = 10;

export interface ArchivoDeFoto {
  storage_driver: DriverDocumento;
  storage_key: string;
}

/** La orden bloqueada: dos subidas a la vez no pasan juntas el tope. */
async function exigirAbierta(client: PoolClient, tenantId: string, ordenId: number) {
  const r = await client.query<{ estado: string }>(
    "SELECT estado FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE",
    [tenantId, ordenId]
  );
  if (!r.rows[0]) throw new AppError(404, "Orden de trabajo no encontrada");
  if (r.rows[0].estado !== "abierta" && r.rows[0].estado !== "en_progreso") {
    throw new AppError(409, "La orden ya está cerrada: sus fotos no se cambian");
  }
}

/** Quién borra: quien la subió, el jefe de mantenimiento o el administrador. */
const puedeBorrar = (usuario: { id: string; rol: string }, subidaPor: string | null) =>
  usuario.rol === "admin" || usuario.rol === "jefe_mantenimiento" || subidaPor === usuario.id;

export async function listarFotos(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  usuario: { id: string; rol: string }
) {
  const orden = await client.query<{ estado: string }>(
    "SELECT estado FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2",
    [tenantId, ordenId]
  );
  if (!orden.rows[0]) throw new AppError(404, "Orden de trabajo no encontrada");
  const abierta = ["abierta", "en_progreso"].includes(orden.rows[0].estado);
  const r = await client.query<{
    id: number;
    creado_en: Date;
    subido_por: string | null;
    subido_por_nombre: string | null;
  }>(
    `SELECT f.id, f.creado_en, f.subido_por, u.nombre AS subido_por_nombre
       FROM orden_trabajo_fotos f
       LEFT JOIN usuarios u ON u.id = f.subido_por
      WHERE f.tenant_id = $1 AND f.orden_trabajo_id = $2
      ORDER BY f.id`,
    [tenantId, ordenId]
  );
  return {
    maximo: MAX_FOTOS_POR_ORDEN,
    de_fallas: await fotosDeLasFallas(client, tenantId, ordenId),
    abierta,
    fotos: r.rows.map(({ subido_por, ...f }) => ({
      ...f,
      puede_borrar: abierta && puedeBorrar(usuario, subido_por),
    })),
  };
}

/** Las fotos que el conductor tomó de las fallas que esta orden cubre (checklist 0223). Solo se leen si la
 *  empresa tiene Checklists. No cuentan en el tope ni se borran desde la orden. */
const DE_SUS_FALLAS = `FROM orden_trabajo_hallazgos h
       JOIN checklist_fotos cf
         ON cf.tenant_id = h.tenant_id AND cf.checklist_id = h.checklist_id
        AND lower(btrim(cf.descripcion)) = lower(btrim(h.descripcion))
      WHERE h.tenant_id = $1 AND h.orden_trabajo_id = $2`;

async function fotosDeLasFallas(client: PoolClient, tenantId: string, ordenId: number) {
  if (!(await empresaTieneModulo(client, tenantId, "checklists"))) return [];
  const r = await client.query<{ id: number; descripcion: string }>(
    `SELECT DISTINCT cf.id, cf.descripcion ${DE_SUS_FALLAS} ORDER BY cf.id`,
    [tenantId, ordenId]
  );
  return r.rows;
}

export async function leerFotoDeUnaFalla(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  fotoId: number
) {
  const no = new AppError(404, "Esa foto no está en la orden");
  if (!(await empresaTieneModulo(client, tenantId, "checklists"))) throw no;
  const r = await client.query<ArchivoDeFoto & { mime: string }>(
    `SELECT cf.storage_driver, cf.storage_key, cf.mime ${DE_SUS_FALLAS} AND cf.id = $3 LIMIT 1`,
    [tenantId, ordenId, fotoId]
  );
  if (!r.rows[0]) throw no;
  return r.rows[0];
}

export async function agregarFoto(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  ordenId: number,
  archivo: { buffer: Buffer; mimetype: string; originalname: string }
) {
  await exigirAbierta(client, tenantId, ordenId);
  const total = await client.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM orden_trabajo_fotos WHERE tenant_id = $1 AND orden_trabajo_id = $2",
    [tenantId, ordenId]
  );
  if (total.rows[0].n >= MAX_FOTOS_POR_ORDEN) {
    throw new AppError(409, `Una orden admite hasta ${MAX_FOTOS_POR_ORDEN} fotos`);
  }
  const key = construirKeyFotoDeOrden(tenantId, ordenId, archivo.originalname);
  const { driver, bytes } = await guardarArchivoDocumento(key, archivo.buffer, archivo.mimetype);
  try {
    const r = await client.query<{ id: number }>(
      `INSERT INTO orden_trabajo_fotos
         (tenant_id, orden_trabajo_id, storage_driver, storage_key, mime, bytes, subido_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [tenantId, ordenId, driver, key, archivo.mimetype, bytes, usuarioId]
    );
    return { id: r.rows[0].id };
  } catch (error) {
    // Sin su fila el archivo quedaría huérfano.
    await borrarArchivoDocumento(driver, key);
    throw error;
  }
}

export async function leerFoto(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  fotoId: number
) {
  const r = await client.query<ArchivoDeFoto & { mime: string }>(
    `SELECT storage_driver, storage_key, mime FROM orden_trabajo_fotos
      WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND id = $3`,
    [tenantId, ordenId, fotoId]
  );
  if (!r.rows[0]) throw new AppError(404, "Esa foto no está en la orden");
  return r.rows[0];
}

/** Quita la fila y devuelve dónde estaba el archivo, para borrarlo cuando la transacción ya se confirmó. */
export async function quitarFoto(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  fotoId: number,
  usuario: { id: string; rol: string }
): Promise<ArchivoDeFoto> {
  await exigirAbierta(client, tenantId, ordenId);
  const r = await client.query<ArchivoDeFoto & { subido_por: string | null }>(
    `SELECT storage_driver, storage_key, subido_por FROM orden_trabajo_fotos
      WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND id = $3`,
    [tenantId, ordenId, fotoId]
  );
  if (!r.rows[0]) throw new AppError(404, "Esa foto no está en la orden");
  if (!puedeBorrar(usuario, r.rows[0].subido_por)) {
    throw new AppError(403, "Solo la borra quien la subió, el jefe o el administrador");
  }
  await client.query("DELETE FROM orden_trabajo_fotos WHERE tenant_id = $1 AND id = $2", [
    tenantId,
    fotoId,
  ]);
  return r.rows[0];
}

/** Los archivos de una orden, para borrarlos después de borrar la orden (las filas caen solas). */
export async function archivosDeLaOrden(client: PoolClient, tenantId: string, ordenId: number) {
  const r = await client.query<ArchivoDeFoto>(
    `SELECT storage_driver, storage_key FROM orden_trabajo_fotos
      WHERE tenant_id = $1 AND orden_trabajo_id = $2`,
    [tenantId, ordenId]
  );
  return r.rows;
}

export const borrarArchivos = (archivos: ArchivoDeFoto[]) =>
  Promise.all(archivos.map((a) => borrarArchivoDocumento(a.storage_driver, a.storage_key)));
