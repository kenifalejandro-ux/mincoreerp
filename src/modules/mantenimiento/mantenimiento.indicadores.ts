/** src/modules/mantenimiento/mantenimiento.indicadores.ts
 *
 * «Indicadores» del ecosistema (M11): disponibilidad, MTTR, MTBF, cumplimiento del preventivo y los bloques de
 * apoyo. No guarda nada: se calcula al consultar con lo que ya existe (órdenes de trabajo, checklists,
 * servicios del preventivo).
 *
 * Definiciones (decididas D3 y propuestas del plan M11):
 *  - Falla = orden CORRECTIVA no cancelada creada en el periodo, con unidad del maestro.
 *  - Hora perdida = desde que se crea la orden correctiva hasta que la unidad queda libre (D3 y F5): su
 *    `fecha_cierre`, o el último paso que falte (conformidad del jefe, liberación del líder); una orden aún
 *    abierta, o con un paso pendiente, cuenta hasta ahora. Se recorta al periodo y, por unidad, nunca pasa de las horas del periodo.
 *  - Disponibilidad = 1 − horas perdidas / (unidades × horas del periodo). APROXIMADA: no hay historial diario
 *    (llega con M13) y dos órdenes de la misma unidad que se cruzan se suman (con el tope por unidad).
 *  - MTTR = promedio de (cierre − creación) de las correctivas cerradas dentro del periodo.
 *  - MTBF = horas de operación SUPUESTAS (10 h por unidad y día, como la maqueta) ÷ fallas.
 *  - Cumplimiento del preventivo = el mismo cálculo del Resumen del preventivo (valor de hoy, no del periodo).
 *
 * Autonomía: cada bloque se calcula solo si la persona tiene el módulo que lo alimenta (`Fuentes`); sin él va
 * en `null` (que no es cero). El preventivo es del propio módulo de mantenimiento y siempre se calcula.
 * Una división por cero da `null`, nunca NaN. */
import type { PoolClient } from "pg";

import { cumplimiento } from "./mantenimiento.calculo";
import { finDeParada } from "./mantenimiento.parada";
import { costosDelPeriodo } from "./mantenimiento.costos";
import { cumplimientoHistorico } from "./mantenimiento.cumplimientoHistorico";
import type { Fuentes } from "./mantenimiento.estado";
import { resumenPreventivo } from "./mantenimiento.preventivo";
import { MantenimientoService, type EquipoMantenimiento } from "./mantenimiento.service";

export const PERIODOS_DE_INDICADORES = [7, 30, 90] as const;
/** Horas de uso que se suponen por unidad y día para el MTBF (como la maqueta). */
export const HORAS_DE_USO_POR_DIA = 10;
export const SEMANAS_DE_BARRAS = 7;
export const CASOS_POR_BLOQUE = 5;

const service = new MantenimientoService();
const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

export interface FiltrosIndicadores {
  dias: (typeof PERIODOS_DE_INDICADORES)[number];
  tipo?: string;
  /** Id del área, o `sin_area`. */
  area?: string;
  propiedad?: "propia" | "alquilada";
}

interface Ventana {
  fallas: number;
  horas_perdidas: number;
  reparaciones: number;
  horas_de_reparacion: number;
}

const redondear = (n: number, decimales = 1) => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};

/** Cociente que da `null` en vez de NaN o Infinity. */
const dividir = (a: number, b: number): number | null => (b > 0 ? a / b : null);

/** Tarjeta con su meta: `mayor_es_mejor` decide si pasar la meta es llegar por arriba o quedar por debajo. */
function conMeta(valor: number | null, meta: number, mayorEsMejor: boolean) {
  return {
    valor,
    meta,
    cumple: valor === null ? null : mayorEsMejor ? valor >= meta : valor <= meta,
  };
}

/** Lo que pasó con las órdenes correctivas de estas unidades entre `desde` y `hasta`. */
export async function ventana(
  client: PoolClient,
  tenantId: string,
  ids: number[],
  desde: Date,
  hasta: Date
): Promise<{ resumen: Ventana; porUnidad: Map<number, { fallas: number; horas: number }> }> {
  const horasDelPeriodo = (hasta.getTime() - desde.getTime()) / HORA_MS;
  const r = await client.query<{ equipo_id: number; fallas: number; horas: number }>(
    `SELECT equipo_id::int AS equipo_id,
            count(*) FILTER (WHERE creado_en >= $3 AND creado_en < $4)::int AS fallas,
            LEAST(
              COALESCE(sum(GREATEST(0, extract(epoch FROM
                LEAST(${finDeParada("o", "$1")}, $4::timestamptz)
                - GREATEST(creado_en, $3::timestamptz)) / 3600.0)), 0),
              $5::float8) AS horas
       FROM ordenes_trabajo o
      WHERE tenant_id = $1 AND tipo = 'correctivo' AND estado <> 'cancelada'
        AND equipo_id = ANY($2::int[])
        AND creado_en < $4 AND ${finDeParada("o", "$1")} > $3
      GROUP BY equipo_id`,
    [tenantId, ids, desde, hasta, horasDelPeriodo]
  );
  const cierres = await client.query<{ n: number; horas: number | null }>(
    `SELECT count(*)::int AS n,
            sum(extract(epoch FROM fecha_cierre - creado_en) / 3600.0)::float8 AS horas
       FROM ordenes_trabajo
      WHERE tenant_id = $1 AND tipo = 'correctivo' AND estado = 'completada'
        AND equipo_id = ANY($2::int[])
        AND fecha_cierre >= $3 AND fecha_cierre < $4 AND fecha_cierre >= creado_en`,
    [tenantId, ids, desde, hasta]
  );
  const porUnidad = new Map(r.rows.map((f) => [f.equipo_id, { fallas: f.fallas, horas: f.horas }]));
  const filas = [...porUnidad.values()];
  return {
    porUnidad,
    resumen: {
      fallas: filas.reduce((s, f) => s + f.fallas, 0),
      horas_perdidas: filas.reduce((s, f) => s + f.horas, 0),
      reparaciones: cierres.rows[0].n,
      horas_de_reparacion: cierres.rows[0].horas ?? 0,
    },
  };
}

/** Disponibilidad, MTTR y MTBF de una ventana ya calculada. */
function cifras(v: Ventana, unidades: number, dias: number) {
  const disponibilidad = dividir(v.horas_perdidas, unidades * dias * 24);
  return {
    disponibilidad:
      disponibilidad === null ? null : redondear(Math.max(0, 1 - disponibilidad) * 100),
    mttr: v.reparaciones > 0 ? redondear(v.horas_de_reparacion / v.reparaciones) : null,
    mtbf: v.fallas > 0 ? redondear((unidades * dias * HORAS_DE_USO_POR_DIA) / v.fallas, 0) : null,
  };
}

function unidadesDe(equipos: EquipoMantenimiento[], filtros: FiltrosIndicadores) {
  return filtros.propiedad ? equipos.filter((e) => e.propiedad === filtros.propiedad) : equipos;
}

async function bloquesDeOrdenes(
  client: PoolClient,
  tenantId: string,
  ids: number[],
  desde: Date,
  porUnidad: Map<number, { fallas: number; horas: number }>,
  equipos: EquipoMantenimiento[]
) {
  const placa = new Map(equipos.map((e) => [e.id, e.placa_codigo]));
  const unidades_con_mas_fallas = [...porUnidad.entries()]
    .filter(([, v]) => v.fallas > 0)
    .sort((a, b) => b[1].fallas - a[1].fallas || b[1].horas - a[1].horas || a[0] - b[0])
    .slice(0, CASOS_POR_BLOQUE)
    .map(([id, v]) => ({
      equipo_id: id,
      placa: placa.get(id) ?? "",
      fallas: v.fallas,
      horas_perdidas: redondear(v.horas),
    }));

  const tipos = await client.query<{ tipo: string; n: number }>(
    `SELECT tipo, count(*)::int AS n FROM ordenes_trabajo
      WHERE tenant_id = $1 AND estado <> 'cancelada' AND equipo_id = ANY($2::int[])
        AND creado_en >= $3 AND tipo IN ('correctivo', 'preventivo')
      GROUP BY tipo`,
    [tenantId, ids, desde]
  );
  const cuantas = (tipo: string) => tipos.rows.find((f) => f.tipo === tipo)?.n ?? 0;

  // Las abiertas de hoy, no del periodo: la antigüedad es de ahora.
  const abiertas = await client.query<{
    id: number;
    titulo: string;
    placa: string | null;
    dias: number;
    asignado_a: string | null;
    mecanico: string | null;
  }>(
    `SELECT o.id::int AS id, o.titulo, e.placa_codigo AS placa,
            floor(extract(epoch FROM now() - o.creado_en) / 86400)::int AS dias,
            o.asignado_a AS asignado_a,
            COALESCE(m.nombre, 'Taller: ' || o.taller_externo) AS mecanico
       FROM ordenes_trabajo o
       JOIN equipos e ON e.tenant_id = o.tenant_id AND e.id = o.equipo_id
       LEFT JOIN usuarios m ON m.id = o.asignado_a
      WHERE o.tenant_id = $1 AND o.estado IN ('abierta', 'en_progreso')
        AND o.equipo_id = ANY($2::int[])
      ORDER BY o.creado_en, o.id`,
    [tenantId, ids]
  );
  const rango = (min: number, max: number) =>
    abiertas.rows.filter((o) => o.dias >= min && o.dias <= max).length;

  const mecanicos = new Map<
    string | null,
    { asignado_a: string | null; mecanico: string | null; ordenes: number }
  >();
  for (const o of abiertas.rows) {
    // Cada taller externo es su propia fila; sin mecánico ni taller, la clave es null («sin asignar»).
    const clave = o.asignado_a ?? o.mecanico;
    const m = mecanicos.get(clave) ?? {
      asignado_a: o.asignado_a,
      mecanico: o.mecanico,
      ordenes: 0,
    };
    m.ordenes += 1;
    mecanicos.set(clave, m);
  }

  return {
    unidades_con_mas_fallas,
    correctivo_vs_preventivo: {
      correctivo: cuantas("correctivo"),
      preventivo: cuantas("preventivo"),
    },
    antiguedad: {
      total: abiertas.rows.length,
      de_0_a_1_dias: rango(0, 1),
      de_2_a_3_dias: rango(2, 3),
      mas_de_3_dias: rango(4, Number.MAX_SAFE_INTEGER),
      mas_viejas: abiertas.rows
        .slice(0, CASOS_POR_BLOQUE)
        .map(({ id, titulo, placa, dias }) => ({ id, titulo, placa, dias })),
    },
    // Con más órdenes primero; «sin asignar» siempre al final.
    carga_por_mecanico: [...mecanicos.entries()]
      .sort(([ka, a], [kb, b]) =>
        ka === null
          ? 1
          : kb === null
            ? -1
            : b.ordenes - a.ordenes || (a.mecanico ?? "").localeCompare(b.mecanico ?? "")
      )
      .map(([, v]) => v),
  };
}

/** Las fallas que más se repiten en los checklists del periodo (por texto de la pregunta). */
async function fallasFrecuentes(client: PoolClient, tenantId: string, ids: number[], desde: Date) {
  const r = await client.query<{ descripcion: string; veces: number; criticas: number }>(
    `SELECT min(i.descripcion) AS descripcion, count(*)::int AS veces,
            count(*) FILTER (WHERE i.critica)::int AS criticas
       FROM checklist_items i
       JOIN checklists c ON c.tenant_id = i.tenant_id AND c.id = i.checklist_id
      WHERE i.tenant_id = $1 AND i.estado = 'malo' AND c.equipo_id = ANY($2::int[])
        AND c.creado_en >= $3
      GROUP BY lower(trim(i.descripcion))
      ORDER BY veces DESC, lower(trim(i.descripcion))
      LIMIT ${CASOS_POR_BLOQUE}`,
    [tenantId, ids, desde]
  );
  return r.rows;
}

function disponibilidadPorArea(
  equipos: EquipoMantenimiento[],
  porUnidad: Map<number, { fallas: number; horas: number }>,
  dias: number
) {
  const areas = new Map<number | null, { area: string | null; ids: number[] }>();
  for (const e of equipos) {
    const a = areas.get(e.area_id) ?? { area: e.area, ids: [] };
    a.ids.push(e.id);
    areas.set(e.area_id, a);
  }
  return [...areas.entries()]
    .map(([area_id, a]) => {
      const perdidas = a.ids.reduce((s, id) => s + (porUnidad.get(id)?.horas ?? 0), 0);
      const d = dividir(perdidas, a.ids.length * dias * 24);
      return {
        area_id,
        area: a.area,
        unidades: a.ids.length,
        disponibilidad: d === null ? null : redondear(Math.max(0, 1 - d) * 100),
      };
    })
    .sort((a, b) =>
      a.area_id === null ? 1 : b.area_id === null ? -1 : (a.area ?? "").localeCompare(b.area ?? "")
    );
}

export async function indicadoresDeMantenimiento(
  client: PoolClient,
  tenantId: string,
  filtros: FiltrosIndicadores,
  fuentes: Fuentes,
  equipoIdsDeAlcance?: number[]
) {
  const { dias } = filtros;
  const ahora = new Date();
  const desde = new Date(ahora.getTime() - dias * DIA_MS);
  const antes = new Date(desde.getTime() - dias * DIA_MS);

  const todos = await service.listarEquipos(client, tenantId, {
    tipo: filtros.tipo,
    area: filtros.area,
  });
  const equipoPermitidos = equipoIdsDeAlcance ? new Set(equipoIdsDeAlcance) : null;
  const equipos = unidadesDe(todos.equipos, filtros).filter(
    (e) => !equipoPermitidos || equipoPermitidos.has(e.id)
  );
  const ids = equipos.map((e) => e.id);
  const config = await service.obtenerConfig(client, tenantId);

  const metas = {
    disponibilidad: config.meta_disponibilidad,
    preventivo: config.meta_preventivo,
    mttr_horas: config.meta_mttr_horas,
    mtbf_horas: config.meta_mtbf_horas,
  };

  const resumenPm = await resumenPreventivo(client, tenantId);
  const delFiltro = new Set(ids);
  const cumplimientoPm = cumplimiento(
    resumenPm.equipos.filter((f) => delFiltro.has(f.equipo_id)).map((f) => f.estado)
  );

  const base = {
    periodo: { dias, desde, hasta: ahora },
    filtros: {
      tipo: filtros.tipo ?? null,
      area: filtros.area ?? null,
      propiedad: filtros.propiedad ?? null,
    },
    unidades: equipos.length,
    metas,
    /** Para que la pantalla rotule lo que es supuesto o aproximado. */
    supuestos: { horas_de_uso_por_dia: HORAS_DE_USO_POR_DIA, disponibilidad_aproximada: true },
    cumplimiento_preventivo: conMeta(cumplimientoPm, metas.preventivo, true),
    /** Barras y variación del cumplimiento, de las fotos diarias (M13). El valor de la tarjeta sigue siendo el de hoy. */
    cumplimiento_historial: await cumplimientoHistorico(
      client,
      tenantId,
      filtros,
      equipoIdsDeAlcance
    ),
  };

  if (!fuentes.conOrdenes) {
    return {
      ...base,
      ordenes: null,
      costos: null,
      tarjetas: null,
      barras: null,
      disponibilidad_por_area: null,
      checklists: fuentes.conChecklists
        ? {
            fallas_frecuentes: ids.length
              ? await fallasFrecuentes(client, tenantId, ids, desde)
              : [],
          }
        : null,
    };
  }

  const actual = await ventana(client, tenantId, ids, desde, ahora);
  const previo = await ventana(client, tenantId, ids, antes, desde);
  const hoy = cifras(actual.resumen, equipos.length, dias);
  const ayer = cifras(previo.resumen, equipos.length, dias);

  // Siete semanas hacia atrás, la más vieja primero.
  const barras: {
    desde: Date;
    disponibilidad: number | null;
    mttr: number | null;
    mtbf: number | null;
    fallas: number;
  }[] = [];
  for (let i = SEMANAS_DE_BARRAS - 1; i >= 0; i--) {
    const fin = new Date(ahora.getTime() - i * 7 * DIA_MS);
    const ini = new Date(fin.getTime() - 7 * DIA_MS);
    const w = await ventana(client, tenantId, ids, ini, fin);
    barras.push({ desde: ini, fallas: w.resumen.fallas, ...cifras(w.resumen, equipos.length, 7) });
  }

  return {
    ...base,
    tarjetas: {
      disponibilidad: {
        ...conMeta(hoy.disponibilidad, metas.disponibilidad, true),
        anterior: ayer.disponibilidad,
      },
      mttr: {
        ...conMeta(hoy.mttr, metas.mttr_horas, false),
        anterior: ayer.mttr,
        reparaciones: actual.resumen.reparaciones,
      },
      mtbf: {
        ...conMeta(hoy.mtbf, metas.mtbf_horas, true),
        anterior: ayer.mtbf,
        fallas: actual.resumen.fallas,
      },
    },
    horas_perdidas: redondear(actual.resumen.horas_perdidas),
    costos: equipoIdsDeAlcance
      ? null
      : await costosDelPeriodo(client, tenantId, equipos, desde, ahora, dias, config),
    barras,
    disponibilidad_por_area: disponibilidadPorArea(equipos, actual.porUnidad, dias),
    ordenes: ids.length
      ? await bloquesDeOrdenes(client, tenantId, ids, desde, actual.porUnidad, equipos)
      : {
          unidades_con_mas_fallas: [],
          correctivo_vs_preventivo: { correctivo: 0, preventivo: 0 },
          antiguedad: {
            total: 0,
            de_0_a_1_dias: 0,
            de_2_a_3_dias: 0,
            mas_de_3_dias: 0,
            mas_viejas: [],
          },
          carga_por_mecanico: [],
        },
    checklists: fuentes.conChecklists
      ? {
          fallas_frecuentes: ids.length ? await fallasFrecuentes(client, tenantId, ids, desde) : [],
        }
      : null,
  };
}
