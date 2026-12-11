/** src/modules/mantenimiento/mantenimiento.cumplimientoHistorico.ts
 *
 * El cumplimiento del preventivo contado desde el historial diario (M13): las siete semanas de las barras y el
 * valor de hace N días para la variación. La tarjeta sigue mostrando el valor de HOY (el de siempre); esto solo
 * le pone una serie real. Mismo cálculo de `cumplimiento` (unidades no vencidas entre las que tienen plan y
 * datos), contado en SQL sobre las fotos.
 *
 * Los filtros se aplican a lo que dice CADA foto (tipo, área y propiedad de la unidad ese día), no a lo de hoy.
 * Una semana sin fotos, o sin unidades con datos, da `null` (no hay con qué calcular; no es cero).
 *
 * Autonomía: la tabla es de este mismo módulo, así que no depende de Órdenes ni de Checklists. Corre dentro de
 * `withTenant`. */
import type { PoolClient } from "pg";

import { porcentajeAlDia } from "./mantenimiento.calculo";
import type { FiltrosIndicadores } from "./mantenimiento.indicadores";

export const SEMANAS_DEL_HISTORIAL = 7;

export interface CumplimientoHistorico {
  /** La semana más vieja primero; `desde` es la medianoche de Lima del primer día de la semana. */
  semanas: { desde: Date; valor: number | null }[];
  /** El valor del día de hace `dias` días; null si ese día no tiene fotos. */
  anterior: number | null;
  /** Cuántos días distintos tienen foto dentro del alcance consultado. */
  dias_de_historial: number;
}

interface Conteo {
  con_datos: number;
  a_tiempo: number;
}

/** Condición común de los filtros sobre la tabla `d`; sus 4 parámetros empiezan en `$primero`. */
function condicionDeFiltros(filtros: FiltrosIndicadores, primero: number) {
  const numerica = filtros.area && filtros.area !== "sin_area" ? Number(filtros.area) : null;
  const [tipo, sinArea, area, propiedad] = [0, 1, 2, 3].map((i) => `$${primero + i}`);
  return {
    sql: `(${tipo}::text IS NULL OR lower(d.tipo) = lower(${tipo}))
          AND (${sinArea}::boolean IS NOT TRUE OR d.area_id IS NULL)
          AND (${area}::int IS NULL OR d.area_id = ${area})
          AND (${propiedad}::text IS NULL OR d.propiedad = ${propiedad})`,
    params: [
      filtros.tipo ?? null,
      filtros.area === "sin_area",
      Number.isInteger(numerica) ? numerica : null,
      filtros.propiedad ?? null,
    ],
  };
}

const CONTEOS = `count(*) FILTER (WHERE d.estado_preventivo IS NOT NULL AND d.estado_preventivo <> 'sin_datos')::int AS con_datos,
                 count(*) FILTER (WHERE d.estado_preventivo IN ('proximo', 'al_dia'))::int AS a_tiempo`;

export async function cumplimientoHistorico(
  client: PoolClient,
  tenantId: string,
  filtros: FiltrosIndicadores,
  equipoIds?: number[]
): Promise<CumplimientoHistorico> {
  const semanal = condicionDeFiltros(filtros, 2);
  const filtroDeEquipos = equipoIds ? "AND d.equipo_id = ANY($6::int[])" : "";
  // La semana 0 es la más reciente: los 7 días que acaban ayer (la foto de hoy se saca esta noche).
  const semanas = await client.query<{ desde: Date } & Conteo>(
    `WITH hoy AS (SELECT (now() AT TIME ZONE 'America/Lima')::date AS d),
          semanas AS (SELECT s, hoy.d - 7 * (s + 1) AS desde FROM hoy, generate_series(0, ${SEMANAS_DEL_HISTORIAL - 1}) AS s)
     SELECT (semanas.desde::timestamp AT TIME ZONE 'America/Lima') AS desde, ${CONTEOS}
       FROM semanas
       LEFT JOIN mantenimiento_historial_diario d
         ON d.tenant_id = $1 AND d.fecha >= semanas.desde AND d.fecha < semanas.desde + 7
        AND ${semanal.sql} ${filtroDeEquipos}
      GROUP BY semanas.s, semanas.desde
      ORDER BY semanas.s DESC`,
    equipoIds ? [tenantId, ...semanal.params, equipoIds] : [tenantId, ...semanal.params]
  );

  const puntual = condicionDeFiltros(filtros, 3);
  const filtroDeEquiposPuntual = equipoIds ? "AND d.equipo_id = ANY($7::int[])" : "";
  const previo = await client.query<Conteo>(
    `SELECT ${CONTEOS}
       FROM mantenimiento_historial_diario d
      WHERE d.tenant_id = $1 AND d.fecha = (now() AT TIME ZONE 'America/Lima')::date - $2::int
        AND ${puntual.sql} ${filtroDeEquiposPuntual}`,
    equipoIds
      ? [tenantId, filtros.dias, ...puntual.params, equipoIds]
      : [tenantId, filtros.dias, ...puntual.params]
  );

  const total = await client.query<{ dias: number }>(
    `SELECT count(DISTINCT fecha)::int AS dias FROM mantenimiento_historial_diario
      WHERE tenant_id = $1 ${equipoIds ? "AND equipo_id = ANY($2::int[])" : ""}`,
    equipoIds ? [tenantId, equipoIds] : [tenantId]
  );

  return {
    semanas: semanas.rows.map((f) => ({
      desde: f.desde,
      valor: porcentajeAlDia(f.a_tiempo, f.con_datos),
    })),
    anterior: porcentajeAlDia(previo.rows[0].a_tiempo, previo.rows[0].con_datos),
    dias_de_historial: total.rows[0].dias,
  };
}
