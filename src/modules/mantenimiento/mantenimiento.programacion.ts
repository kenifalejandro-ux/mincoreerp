/** src/modules/mantenimiento/mantenimiento.programacion.ts
 *
 * El calendario del preventivo y los servicios programados (M10). Programar un MP crea una orden de trabajo
 * preventiva; por eso sin Órdenes de trabajo no se programa (el calendario sí se ve, y el servicio se registra
 * cuando se hace). Todo corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import type { ProgramarServicioInput } from "../../server/schemas/mantenimientoProgramacion.schema";
import { msDelDia, MAX_DIAS_ADELANTE } from "../../server/schemas/mantenimientoProgramacion.schema";
import { verificarCuota } from "../../server/services/platformCuotas.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { huellaDeRegistro, idempotentInsert } from "../../server/shared/utils/idempotentInsert";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";
import { asignarOrden } from "../ordenes_trabajo/ordenes_trabajo.asignacion";
import { OrdenesTrabajoRepository } from "../ordenes_trabajo/ordenes_trabajo.repository";
import { calcularProximo, diasEstimados, pasoDelNivel } from "./mantenimiento.calculo";
import {
  bloquearEquipo,
  ETIQUETA_MEDIDA,
  planDeCadaEquipo,
  resumenPreventivo,
  ultimosServicios,
} from "./mantenimiento.preventivo";
import { listarPlanes } from "./mantenimiento.planes";
import { MantenimientoService } from "./mantenimiento.service";

const service = new MantenimientoService();

/** Los estados de una orden que sigue en pie. */
const ABIERTA = `o.estado IN ('abierta', 'en_progreso')`;
/** Tope de filas del calendario: mucho más de lo que cabe en cinco semanas. */
const MAX_FILAS = 500;
/** Un equipo al día solo aparece en el calendario si le faltan hasta tantos días. */
const DIAS_VISIBLES = 60;

const COLUMNAS_PROGRAMACION = `p.id::int AS id, p.orden_trabajo_id, p.equipo_id, e.placa_codigo, e.tipo,
  p.nivel, p.paso, to_char(o.fecha_programada, 'YYYY-MM-DD') AS fecha, to_char(p.hora, 'HH24:MI') AS hora,
  p.lugar, p.duracion_horas, o.estado AS orden_estado, o.asignado_a, m.nombre AS mecanico`;
const DESDE_PROGRAMACION = `FROM mantenimiento_programaciones p
  JOIN ordenes_trabajo o ON o.tenant_id = p.tenant_id AND o.id = p.orden_trabajo_id
  JOIN equipos e ON e.tenant_id = p.tenant_id AND e.id = p.equipo_id AND e.activo
  LEFT JOIN usuarios m ON m.id = o.asignado_a`;

/** El día de hoy en Lima, «YYYY-MM-DD». */
async function hoyEnLima(client: PoolClient) {
  const r = await client.query<{ hoy: string }>(
    `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS hoy`
  );
  return r.rows[0].hoy;
}

const sumarDias = (dia: string, dias: number) =>
  new Date(msDelDia(dia) + dias * 86_400_000).toISOString().slice(0, 10);

async function leerProgramacion(client: PoolClient, tenantId: string, id: number) {
  const r = await client.query(
    `SELECT ${COLUMNAS_PROGRAMACION} ${DESDE_PROGRAMACION} WHERE p.tenant_id = $1 AND p.id = $2`,
    [tenantId, id]
  );
  return r.rows[0] ?? null;
}

/** El calendario de un rango de días: lo programado, y lo que le toca a cada equipo propio sin programar con
 *  su fecha estimada. Un servicio programado antes de «desde» y todavía abierto también viene (`atrasado`).
 *  Sin Órdenes de trabajo no hay programados y `puede_programar` es false. */
export async function calendarioPreventivo(
  client: PoolClient,
  tenantId: string,
  desde: string,
  hasta: string
) {
  const hoy = await hoyEnLima(client);
  const puedeProgramar = await empresaTieneModulo(client, tenantId, "ordenes_trabajo");

  const programados = puedeProgramar
    ? (
        await client.query<{ equipo_id: number; fecha: string | null }>(
          `SELECT ${COLUMNAS_PROGRAMACION} ${DESDE_PROGRAMACION}
            WHERE p.tenant_id = $1 AND ${ABIERTA}
              AND (o.fecha_programada IS NULL OR o.fecha_programada <= $2::date)
            ORDER BY o.fecha_programada NULLS FIRST, p.hora, p.id
            LIMIT ${MAX_FILAS}`,
          [tenantId, hasta]
        )
      ).rows
    : [];
  const yaProgramados = new Set(programados.map((p) => p.equipo_id));
  // Una orden con fecha lejana también cuenta como programada aunque no se dibuje en este rango.
  if (puedeProgramar) {
    const otros = await client.query<{ equipo_id: number }>(
      `SELECT p.equipo_id FROM mantenimiento_programaciones p
         JOIN ordenes_trabajo o ON o.tenant_id = p.tenant_id AND o.id = p.orden_trabajo_id
        WHERE p.tenant_id = $1 AND ${ABIERTA}`,
      [tenantId]
    );
    for (const o of otros.rows) yaProgramados.add(o.equipo_id);
  }

  const resumen = await resumenPreventivo(client, tenantId);
  const porProgramar = resumen.equipos.flatMap((f) => {
    // Las unidades alquiladas las mantiene su propietario.
    if (f.propiedad !== "propia" || !f.proximo || yaProgramados.has(f.equipo_id)) return [];
    const dias = diasEstimados(f.proximo.faltan, f.medida);
    if (f.estado === "al_dia" && dias > DIAS_VISIBLES) return [];
    return [
      {
        equipo_id: f.equipo_id,
        placa_codigo: f.placa_codigo,
        tipo: f.tipo,
        area: f.area,
        estado: f.estado,
        nivel: f.proximo.nivel,
        paso: f.proximo.paso,
        medida: f.medida,
        lectura: f.lectura,
        en_lectura: f.proximo.en_lectura,
        faltan: f.proximo.faltan,
        dias_estimados: dias,
        fecha_estimada: sumarDias(hoy, dias),
      },
    ];
  });
  porProgramar.sort((a, b) => a.fecha_estimada.localeCompare(b.fecha_estimada));

  return {
    hoy,
    desde,
    hasta,
    puede_programar: puedeProgramar,
    programados: programados.map((p) => ({
      ...p,
      atrasado: p.fecha !== null && p.fecha < hoy && p.fecha < desde,
    })),
    por_programar: porProgramar,
  };
}

/** Programa un MP: crea la orden de trabajo preventiva (con las tareas del plan hasta ese nivel) y guarda la
 *  hora, el lugar y la duración. Si algo falla, no queda nada. */
export async function programarServicio(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  data: ProgramarServicioInput
) {
  if (!(await empresaTieneModulo(client, tenantId, "ordenes_trabajo"))) {
    throw new AppError(
      409,
      "Esta empresa no tiene Órdenes de trabajo: el servicio se registra cuando se hace"
    );
  }
  return idempotentInsert({
    client,
    tenantId,
    modulo: "mantenimiento",
    clienteUuid: data.cliente_uuid,
    huella: huellaDeRegistro("mantenimiento_programacion", {
      equipo_id: data.equipo_id,
      nivel: data.nivel,
      fecha: data.fecha,
    }),
    insertar: async () => {
      await bloquearEquipo(client, tenantId, data.equipo_id);
      const hoy = await hoyEnLima(client);
      if (data.fecha < hoy) throw new AppError(400, "La fecha ya pasó");
      if ((msDelDia(data.fecha) - msDelDia(hoy)) / 86_400_000 > MAX_DIAS_ADELANTE) {
        throw new AppError(400, "La fecha está demasiado lejos");
      }
      const equipo = await service.obtenerEquipo(client, tenantId, data.equipo_id);
      if (!equipo) throw new AppError(404, "El equipo no existe");
      const planId = (await planDeCadaEquipo(client, tenantId)).get(equipo.id);
      const plan = (await listarPlanes(client, tenantId)).planes.find((p) => p.id === planId);
      if (!plan) throw new AppError(409, `Todavía no hay un plan para el tipo «${equipo.tipo}»`);
      if (plan.medida !== equipo.medidor) {
        throw new AppError(
          409,
          `El plan cuenta en ${ETIQUETA_MEDIDA[plan.medida]} y el equipo mide ` +
            `en ${ETIQUETA_MEDIDA[equipo.medidor]}: corrige uno de los dos`
        );
      }
      const ultimo = (await ultimosServicios(client, tenantId, equipo.id)).get(
        `${equipo.id}:${plan.medida}`
      );
      const proximo = calcularProximo(plan, ultimo ?? null, equipo.lectura);
      if (!proximo) {
        throw new AppError(409, "Primero registra el último servicio de este equipo");
      }
      const nivel = data.nivel ?? proximo.nivel;
      const paso = pasoDelNivel(plan.ciclo, proximo.paso, nivel);
      if (paso === null) throw new AppError(400, `El MP${nivel} no está en el ciclo del plan`);

      const abierta = await client.query(
        `SELECT 1 FROM mantenimiento_programaciones p
           JOIN ordenes_trabajo o ON o.tenant_id = p.tenant_id AND o.id = p.orden_trabajo_id
          WHERE p.tenant_id = $1 AND p.equipo_id = $2 AND ${ABIERTA}`,
        [tenantId, equipo.id]
      );
      if (abierta.rowCount) throw new AppError(409, "Ese equipo ya tiene un servicio programado");

      await verificarCuota(tenantId, "ordenes_trabajo", 1, client);
      // El MP2 incluye lo del MP1: la orden lleva las tareas de todos los niveles hasta el programado.
      const tareas = ([1, 2, 3] as const)
        .filter((n) => n <= nivel)
        .flatMap((n) => plan.niveles[String(n) as "1" | "2" | "3"]?.tareas ?? [])
        .slice(0, 50)
        .map((descripcion) => ({ descripcion: descripcion.slice(0, 300), hecha: false }));
      const orden = await OrdenesTrabajoRepository.crear(client, tenantId, usuarioId, {
        equipo_id: equipo.id,
        titulo: `MP${nivel} · ${equipo.placa_codigo}`.slice(0, 200),
        descripcion: `Servicio de preventivo programado desde Mantenimiento. Lugar: ${data.lugar}.`,
        tipo: "preventivo",
        prioridad: "media",
        fecha_programada: data.fecha,
        tareas,
      });
      if (data.asignado_a) {
        // Con las mismas reglas de siempre: solo una persona activa con perfil Mecánico.
        await asignarOrden(client, tenantId, orden.id, data.asignado_a);
      }
      const creada = await client.query<{ id: number }>(
        `INSERT INTO mantenimiento_programaciones
           (tenant_id, equipo_id, orden_trabajo_id, nivel, paso, hora, lugar, duracion_horas, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id::int AS id`,
        [
          tenantId,
          equipo.id,
          orden.id,
          nivel,
          paso,
          data.hora,
          data.lugar,
          data.duracion_horas,
          usuarioId,
        ]
      );
      const id = creada.rows[0].id;
      return { id, fila: await leerProgramacion(client, tenantId, id) };
    },
    recuperar: (id) => leerProgramacion(client, tenantId, id),
  });
}
