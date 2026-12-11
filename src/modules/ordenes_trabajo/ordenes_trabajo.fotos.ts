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
    abierta,
    fotos: r.rows.map(({ subido_por, ...f }) => ({
      ...f,
      puede_borrar: abierta && puedeBorrar(usuario, subido_por),
    })),
  };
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
