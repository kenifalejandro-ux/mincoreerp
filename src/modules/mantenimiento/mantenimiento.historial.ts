/** src/modules/mantenimiento/mantenimiento.historial.ts
 *
 * Historial diario (M13): una FOTO por unidad y día en `mantenimiento_historial_diario`. Lo guarda la tarea
 * nocturna (PR2); aquí solo está sacar la foto y guardarla. Con esto el cumplimiento del preventivo tiene una
 * serie real: no se puede reconstruir hacia atrás porque depende de las lecturas de ese día.
 *
 * Qué lleva cada fila:
 *  - tipo, área y propiedad de la unidad EN ESE DÍA (si después cambian o la unidad se quita, la foto no).
 *  - estado de la unidad y estado del preventivo, tal como los calcula el servidor al sacar la foto.
 *  - horas perdidas de ese día: órdenes correctivas, mismo cálculo de Indicadores (D3, tope 24 h por unidad).
 *
 * Sobre la fecha: el estado de la unidad y el del preventivo son los de AHORA, no los de `fecha`; solo las horas
 * perdidas se calculan para el día pedido. Por eso la tarea nocturna guarda el día que acaba de terminar (casi
 * el mismo estado) y por eso una fecha FUTURA se rechaza. No se rellenan días pasados: sería inventarlos.
 *
 * Autonomía: las horas perdidas salen de Órdenes de trabajo y el estado de la unidad de Órdenes y Checklists;
 * cada fuente se lee solo si la empresa la tiene (`Fuentes`). Sin Órdenes las horas van en `null`, que no es
 * cero. El preventivo es del propio módulo y siempre se calcula. Todo corre dentro de `withTenant`.
 *
 * Una foto no se reescribe: repetir un día no pisa lo ya guardado (solo suma unidades que faltaban). */
import type { PoolClient } from "pg";

import { AppError } from "../../server/shared/middlewares/error.middleware";
import type { EstadoPreventivo } from "./mantenimiento.calculo";
import type { EstadoDeUnidad, Fuentes } from "./mantenimiento.estado";
import { ventana } from "./mantenimiento.indicadores";
import { resumenPreventivo } from "./mantenimiento.preventivo";
import { MantenimientoService } from "./mantenimiento.service";

const service = new MantenimientoService();

export interface FilaDeHistorial {
  equipo_id: number;
  tipo: string;
  area_id: number | null;
  propiedad: "propia" | "alquilada";
  estado_unidad: EstadoDeUnidad;
  /** null = la unidad no tiene plan. */
  estado_preventivo: EstadoPreventivo | null;
  /** null = la empresa no tiene Órdenes de trabajo (no se sabe, no es cero). */
  horas_perdidas: number | null;
}

/** Los límites del día en hora de Lima, y qué día es hoy allá. */
async function limitesDelDia(client: PoolClient, fecha: string) {
  const r = await client.query<{ inicio: Date; fin: Date; hoy: string }>(
    `SELECT ($1::date)::timestamp AT TIME ZONE 'America/Lima' AS inicio,
            (($1::date + 1))::timestamp AT TIME ZONE 'America/Lima' AS fin,
            to_char((now() AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS hoy`,
    [fecha]
  );
  return r.rows[0];
}

/** ¿Ya hay foto de ese día? La tarea nocturna lo pregunta antes de calcular nada. */
export async function fotoDelDiaYaGuardada(client: PoolClient, tenantId: string, fecha: string) {
  const r = await client.query(
    "SELECT 1 FROM mantenimiento_historial_diario WHERE tenant_id = $1 AND fecha = $2::date LIMIT 1",
    [tenantId, fecha]
  );
  return (r.rowCount ?? 0) > 0;
}

/** La foto de todas las unidades activas, sin guardarla. */
export async function sacarFotoDelDia(
  client: PoolClient,
  tenantId: string,
  fecha: string,
  fuentes: Fuentes
): Promise<FilaDeHistorial[]> {
  const { inicio, fin, hoy } = await limitesDelDia(client, fecha);
  if (fecha > hoy)
    throw new AppError(400, "No se puede guardar el historial de un día que no llegó");

  const { equipos } = await service.listarEquipos(client, tenantId, {}, fuentes);
  if (equipos.length === 0) return [];
  const preventivo = new Map(
    (await resumenPreventivo(client, tenantId)).equipos.map((f) => [f.equipo_id, f.estado])
  );
  const horas = fuentes.conOrdenes
    ? (
        await ventana(
          client,
          tenantId,
          equipos.map((e) => e.id),
          inicio,
          fin
        )
      ).porUnidad
    : null;

  return equipos.map((e) => ({
    equipo_id: e.id,
    tipo: e.tipo,
    area_id: e.area_id,
    propiedad: e.propiedad,
    estado_unidad: e.estado ?? "operativa",
    estado_preventivo: preventivo.get(e.id) ?? null,
    horas_perdidas: horas ? Math.round((horas.get(e.id)?.horas ?? 0) * 100) / 100 : null,
  }));
}

/** Saca la foto y la guarda. Idempotente: lo ya guardado de ese día no se toca. Devuelve cuántas filas entraron. */
export async function guardarFotoDelDia(
  client: PoolClient,
  tenantId: string,
  fecha: string,
  fuentes: Fuentes
): Promise<{ guardadas: number }> {
  const filas = await sacarFotoDelDia(client, tenantId, fecha, fuentes);
  if (filas.length === 0) return { guardadas: 0 };
  const r = await client.query(
    `INSERT INTO mantenimiento_historial_diario
       (tenant_id, fecha, equipo_id, tipo, area_id, propiedad, estado_unidad, estado_preventivo, horas_perdidas)
     SELECT $1, $2::date, f.equipo_id, f.tipo, f.area_id, f.propiedad, f.estado_unidad,
            f.estado_preventivo, f.horas_perdidas
       FROM unnest($3::int[], $4::text[], $5::int[], $6::text[], $7::text[], $8::text[], $9::numeric[])
            AS f(equipo_id, tipo, area_id, propiedad, estado_unidad, estado_preventivo, horas_perdidas)
     ON CONFLICT (tenant_id, fecha, equipo_id) DO NOTHING`,
    [
      tenantId,
      fecha,
      filas.map((f) => f.equipo_id),
      filas.map((f) => f.tipo),
      filas.map((f) => f.area_id),
      filas.map((f) => f.propiedad),
      filas.map((f) => f.estado_unidad),
      filas.map((f) => f.estado_preventivo),
      filas.map((f) => f.horas_perdidas),
    ]
  );
  return { guardadas: r.rowCount ?? 0 };
}
