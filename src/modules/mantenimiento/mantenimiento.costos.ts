/** src/modules/mantenimiento/mantenimiento.costos.ts
 *
 * Costos de mantenimiento en Indicadores (M14, PR 4): lo que costaron las órdenes del periodo contra el presupuesto.
 *
 * Definiciones:
 *  - Cuentan las órdenes COMPLETADAS cuyo cierre cae en el periodo y que son de una unidad del filtro. Una orden se
 *    carga al periodo de su cierre aunque sus horas o servicios se anoten después; las canceladas nunca cuentan, y
 *    las que solo tienen texto libre (sin unidad del maestro) quedan fuera, igual que en los demás indicadores.
 *  - Repuestos = cantidad × precio de las líneas no anuladas; las que no tienen precio se cuentan aparte.
 *  - Mano de obra = horas de taller × la tarifa de Configuración; sin tarifa y con horas, `null` (sin valorizar).
 *  - Servicios externos = suma de sus montos.
 *  - Presupuesto del periodo = presupuesto mensual × días ÷ 30. Sin presupuesto, `null` y no hay ✓/✗.
 *
 * Autonomía: las órdenes, sus horas, servicios y repuestos son de Órdenes de trabajo: sin ese módulo todo va en
 * `null` (no es cero). La tarifa y el presupuesto son de este módulo. Corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

export const UNIDADES_MAS_CARAS = 5;
const DIAS_DEL_MES = 30;

const redondear = (n: number) => Math.round(n * 100) / 100;

export async function costosDelPeriodo(
  client: PoolClient,
  tenantId: string,
  equipos: { id: number; placa_codigo: string }[],
  desde: Date,
  hasta: Date,
  dias: number,
  config: { tarifa_hora: number | null; presupuesto_mensual: number | null }
) {
  const r = await client.query<{
    equipo_id: number;
    ordenes: number;
    repuestos: number;
    sin_precio: number;
    horas: number;
    servicios: number;
  }>(
    `WITH o AS (
       SELECT id, equipo_id FROM ordenes_trabajo
        WHERE tenant_id = $1 AND estado = 'completada' AND equipo_id = ANY($2::int[])
          AND fecha_cierre >= $3 AND fecha_cierre < $4
     ),
     r AS (
       SELECT l.orden_trabajo_id,
              sum(l.cantidad * l.precio_unitario) FILTER (WHERE l.precio_unitario IS NOT NULL) AS monto,
              count(*) FILTER (WHERE l.precio_unitario IS NULL) AS sin_precio
         FROM orden_trabajo_repuestos l JOIN o ON o.id = l.orden_trabajo_id
        WHERE l.tenant_id = $1 AND l.estado <> 'anulado'
        GROUP BY l.orden_trabajo_id
     ),
     h AS (
       SELECT x.orden_trabajo_id, sum(x.horas) AS horas
         FROM orden_trabajo_horas x JOIN o ON o.id = x.orden_trabajo_id
        WHERE x.tenant_id = $1 GROUP BY x.orden_trabajo_id
     ),
     s AS (
       SELECT x.orden_trabajo_id, sum(x.monto) AS monto
         FROM orden_trabajo_servicios x JOIN o ON o.id = x.orden_trabajo_id
        WHERE x.tenant_id = $1 GROUP BY x.orden_trabajo_id
     )
     SELECT o.equipo_id::int AS equipo_id, count(*)::int AS ordenes,
            COALESCE(sum(r.monto), 0)::float8 AS repuestos,
            COALESCE(sum(r.sin_precio), 0)::int AS sin_precio,
            COALESCE(sum(h.horas), 0)::float8 AS horas,
            COALESCE(sum(s.monto), 0)::float8 AS servicios
       FROM o
       LEFT JOIN r ON r.orden_trabajo_id = o.id
       LEFT JOIN h ON h.orden_trabajo_id = o.id
       LEFT JOIN s ON s.orden_trabajo_id = o.id
      GROUP BY o.equipo_id`,
    [tenantId, equipos.map((e) => e.id), desde, hasta]
  );

  const { tarifa_hora: tarifa, presupuesto_mensual: mensual } = config;
  const manoDeObra = (horas: number) =>
    horas === 0 ? 0 : tarifa === null ? null : redondear(horas * tarifa);
  const placa = new Map(equipos.map((e) => [e.id, e.placa_codigo]));

  const porUnidad = r.rows.map((f) => ({
    equipo_id: f.equipo_id,
    placa: placa.get(f.equipo_id) ?? "",
    ordenes: f.ordenes,
    total: redondear(f.repuestos + (manoDeObra(f.horas) ?? 0) + f.servicios),
  }));
  const suma = (campo: "repuestos" | "horas" | "servicios" | "ordenes" | "sin_precio") =>
    r.rows.reduce((s, f) => s + f[campo], 0);

  const repuestos = redondear(suma("repuestos"));
  const horas = redondear(suma("horas"));
  const servicios = redondear(suma("servicios"));
  const mano_de_obra = manoDeObra(horas);
  const total = redondear(repuestos + (mano_de_obra ?? 0) + servicios);
  const presupuesto = mensual === null ? null : redondear((mensual * dias) / DIAS_DEL_MES);

  return {
    ordenes: suma("ordenes"),
    total,
    repuestos,
    repuestos_sin_precio: suma("sin_precio"),
    horas,
    tarifa_hora: tarifa,
    mano_de_obra,
    servicios,
    /** El total no cuenta todo: hay repuestos sin precio u horas sin tarifa. */
    parcial: suma("sin_precio") > 0 || mano_de_obra === null,
    presupuesto,
    presupuesto_mensual: mensual,
    cumple: presupuesto === null ? null : total <= presupuesto,
    unidades_mas_caras: porUnidad
      .filter((u) => u.total > 0)
      .sort((a, b) => b.total - a.total || a.equipo_id - b.equipo_id)
      .slice(0, UNIDADES_MAS_CARAS),
  };
}
