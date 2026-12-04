/** src/modules/mantenimiento/mantenimiento.recursos.ts
 *
 * «Recursos conectados» del ecosistema (M12): lo que le importa a Mantenimiento de Almacén y de IPERC, solo lectura.
 * No guarda nada: se calcula al consultar con lo que ya existe (repuestos de las órdenes E5-11, el kit del plan
 * M10, el IPERC de cada orden).
 *
 * Autonomía: las dos vistas son enriquecimiento. La ruta solo las abre a quien tiene ESE módulo (sin él no hay
 * pantalla ni lectura de su tabla) y cada bloque se calcula solo si la persona tiene el módulo que lo alimenta
 * (`Fuentes`); sin él va en `null`, que no es cero. Todo corre dentro de `withTenant`.
 *
 * Almacén:
 *  - Líneas de repuestos de las órdenes no canceladas (las anuladas no cuentan) y cuántas se usaron sin stock.
 *  - Kit de cada servicio próximo o vencido contra el stock de hoy (el MP2 incluye lo del MP1). Se ve aunque la
 *    regla «alerta_repuestos» esté apagada: es una vista pedida, no una alarma; `alerta_activa` lo dice.
 * IPERC (por orden, ventana de órdenes abiertas + completadas en los últimos 30 días):
 *  - autorizado: la orden tiene un IPERC aprobado.
 *  - sin_autorizacion: la orden se inició o terminó sin IPERC aprobado.
 *  - pendiente: aún no se inicia y no tiene IPERC aprobado. */
import type { PoolClient } from "pg";

import { repuestosPorCodigo } from "../repuestos/repuestos.catalogo";
import { faltantesDelKit, kitDelServicio } from "./mantenimiento.kit";
import { listarPlanes } from "./mantenimiento.planes";
import { resumenPreventivo } from "./mantenimiento.preventivo";
import { MantenimientoService } from "./mantenimiento.service";

const service = new MantenimientoService();

/** Tope de filas de cada lista; el total real viene aparte para que la pantalla diga «mostrando N de M». */
export const MAX_FILAS_DE_RECURSOS = 200;
/** Las órdenes ya terminadas que todavía cuentan para el IPERC. */
export const DIAS_DE_ORDENES_COMPLETADAS = 30;

export interface FuentesDeRecursos {
  conOrdenes: boolean;
}

// ── Almacén ────────────────────────────────────────────────────────────────

const LINEA_VIGENTE = `l.tenant_id = $1 AND l.estado <> 'anulado' AND o.estado <> 'cancelada'`;
const DESDE_LINEAS = `FROM orden_trabajo_repuestos l
       JOIN ordenes_trabajo o ON o.tenant_id = l.tenant_id AND o.id = l.orden_trabajo_id`;

async function lineasDeOrdenes(client: PoolClient, tenantId: string) {
  const cifras = await client.query<{ abiertas: number; sin_stock: number; total: number }>(
    `SELECT count(*) FILTER (WHERE o.estado IN ('abierta', 'en_progreso'))::int AS abiertas,
            count(*) FILTER (WHERE l.estado = 'sin_stock')::int AS sin_stock,
            count(*)::int AS total
       ${DESDE_LINEAS}
      WHERE ${LINEA_VIGENTE}`,
    [tenantId]
  );
  const lista = await client.query(
    `SELECT l.id::int AS id, o.id AS orden_id, o.titulo, o.estado AS orden_estado, o.equipo_id,
            e.placa_codigo, o.activo_texto, l.descripcion, l.cantidad, l.estado
       ${DESDE_LINEAS}
       LEFT JOIN equipos e ON e.tenant_id = o.tenant_id AND e.id = o.equipo_id
      WHERE ${LINEA_VIGENTE}
      ORDER BY o.creado_en DESC, o.id DESC, l.id
      LIMIT ${MAX_FILAS_DE_RECURSOS}`,
    [tenantId]
  );
  const c = cifras.rows[0];
  return {
    abiertas: c.abiertas,
    sin_stock: c.sin_stock,
    total: c.total,
    lista: lista.rows,
  };
}

/** Cada servicio próximo o vencido de un equipo propio, con su kit contra el stock de hoy. Las unidades alquiladas
 *  las mantiene su propietario: no entran. */
async function kitsDeLosServicios(client: PoolClient, tenantId: string) {
  const resumen = await resumenPreventivo(client, tenantId);
  const candidatos = resumen.equipos.filter(
    (f) =>
      f.propiedad === "propia" && f.proximo && (f.estado === "vencido" || f.estado === "proximo")
  );
  if (candidatos.length === 0) return { servicios: [], total: 0, sin_kit_completo: 0 };

  const planes = new Map((await listarPlanes(client, tenantId)).planes.map((p) => [p.id, p]));
  const kits = candidatos.map((f) => ({
    f,
    kit: kitDelServicio(planes.get(f.plan_id)?.niveles ?? {}, f.proximo!.nivel),
  }));
  const catalogo = await repuestosPorCodigo(
    client,
    tenantId,
    kits.flatMap((k) => [...k.kit.keys()])
  );

  const todos = kits.map(({ f, kit }) => {
    const faltan = faltantesDelKit(kit, catalogo);
    const faltanPorCodigo = new Set(faltan.map((x) => x.codigo));
    return {
      equipo_id: f.equipo_id,
      placa_codigo: f.placa_codigo,
      tipo: f.tipo,
      area: f.area,
      estado: f.estado,
      nivel: f.proximo!.nivel,
      kit: [...kit].map(([codigo, necesita]) => {
        const r = catalogo.get(codigo);
        return {
          codigo,
          nombre: r?.nombre ?? null,
          necesita,
          hay: r ? r.stock : null,
          falta: faltanPorCodigo.has(codigo),
        };
      }),
      faltan: faltan.length,
    };
  });
  // Lo vencido primero y, dentro de cada grupo, lo que más le falta.
  todos.sort(
    (a, b) =>
      Number(b.estado === "vencido") - Number(a.estado === "vencido") ||
      b.faltan - a.faltan ||
      a.placa_codigo.localeCompare(b.placa_codigo)
  );
  return {
    servicios: todos.slice(0, MAX_FILAS_DE_RECURSOS),
    total: todos.length,
    sin_kit_completo: todos.filter((s) => s.faltan > 0).length,
  };
}

export async function recursosDeAlmacen(
  client: PoolClient,
  tenantId: string,
  fuentes: FuentesDeRecursos
) {
  const config = await service.obtenerConfig(client, tenantId);
  const lineas = fuentes.conOrdenes ? await lineasDeOrdenes(client, tenantId) : null;
  const kits = await kitsDeLosServicios(client, tenantId);
  return {
    con_ordenes: fuentes.conOrdenes,
    alerta_activa: config.alerta_repuestos,
    cifras: {
      en_ordenes_abiertas: lineas?.abiertas ?? null,
      usados_sin_stock: lineas?.sin_stock ?? null,
      servicios_sin_kit_completo: kits.sin_kit_completo,
    },
    lineas: lineas?.lista ?? [],
    total_lineas: lineas?.total ?? 0,
    servicios: kits.servicios,
    total_servicios: kits.total,
  };
}

// ── IPERC ──────────────────────────────────────────────────────────────────

const VENTANA = `(o.estado IN ('abierta', 'en_progreso')
   OR (o.estado = 'completada' AND o.fecha_cierre >= now() - interval '${DIAS_DE_ORDENES_COMPLETADAS} days'))`;
const ESTADO_DEL_IPERC = `CASE WHEN ip.estado = 'aprobado' THEN 'autorizado'
       WHEN o.estado IN ('en_progreso', 'completada') THEN 'sin_autorizacion'
       ELSE 'pendiente' END`;
const DESDE_ORDENES = `FROM ordenes_trabajo o
       LEFT JOIN ipercs ip ON ip.tenant_id = o.tenant_id AND ip.id = o.iperc_id`;

export type EstadoDelIperc = "autorizado" | "pendiente" | "sin_autorizacion";

/** Cuántas órdenes de la ventana hay en cada estado del IPERC. Lo comparten la vista y el resumen del menú. */
async function conteoDeIperc(client: PoolClient, tenantId: string) {
  const conteo = await client.query<{ estado: EstadoDelIperc; n: number }>(
    `SELECT ${ESTADO_DEL_IPERC} AS estado, count(*)::int AS n
       ${DESDE_ORDENES}
      WHERE o.tenant_id = $1 AND ${VENTANA}
      GROUP BY 1`,
    [tenantId]
  );
  const n = (e: EstadoDelIperc) => conteo.rows.find((x) => x.estado === e)?.n ?? 0;
  return {
    autorizados: n("autorizado"),
    pendientes: n("pendiente"),
    sin_autorizacion: n("sin_autorizacion"),
  };
}

/** Solo las cifras, sin la lista: es lo que lleva la insignia del menú. Sin Órdenes de trabajo van en `null`. */
export async function resumenDeIperc(
  client: PoolClient,
  tenantId: string,
  fuentes: FuentesDeRecursos
) {
  return {
    con_ordenes: fuentes.conOrdenes,
    cifras: fuentes.conOrdenes
      ? await conteoDeIperc(client, tenantId)
      : { autorizados: null, pendientes: null, sin_autorizacion: null },
  };
}

export async function recursosDeIperc(
  client: PoolClient,
  tenantId: string,
  fuentes: FuentesDeRecursos
) {
  const config = await service.obtenerConfig(client, tenantId);
  const base = {
    con_ordenes: fuentes.conOrdenes,
    regla_bloquea: config.bloquea_sin_iperc,
    ventana_dias: DIAS_DE_ORDENES_COMPLETADAS,
  };
  if (!fuentes.conOrdenes) {
    return {
      ...base,
      cifras: { autorizados: null, pendientes: null, sin_autorizacion: null },
      ordenes: [],
      total_ordenes: 0,
    };
  }
  const cifras = await conteoDeIperc(client, tenantId);
  const lista = await client.query(
    `SELECT o.id, o.titulo, o.estado AS orden_estado, o.equipo_id, e.placa_codigo, o.activo_texto,
            u.nombre AS mecanico, o.iperc_id, ip.estado AS iperc_estado,
            ${ESTADO_DEL_IPERC} AS estado
       ${DESDE_ORDENES}
       LEFT JOIN equipos e ON e.tenant_id = o.tenant_id AND e.id = o.equipo_id
       LEFT JOIN usuarios u ON u.tenant_id = o.tenant_id AND u.id = o.asignado_a
      WHERE o.tenant_id = $1 AND ${VENTANA}
      ORDER BY CASE ${ESTADO_DEL_IPERC}
                 WHEN 'sin_autorizacion' THEN 0 WHEN 'pendiente' THEN 1 ELSE 2 END,
               o.creado_en DESC, o.id DESC
      LIMIT ${MAX_FILAS_DE_RECURSOS}`,
    [tenantId]
  );
  return {
    ...base,
    cifras,
    ordenes: lista.rows,
    total_ordenes: cifras.autorizados + cifras.pendientes + cifras.sin_autorizacion,
  };
}
