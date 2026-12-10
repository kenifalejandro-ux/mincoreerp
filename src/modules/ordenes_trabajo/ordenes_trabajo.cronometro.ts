/** src/modules/ordenes_trabajo/ordenes_trabajo.cronometro.ts
 *
 * «En espera» y el cronómetro de una orden (0221). El cronómetro corre cuando el mecánico empieza o reanuda; al
 * pausar, completar o cambiar de responsable, lo contado queda como horas de taller (las mismas que se anotan a
 * mano, así que el jefe las puede quitar y corregir). Todo corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import { AppError } from "../../server/shared/middlewares/error.middleware";

/** Lo que cabe en una línea de horas (0216). */
const MAX_HORAS = 24;

async function bloquear(client: PoolClient, tenantId: string, ordenId: number) {
  const r = await client.query<{
    estado: string;
    asignado_a: string | null;
    espera_desde: Date | null;
    cronometro_por: string | null;
    segundos: number | null;
    dia: string | null;
  }>(
    `SELECT estado, asignado_a, espera_desde, cronometro_por,
            EXTRACT(EPOCH FROM now() - cronometro_desde)::float8 AS segundos,
            to_char(cronometro_desde AT TIME ZONE 'America/Lima', 'YYYY-MM-DD') AS dia
       FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`,
    [tenantId, ordenId]
  );
  if (!r.rows[0]) throw new AppError(404, "Orden de trabajo no encontrada");
  return r.rows[0];
}

const limpiarCronometro = (client: PoolClient, tenantId: string, ordenId: number) =>
  client.query(
    `UPDATE ordenes_trabajo SET cronometro_desde = NULL, cronometro_por = NULL
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId]
  );

/** Detiene el cronómetro, si corre, y guarda lo contado como horas de quien lo tenía. Devuelve las horas
 *  guardadas (0 si no corría o contó menos de 18 segundos, que redondea a nada). */
export async function detenerCronometro(client: PoolClient, tenantId: string, ordenId: number) {
  const orden = await bloquear(client, tenantId, ordenId);
  if (orden.segundos === null || !orden.dia) return 0;
  const contadas = orden.segundos / 3600;
  const horas = Math.round(Math.min(contadas, MAX_HORAS) * 100) / 100;
  if (horas > 0) {
    await client.query(
      `INSERT INTO orden_trabajo_horas
         (tenant_id, orden_trabajo_id, mecanico_id, fecha, horas, nota, creado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $3)`,
      [
        tenantId,
        ordenId,
        orden.cronometro_por,
        orden.dia,
        horas,
        contadas > MAX_HORAS ? "Cronómetro: pasó de 24 h, revisar" : "Cronómetro",
      ]
    );
  }
  await limpiarCronometro(client, tenantId, ordenId);
  return horas;
}

/** Al cancelar no hay costo que cargar: lo contado se descarta. */
export const descartarCronometro = limpiarCronometro;

/** Empieza a contar para esta persona. Con otra orden contando, se le pide pausarla primero. */
export async function iniciarCronometro(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  usuarioId: string
) {
  const otra = await client.query<{ id: number }>(
    `SELECT id FROM ordenes_trabajo WHERE tenant_id = $1 AND cronometro_por = $2 AND id <> $3`,
    [tenantId, usuarioId, ordenId]
  );
  if (otra.rows[0]) {
    throw new AppError(
      409,
      `Estás contando tiempo en la OT #${otra.rows[0].id}: páusala o complétala primero`
    );
  }
  await client.query(
    `UPDATE ordenes_trabajo SET cronometro_desde = now(), cronometro_por = $3
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId, usuarioId]
  );
}

export const quitarEspera = (client: PoolClient, tenantId: string, ordenId: number) =>
  client.query(
    `UPDATE ordenes_trabajo SET espera_desde = NULL, espera_motivo = NULL
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId]
  );

export async function pausarOrden(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  motivo: string
) {
  const orden = await bloquear(client, tenantId, ordenId);
  if (orden.estado !== "en_progreso") {
    throw new AppError(409, "Solo se pausa una orden en progreso");
  }
  if (orden.espera_desde) throw new AppError(409, "La orden ya está en espera");
  const horas = await detenerCronometro(client, tenantId, ordenId);
  await client.query(
    `UPDATE ordenes_trabajo SET espera_desde = now(), espera_motivo = $3
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId, motivo]
  );
  return { horas };
}

/** Sale de la espera. Si es el mecánico, además vuelve a contar (también sirve para empezar a contar en una orden
 *  que otro dejó en progreso). */
export async function reanudarOrden(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  usuario: { id: string; rol: string }
) {
  const orden = await bloquear(client, tenantId, ordenId);
  const cuenta = usuario.rol === "mecanico";
  if (
    orden.estado !== "en_progreso" ||
    (!orden.espera_desde && (!cuenta || orden.cronometro_por))
  ) {
    throw new AppError(409, "La orden no está en espera");
  }
  await quitarEspera(client, tenantId, ordenId);
  if (cuenta) await iniciarCronometro(client, tenantId, ordenId, usuario.id);
  return { horas: 0 };
}

/** Tras reasignar: lo que contaba quien ya no tiene la orden queda guardado a su nombre. */
export async function detenerSiCambioElResponsable(
  client: PoolClient,
  tenantId: string,
  ordenId: number
) {
  const orden = await bloquear(client, tenantId, ordenId);
  if (orden.cronometro_por && orden.cronometro_por !== orden.asignado_a) {
    await detenerCronometro(client, tenantId, ordenId);
  }
}
