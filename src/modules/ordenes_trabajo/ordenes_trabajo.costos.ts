/** src/modules/ordenes_trabajo/ordenes_trabajo.costos.ts
 *
 * Horas de taller y servicios externos de una orden (M14, costos): anotar, quitar y listar. Con los repuestos de la
 * orden forman su costo; la valorización (tarifa por hora) y los totales llegan en otras entregas.
 *
 * Reglas: en una orden abierta, en progreso o COMPLETADA (no en una cancelada; a diferencia de los repuestos, que
 * se cierran al completar porque ahí sale el stock); hasta `MAX_LINEAS_POR_ORDEN` de cada cosa; el mecánico es opcional y, si viene, es una persona activa de la empresa; la fecha de las horas no puede ser de un
 * día que no llegó (hora de Lima). Un reintento con el mismo `cliente_uuid` no repite la línea.
 *
 * Autonomía: el proveedor del servicio se escribe a mano (no lee Proveedores). La tarifa por hora sale de la
 * configuración de Mantenimiento solo si la empresa tiene ese módulo. Corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import type {
  AnotarHorasInput,
  AnotarServicioInput,
} from "../../server/schemas/ordenes_trabajo.schema";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { huellaDeRegistro, idempotentInsert } from "../../server/shared/utils/idempotentInsert";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";
import { bloquearOrden, MAX_LINEAS_POR_ORDEN } from "./ordenes_trabajo.repuestos";

export type TipoDeCosto = "horas" | "servicios";

const TABLA: Record<TipoDeCosto, string> = {
  horas: "orden_trabajo_horas",
  servicios: "orden_trabajo_servicios",
};

const SELECT: Record<TipoDeCosto, string> = {
  horas: `SELECT h.id::int AS id, h.orden_trabajo_id, h.mecanico_id, m.nombre AS mecanico,
                 to_char(h.fecha, 'YYYY-MM-DD') AS fecha, h.horas::float8 AS horas, h.nota,
                 h.creado_en, u.nombre AS anotado_por
            FROM orden_trabajo_horas h
            LEFT JOIN usuarios m ON m.id = h.mecanico_id
            LEFT JOIN usuarios u ON u.id = h.creado_por`,
  servicios: `SELECT s.id::int AS id, s.orden_trabajo_id, s.descripcion, s.proveedor,
                     s.monto::float8 AS monto, s.creado_en, u.nombre AS anotado_por
                FROM orden_trabajo_servicios s
                LEFT JOIN usuarios u ON u.id = s.creado_por`,
};
const ALIAS: Record<TipoDeCosto, string> = { horas: "h", servicios: "s" };

async function leer(client: PoolClient, tenantId: string, tipo: TipoDeCosto, id: number) {
  const a = ALIAS[tipo];
  const r = await client.query(`${SELECT[tipo]} WHERE ${a}.tenant_id = $1 AND ${a}.id = $2`, [
    tenantId,
    id,
  ]);
  return r.rows[0] ?? null;
}

/** Una orden completada SÍ admite horas y servicios (la factura de un taller suele llegar después del cierre); una
 *  cancelada no tiene costo que cargar. */
function exigirNoCancelada(estado: string) {
  if (estado === "cancelada") {
    throw new AppError(409, "La orden está cancelada: no lleva horas ni servicios");
  }
}

/** Antes de anotar: la orden no cancelada (bloqueada) y con lugar para una línea más. */
async function prepararLinea(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  tipo: TipoDeCosto
) {
  exigirNoCancelada(await bloquearOrden(client, tenantId, ordenId));
  const total = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${TABLA[tipo]} WHERE tenant_id = $1 AND orden_trabajo_id = $2`,
    [tenantId, ordenId]
  );
  if (total.rows[0].n >= MAX_LINEAS_POR_ORDEN) {
    throw new AppError(
      409,
      `Una orden admite hasta ${MAX_LINEAS_POR_ORDEN} ${tipo === "horas" ? "registros de horas" : "servicios"}`
    );
  }
}

/** Las horas y los servicios de una orden, en el orden en que se anotaron. */
export async function costosDeLaOrden(client: PoolClient, tenantId: string, ordenId: number) {
  const orden = await client.query(
    `SELECT 1 FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId]
  );
  if (!orden.rows[0]) throw new AppError(404, "Orden de trabajo no encontrada");
  const lista = async (tipo: TipoDeCosto) => {
    const a = ALIAS[tipo];
    const r = await client.query(
      `${SELECT[tipo]} WHERE ${a}.tenant_id = $1 AND ${a}.orden_trabajo_id = $2 ORDER BY ${a}.id`,
      [tenantId, ordenId]
    );
    return r.rows;
  };
  return {
    horas: await lista("horas"),
    servicios: await lista("servicios"),
    ...(await tarifaDeLaEmpresa(client, tenantId)),
  };
}

/** La tarifa por hora del taller vive en la configuración de Mantenimiento (M14, PR 2). Se lee solo si la empresa
 *  tiene ese módulo (opcional en registry.ts); sin él, o sin tarifa, la mano de obra queda «sin valorizar». */
async function tarifaDeLaEmpresa(client: PoolClient, tenantId: string) {
  if (!(await empresaTieneModulo(client, tenantId, "mantenimiento"))) {
    return { con_mantenimiento: false, tarifa_hora: null };
  }
  const r = await client.query<{ tarifa_hora: number | null }>(
    `SELECT tarifa_hora::float8 AS tarifa_hora FROM mantenimiento_config WHERE tenant_id = $1`,
    [tenantId]
  );
  return { con_mantenimiento: true, tarifa_hora: r.rows[0]?.tarifa_hora ?? null };
}

export async function anotarHoras(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  ordenId: number,
  data: AnotarHorasInput
) {
  return idempotentInsert({
    client,
    tenantId,
    modulo: "ordenes_trabajo",
    clienteUuid: data.cliente_uuid,
    huellaObligatoria: true,
    huella: huellaDeRegistro("ot_horas", {
      orden: ordenId,
      mecanico_id: data.mecanico_id,
      fecha: data.fecha,
      horas: data.horas,
      nota: data.nota,
    }),
    insertar: async () => {
      await prepararLinea(client, tenantId, ordenId, "horas");
      // El 2026-02-30 no existe: se valida antes de la base (un error ahí abortaría la transacción).
      const enUtc = new Date(`${data.fecha}T00:00:00Z`);
      if (Number.isNaN(enUtc.getTime()) || enUtc.toISOString().slice(0, 10) !== data.fecha) {
        throw new AppError(400, "Esa fecha no existe");
      }
      const dia = await client.query<{ futura: boolean }>(
        `SELECT $1::date > (now() AT TIME ZONE 'America/Lima')::date AS futura`,
        [data.fecha]
      );
      if (dia.rows[0].futura) throw new AppError(400, "No se anotan horas de un día que no llegó");
      if (data.mecanico_id) {
        const m = await client.query(
          `SELECT 1 FROM usuarios WHERE tenant_id = $1 AND id = $2 AND activo`,
          [tenantId, data.mecanico_id]
        );
        if (!m.rows[0]) throw new AppError(404, "Esa persona no está en la empresa");
      }
      const r = await client.query<{ id: number }>(
        `INSERT INTO orden_trabajo_horas
           (tenant_id, orden_trabajo_id, mecanico_id, fecha, horas, nota, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id::int AS id`,
        [tenantId, ordenId, data.mecanico_id ?? null, data.fecha, data.horas, data.nota, usuarioId]
      );
      const id = r.rows[0].id;
      return { id, fila: await leer(client, tenantId, "horas", id) };
    },
    recuperar: (id) => leer(client, tenantId, "horas", id),
  });
}

export async function anotarServicio(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  ordenId: number,
  data: AnotarServicioInput
) {
  return idempotentInsert({
    client,
    tenantId,
    modulo: "ordenes_trabajo",
    clienteUuid: data.cliente_uuid,
    huellaObligatoria: true,
    huella: huellaDeRegistro("ot_servicio", {
      orden: ordenId,
      descripcion: data.descripcion,
      proveedor: data.proveedor,
      monto: data.monto,
    }),
    insertar: async () => {
      await prepararLinea(client, tenantId, ordenId, "servicios");
      const r = await client.query<{ id: number }>(
        `INSERT INTO orden_trabajo_servicios
           (tenant_id, orden_trabajo_id, descripcion, proveedor, monto, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id::int AS id`,
        [tenantId, ordenId, data.descripcion, data.proveedor, data.monto, usuarioId]
      );
      const id = r.rows[0].id;
      return { id, fila: await leer(client, tenantId, "servicios", id) };
    },
    recuperar: (id) => leer(client, tenantId, "servicios", id),
  });
}

/** Quita una línea de una orden no cancelada. Devuelve lo que se quitó (para la auditoría). */
export async function quitarCosto(
  client: PoolClient,
  tenantId: string,
  tipo: TipoDeCosto,
  ordenId: number,
  lineaId: number
) {
  exigirNoCancelada(await bloquearOrden(client, tenantId, ordenId));
  const fila = await leer(client, tenantId, tipo, lineaId);
  if (!fila || fila.orden_trabajo_id !== ordenId) {
    throw new AppError(
      404,
      tipo === "horas" ? "Esas horas no están en la orden" : "Ese servicio no está en la orden"
    );
  }
  await client.query(`DELETE FROM ${TABLA[tipo]} WHERE tenant_id = $1 AND id = $2`, [
    tenantId,
    lineaId,
  ]);
  return fila;
}
