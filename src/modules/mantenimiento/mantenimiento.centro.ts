/** src/modules/mantenimiento/mantenimiento.centro.ts
 *
 * Lo que el Centro de control (M6) calcula al abrirse: el estado de las unidades (en total y por área), las
 * órdenes de trabajo y los checklists. No guarda nada.
 *
 * Cada bloque de otro módulo se lee solo si la persona lo tiene (`Fuentes`); sin él la consulta no se ejecuta
 * y el bloque va en `null`, que no es lo mismo que cero.
 *
 * «Hoy» y «este mes» son los de Perú, y cuentan desde que el registro llegó al servidor: un checklist llenado
 * sin señal cuenta el día en que se envió. Con un turno noche abierto, lo «de hoy» empieza en la tarde de
 * ayer (#813, jornadaTurnos.ts). */
import type { PoolClient } from "pg";
import { leerTurnos } from "../../server/services/jornadaTurnos.service";
import { condicionSinRevision } from "../../server/services/revisionFatiga.service";
import { condicionSinVistoBueno } from "../../server/services/vistoBuenoSsoma.service";
import { vigenteDesde } from "../../server/shared/utils/jornadaTurnos";

import { estadosDeUnidades, type EstadoDeUnidad, type Fuentes } from "./mantenimiento.estado";

/** Cuántos casos se nombran en cada aviso; el total va aparte y cuenta todos. */
export const CASOS_POR_AVISO = 5;

const MES_DESDE = `date_trunc('month', now(), 'America/Lima')`;
const ORDEN_ABIERTA = `estado IN ('abierta', 'en_progreso')`;

export interface UnidadDelCentro {
  id: number;
  placa: string;
  estado: EstadoDeUnidad;
  alquilada: boolean;
}

export interface AreaDelCentro {
  /** null junta a las unidades sin área. */
  area_id: number | null;
  nombre: string | null;
  unidades: UnidadDelCentro[];
}

export interface Aviso<T> {
  total: number;
  casos: T[];
}

export interface OrdenSinMecanico {
  id: number;
  unidad: string | null;
  titulo: string;
  urgente: boolean;
}

export interface OrdenPorConformar {
  id: number;
  unidad: string | null;
  titulo: string;
}

export interface OrdenesDelCentro {
  abiertas: number;
  urgentes: number;
  sin_mecanico: Aviso<OrdenSinMecanico> & { urgentes: number };
  ordenes_de_checklist: number;
  /** Completadas que esperan conformidad. Solo con la regla encendida. */
  por_conformar?: Aviso<OrdenPorConformar>;
  /** Creadas este mes, sin contar las canceladas. */
  del_mes: { correctivo: number; preventivo: number };
}

export interface ChecklistDelCentro {
  id: number;
  unidad: string | null;
  fallas: string | null;
}

export interface ChecklistsDelCentro {
  /** Equipos con al menos un checklist hoy. */
  hechos_hoy: number;
  /** Equipos con un formato activo que les aplica (general o de su tipo) y sin checklist hoy. */
  sin_checklist_hoy: Aviso<string>;
  no_aptos_hoy: Aviso<ChecklistDelCentro>;
  /** Esperan que alguien decida la salida, sean de hoy o de antes. */
  por_autorizar: Aviso<ChecklistDelCentro>;
  /** Checklists de líderes de la última semana que esperan el visto bueno de SSOMA (#739). */
  sin_visto_bueno: Aviso<ChecklistDelCentro>;
}

export interface CasoDeFatiga {
  id: number;
  persona: string;
  resultado: "apto" | "no_conduce" | "evaluacion_medica";
}

export interface FatigaDelCentro {
  /** Quien, según su última fatiga de hoy, no conduce o necesita evaluación médica. */
  no_conducen_hoy: Aviso<CasoDeFatiga>;
  /** Fatigas de la última semana que todavía no tienen la firma de revisión de arriba. */
  sin_revision: Aviso<CasoDeFatiga>;
}

export interface AlcanceDelCentro {
  /** Con estas dos se cuentan órdenes y checklists: la misma regla de sus listas, para que el número coincida. */
  usuarioIds: string[];
  equipoIds: number[];
  /** Las unidades que se cuentan: las de su alcance y las asignadas a su gente. */
  unidadIds: number[];
}

/** Las unidades activas con su estado, repartidas por área: las áreas por nombre y «sin área» al final. */
async function unidadesPorArea(
  client: PoolClient,
  tenantId: string,
  fuentes: Fuentes,
  alcance: AlcanceDelCentro | null
): Promise<AreaDelCentro[]> {
  const filtroAlcance = alcance ? "AND e.id = ANY($2::int[])" : "";
  const r = await client.query<{
    id: number;
    placa: string;
    alquilada: boolean;
    area_id: number | null;
    nombre: string | null;
  }>(
    `SELECT e.id::int AS id, e.placa_codigo AS placa,
            COALESCE(d.propiedad = 'alquilada', false) AS alquilada,
            a.id::int AS area_id, a.nombre
       FROM equipos e
       LEFT JOIN mantenimiento_equipo_datos d ON d.tenant_id = e.tenant_id AND d.equipo_id = e.id
       LEFT JOIN mantenimiento_areas a ON a.tenant_id = d.tenant_id AND a.id = d.area_id
      WHERE e.tenant_id = $1 AND e.activo ${filtroAlcance}
      ORDER BY lower(a.nombre) NULLS LAST, a.id, lower(e.placa_codigo), e.id`,
    alcance ? [tenantId, alcance.unidadIds] : [tenantId]
  );
  const estadoDe = await estadosDeUnidades(client, tenantId, fuentes);
  const areas = new Map<number | null, AreaDelCentro>();
  for (const { id, placa, alquilada, area_id, nombre } of r.rows) {
    let area = areas.get(area_id);
    if (!area) areas.set(area_id, (area = { area_id, nombre, unidades: [] }));
    area.unidades.push({ id, placa, alquilada, estado: estadoDe(id).estado });
  }
  return [...areas.values()];
}

/** Las completadas sin conformidad, la más antigua primero; null con la regla apagada. */
async function ordenesPorConformar(
  client: PoolClient,
  tenantId: string,
  alcance: AlcanceDelCentro | null
): Promise<Aviso<OrdenPorConformar> | null> {
  const regla = await client.query(
    `SELECT 1 FROM mantenimiento_config WHERE tenant_id = $1 AND exige_conformidad`,
    [tenantId]
  );
  if (regla.rows.length === 0) return null;
  const params: unknown[] = [tenantId];
  const filtroAlcance = alcance
    ? (() => {
        params.push(alcance.usuarioIds, alcance.equipoIds);
        return `AND (o.creado_por = ANY($2::uuid[]) OR o.asignado_a = ANY($2::uuid[])
                     OR o.equipo_id = ANY($3::int[]))`;
      })()
    : "";
  const r = await client.query<OrdenPorConformar & { total: number }>(
    `SELECT o.id::int AS id, COALESCE(e.placa_codigo, o.activo_texto) AS unidad, o.titulo,
            count(*) OVER ()::int AS total
       FROM ordenes_trabajo o
       LEFT JOIN equipos e ON e.tenant_id = o.tenant_id AND e.id = o.equipo_id
      WHERE o.tenant_id = $1 AND o.requiere_conformidad AND o.conformidad_en IS NULL
        AND o.estado = 'completada' ${filtroAlcance}
      ORDER BY o.fecha_cierre, o.id
      LIMIT ${CASOS_POR_AVISO}`,
    params
  );
  return {
    total: r.rows[0]?.total ?? 0,
    casos: r.rows.map(({ id, unidad, titulo }) => ({ id, unidad, titulo })),
  };
}

/** Cuenta todas las órdenes de la empresa, también las de un activo escrito a mano (sin equipo). */
async function ordenesDelCentro(
  client: PoolClient,
  tenantId: string,
  alcance: AlcanceDelCentro | null
): Promise<OrdenesDelCentro> {
  const params: unknown[] = [tenantId];
  const filtroAlcance = alcance
    ? (() => {
        params.push(alcance.usuarioIds, alcance.equipoIds);
        return `AND (o.creado_por = ANY($2::uuid[]) OR o.asignado_a = ANY($2::uuid[])
                     OR o.equipo_id = ANY($3::int[]))`;
      })()
    : "";
  const cifras = await client.query<{
    abiertas: number;
    urgentes: number;
    sin_mecanico: number;
    sin_mecanico_urgentes: number;
    correctivo: number;
    preventivo: number;
    checklist: number;
  }>(
    `SELECT count(*) FILTER (WHERE ${ORDEN_ABIERTA.replaceAll("estado", "o.estado")})::int AS abiertas,
            count(*) FILTER (WHERE ${ORDEN_ABIERTA.replaceAll("estado", "o.estado")} AND o.prioridad = 'urgente')::int AS urgentes,
            count(*) FILTER (WHERE ${ORDEN_ABIERTA.replaceAll("estado", "o.estado")} AND o.asignado_a IS NULL AND o.taller_externo IS NULL)::int AS sin_mecanico,
            count(*) FILTER (WHERE ${ORDEN_ABIERTA.replaceAll("estado", "o.estado")} AND o.asignado_a IS NULL AND o.taller_externo IS NULL
                               AND o.prioridad = 'urgente')::int AS sin_mecanico_urgentes,
            count(*) FILTER (WHERE o.tipo = 'correctivo' AND o.estado <> 'cancelada'
                               AND o.creado_en >= ${MES_DESDE})::int AS correctivo,
            count(*) FILTER (WHERE o.tipo = 'preventivo' AND o.estado <> 'cancelada'
                               AND o.creado_en >= ${MES_DESDE})::int AS preventivo,
            count(*) FILTER (WHERE o.origen = 'checklist' AND o.estado <> 'cancelada')::int AS checklist
       FROM ordenes_trabajo o
      WHERE o.tenant_id = $1 ${filtroAlcance}`,
    params
  );
  const casos = await client.query<OrdenSinMecanico>(
    `SELECT o.id::int AS id, COALESCE(e.placa_codigo, o.activo_texto) AS unidad, o.titulo,
            (o.prioridad = 'urgente') AS urgente
       FROM ordenes_trabajo o
       LEFT JOIN equipos e ON e.tenant_id = o.tenant_id AND e.id = o.equipo_id
      WHERE o.tenant_id = $1 AND o.${ORDEN_ABIERTA} AND o.asignado_a IS NULL AND o.taller_externo IS NULL
        ${filtroAlcance}
      ORDER BY urgente DESC, o.id DESC
      LIMIT ${CASOS_POR_AVISO}`,
    params
  );
  const c = cifras.rows[0];
  const por_conformar = await ordenesPorConformar(client, tenantId, alcance);
  return {
    ...(por_conformar ? { por_conformar } : {}),
    abiertas: c.abiertas,
    urgentes: c.urgentes,
    sin_mecanico: { total: c.sin_mecanico, urgentes: c.sin_mecanico_urgentes, casos: casos.rows },
    ordenes_de_checklist: c.checklist,
    del_mes: { correctivo: c.correctivo, preventivo: c.preventivo },
  };
}

/** Los checklists que cumplen `condicion` (texto fijo de este archivo, nunca de fuera), los últimos primero.
 *  `soloCriticas` nombra solo las fallas críticas. */
async function checklistsQue(
  client: PoolClient,
  tenantId: string,
  condicion: string,
  soloCriticas: boolean,
  alcance: AlcanceDelCentro | null,
  /** Si la condición usa `$2` como «desde cuándo». */
  desde?: Date
): Promise<Aviso<ChecklistDelCentro>> {
  const params: unknown[] = desde ? [tenantId, desde] : [tenantId];
  const filtroAlcance = alcance
    ? (() => {
        const n = params.push(alcance.usuarioIds, alcance.equipoIds);
        return `AND (usuario_id = ANY($${n - 1}::uuid[]) OR equipo_id = ANY($${n}::int[]))`;
      })()
    : "";
  const r = await client.query<ChecklistDelCentro & { total: number }>(
    `SELECT c.id::int AS id, COALESCE(e.placa_codigo, c.activo_texto) AS unidad, c.total,
            (SELECT string_agg(i.descripcion, ', ' ORDER BY i.id) FROM checklist_items i
              WHERE i.tenant_id = c.tenant_id AND i.checklist_id = c.id AND i.estado = 'malo'
                ${soloCriticas ? "AND i.critica" : ""}) AS fallas
       FROM (SELECT tenant_id, id, equipo_id, activo_texto, count(*) OVER ()::int AS total
               FROM checklists
              WHERE tenant_id = $1 AND ${condicion}
                ${filtroAlcance}
              ORDER BY id DESC
              LIMIT ${CASOS_POR_AVISO}) c
       LEFT JOIN equipos e ON e.tenant_id = c.tenant_id AND e.id = c.equipo_id
      ORDER BY c.id DESC`,
    params
  );
  return {
    total: r.rows[0]?.total ?? 0,
    casos: r.rows.map(({ id, unidad, fallas }) => ({ id, unidad, fallas })),
  };
}

async function checklistsDelCentro(
  client: PoolClient,
  tenantId: string,
  alcance: AlcanceDelCentro | null,
  /** Desde cuándo cuenta lo «de hoy»: las 00:00, o antes si hay una jornada de noche abierta (#813). */
  desde: Date
): Promise<ChecklistsDelCentro> {
  const filtroAlcance = alcance ? "AND e.id = ANY($3::int[])" : "";
  const equipos = await client.query<{ placa: string; hecho: boolean; le_toca: boolean }>(
    `WITH hoy AS (
       SELECT DISTINCT equipo_id FROM checklists
        WHERE tenant_id = $1 AND equipo_id IS NOT NULL AND creado_en >= $2)
     SELECT e.placa_codigo AS placa, (h.equipo_id IS NOT NULL) AS hecho,
            EXISTS (SELECT 1 FROM checklist_plantillas p
                     WHERE p.tenant_id = e.tenant_id AND p.activa
                       AND (NULLIF(trim(p.tipo_equipo), '') IS NULL
                            OR lower(trim(p.tipo_equipo)) = lower(trim(e.tipo)))) AS le_toca
       FROM equipos e
       LEFT JOIN hoy h ON h.equipo_id = e.id
      WHERE e.tenant_id = $1 AND e.activo ${filtroAlcance}
      ORDER BY lower(e.placa_codigo), e.id`,
    alcance ? [tenantId, desde, alcance.unidadIds] : [tenantId, desde]
  );
  const faltan = equipos.rows.filter((e) => e.le_toca && !e.hecho).map((e) => e.placa);
  return {
    hechos_hoy: equipos.rows.filter((e) => e.hecho).length,
    sin_checklist_hoy: { total: faltan.length, casos: faltan.slice(0, CASOS_POR_AVISO) },
    no_aptos_hoy: await checklistsQue(
      client,
      tenantId,
      `resultado = 'no_apta' AND creado_en >= $2`,
      true,
      alcance,
      desde
    ),
    por_autorizar: await checklistsQue(
      client,
      tenantId,
      `salida = 'por_autorizar'`,
      false,
      alcance
    ),
    sin_visto_bueno: await checklistsQue(
      client,
      tenantId,
      condicionSinVistoBueno("checklists"),
      false,
      alcance
    ),
  };
}

async function fatigaDelCentro(
  client: PoolClient,
  tenantId: string,
  desde: Date
): Promise<FatigaDelCentro> {
  const filas = async (tablas: string, donde: string, masParametros: unknown[] = []) => {
    const r = await client.query<CasoDeFatiga & { total: number }>(
      `SELECT x.id::int AS id, x.persona, x.resultado, x.total
         FROM (SELECT r.id, u.nombre AS persona, r.resultado, count(*) OVER ()::int AS total
                 FROM ${tablas}
                WHERE r.tenant_id = $1 AND ${donde}
                ORDER BY r.id DESC
                LIMIT ${CASOS_POR_AVISO}) x
        ORDER BY x.id DESC`,
      [tenantId, ...masParametros]
    );
    return {
      total: r.rows[0]?.total ?? 0,
      casos: r.rows.map(({ id, persona, resultado }) => ({ id, persona, resultado })),
    };
  };
  return {
    // La última de cada persona hoy: quien repite el test y sale apto ya no cuenta.
    no_conducen_hoy: await filas(
      `(SELECT DISTINCT ON (usuario_id) * FROM fatiga_registros
         WHERE tenant_id = $1 AND creado_en >= $2
         ORDER BY usuario_id, id DESC) r
        JOIN usuarios u ON u.id = r.usuario_id`,
      `r.resultado <> 'apto'`,
      [desde]
    ),
    sin_revision: await filas(
      `fatiga_registros r JOIN usuarios u ON u.id = r.usuario_id`,
      condicionSinRevision("r", "u")
    ),
  };
}

export async function centroDeControl(
  client: PoolClient,
  tenantId: string,
  fuentes: Fuentes,
  alcance: AlcanceDelCentro | null = null
) {
  const estado_por_area = await unidadesPorArea(client, tenantId, fuentes, alcance);
  // Lo «de hoy» no se corta a las 00:00 si hay un turno noche abierto (#813).
  const desde = new Date(vigenteDesde(new Date(), await leerTurnos(client, tenantId)));
  const unidades = estado_por_area.flatMap((a) => a.unidades);
  const cuantas = (estado: EstadoDeUnidad) => unidades.filter((u) => u.estado === estado).length;
  return {
    estados: {
      operativas: cuantas("operativa"),
      en_mantenimiento: cuantas("en_mantenimiento"),
      detenidas: cuantas("detenida"),
    },
    estado_por_area,
    ordenes: fuentes.conOrdenes ? await ordenesDelCentro(client, tenantId, alcance) : null,
    checklists: fuentes.conChecklists
      ? await checklistsDelCentro(client, tenantId, alcance, desde)
      : null,
    fatiga: fuentes.conFatiga ? await fatigaDelCentro(client, tenantId, desde) : null,
  };
}
