/** src/modules/mantenimiento/mantenimiento.traspasos.ts
 *
 * «Unidades y líderes» (#740): a qué líder está a cargo cada unidad y cómo se pasa de uno a otro (descanso,
 * vacaciones, cambio de turno, rotación de personal… el motivo es libre).
 *
 * El reparto vive en las reglas de alcance de siempre (`mantenimiento_leader_alcance`, tipo 'unidad'), así que lo
 * ya configurado no se pierde y la vista de cada líder sigue funcionando igual. Una unidad tiene UN líder a cargo a
 * la vez: al asignarla a uno se quitan las reglas de unidad de los demás. Cada cambio queda en
 * `mantenimiento_traspasos_unidad` (quién, cuándo, de quién a quién y por qué).
 *
 * Solo mueve las reglas de TIPO UNIDAD. Un líder que cubre a sus conductores por persona, turno o área sigue con esa
 * regla; la tabla se lo muestra al administrador («también por área») para que no se lleve sorpresas.
 *
 * Todo corre dentro de `withTenant` (RLS por empresa).
 */
import type { PoolClient } from "pg";

import { AppError } from "../../server/shared/middlewares/error.middleware";
import { ROLES_DE_LIDER_SQL } from "../../server/shared/utils/rolesDeLider";

export interface UnidadDelReparto {
  id: number;
  placa_codigo: string;
  tipo: string;
  marca: string | null;
  modelo: string | null;
  conductor: string | null;
  area: string | null;
  /** El líder a cargo por una regla de unidad; null = sin asignar. */
  lider_id: string | null;
  /** Si la tiene un líder temporal: cuándo y a quién vuelve; o que no se pudo devolver. Null = nada pendiente. */
  regreso: RegresoDeUnidad | null;
  /** Otros líderes que también la alcanzan, por el área entera. */
  por_area: { id: string; nombre: string }[];
}

/** Lo que la tabla muestra de una unidad que está con un líder temporal (o que no pudo volver). */
export interface RegresoDeUnidad {
  /** El traspaso temporal; sirve para quitarle el regreso. */
  traspaso_id: number;
  /** Último día con el líder temporal (YYYY-MM-DD). */
  hasta: string;
  /** pendiente = vuelve solo; no_devuelto = llegó el día y el líder anterior no estaba disponible. */
  estado: "pendiente" | "no_devuelto";
  /** El líder al que vuelve (o al que debía volver). */
  a_nombre: string | null;
}

export type EstadoDeRegreso = "pendiente" | "devuelto" | "cancelado" | "no_devuelto";

export interface LiderDelReparto {
  id: string;
  nombre: string;
  unidades: number;
}

export interface TraspasoRegistrado {
  id: number;
  equipo_id: number;
  placa_codigo: string;
  de_nombre: string | null;
  a_nombre: string | null;
  motivo: string;
  cambiado_por_nombre: string | null;
  cambiado_en: string;
  /** Solo en los traspasos temporales. */
  hasta: string | null;
  regreso_estado: EstadoDeRegreso | null;
}

/** Hoy en Lima (YYYY-MM-DD), con la zona y no restando horas, para no depender de la zona del servidor. */
async function hoyEnLima(client: PoolClient): Promise<string> {
  const r = await client.query<{ hoy: string }>(
    `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS hoy`
  );
  return r.rows[0].hoy;
}

/** Las unidades activas con su líder a cargo, los líderes con cuántas unidades tienen y los motivos más usados. */
export async function repartoDeUnidades(client: PoolClient, tenantId: string) {
  const lideres = await client.query<LiderDelReparto>(
    `SELECT u.id, u.nombre,
            (SELECT count(*)::int FROM mantenimiento_leader_alcance a
              JOIN equipos e ON e.tenant_id = a.tenant_id AND e.id = a.equipo_id AND e.activo
             WHERE a.tenant_id = u.tenant_id AND a.leader_id = u.id AND a.tipo = 'unidad') AS unidades
       FROM usuarios u
      WHERE u.tenant_id = $1 AND u.activo AND u.rol IN (${ROLES_DE_LIDER_SQL})
      ORDER BY lower(u.nombre), u.id`,
    [tenantId]
  );
  const unidades = await client.query<UnidadDelReparto & { por_area: unknown }>(
    `SELECT e.id::int AS id, e.placa_codigo, e.tipo, e.marca, e.modelo,
            COALESCE(NULLIF(trim(e.conductor_nombre), ''), NULL) AS conductor,
            ar.nombre AS area,
            (SELECT a.leader_id FROM mantenimiento_leader_alcance a
              WHERE a.tenant_id = e.tenant_id AND a.tipo = 'unidad' AND a.equipo_id = e.id
              ORDER BY a.id LIMIT 1) AS lider_id,
            (SELECT json_build_object('traspaso_id', t.id::int, 'hasta', to_char(t.hasta, 'YYYY-MM-DD'),
                                      'estado', t.regreso_estado, 'a_nombre', de.nombre)
               FROM mantenimiento_traspasos_unidad t
               LEFT JOIN usuarios de ON de.id = t.de_leader_id
              WHERE t.tenant_id = e.tenant_id AND t.equipo_id = e.id AND t.hasta IS NOT NULL
                AND (t.regreso_estado = 'pendiente'
                     -- «No se pudo devolver» se muestra mientras nadie haya vuelto a mover la unidad.
                     OR (t.regreso_estado = 'no_devuelto' AND t.id = (
                           SELECT max(u.id) FROM mantenimiento_traspasos_unidad u
                            WHERE u.tenant_id = e.tenant_id AND u.equipo_id = e.id)))
              ORDER BY t.id DESC LIMIT 1) AS regreso,
            COALESCE((
              SELECT json_agg(json_build_object('id', l.id, 'nombre', l.nombre) ORDER BY lower(l.nombre))
                FROM mantenimiento_leader_alcance a
                JOIN usuarios l ON l.tenant_id = a.tenant_id AND l.id = a.leader_id AND l.activo
               WHERE a.tenant_id = e.tenant_id AND a.tipo = 'area' AND d.area_id IS NOT NULL
                 AND a.area_id = d.area_id
            ), '[]'::json) AS por_area
       FROM equipos e
       LEFT JOIN mantenimiento_equipo_datos d ON d.tenant_id = e.tenant_id AND d.equipo_id = e.id
       LEFT JOIN mantenimiento_areas ar ON ar.tenant_id = e.tenant_id AND ar.id = d.area_id
      WHERE e.tenant_id = $1 AND e.activo
      ORDER BY lower(e.placa_codigo), e.id`,
    [tenantId]
  );
  const motivos = await client.query<{ motivo: string }>(
    `SELECT motivo FROM (
       SELECT motivo, max(cambiado_en) AS ultimo
         FROM mantenimiento_traspasos_unidad
        WHERE tenant_id = $1
        GROUP BY motivo
     ) m ORDER BY ultimo DESC LIMIT 20`,
    [tenantId]
  );
  return {
    lideres: lideres.rows,
    unidades: unidades.rows as UnidadDelReparto[],
    motivos: motivos.rows.map((m) => m.motivo),
  };
}

async function exigirLiderDeLaEmpresa(client: PoolClient, tenantId: string, liderId: string) {
  const r = await client.query(
    `SELECT 1 FROM usuarios
      WHERE tenant_id = $1 AND id = $2 AND activo AND rol IN (${ROLES_DE_LIDER_SQL})`,
    [tenantId, liderId]
  );
  if (!r.rowCount) throw new AppError(404, "El líder no existe");
}

/**
 * Pasa unidades a un líder (o las deja sin líder con `aLiderId` nulo). Una unidad que ya está con ese líder (y con
 * ningún otro) no cambia y no deja registro. Todo o nada: si alguna unidad no existe no se mueve ninguna.
 *
 * Con `hasta` (último día con el líder temporal) el traspaso es temporal: al día siguiente la unidad vuelve sola al
 * líder que tenía. Una unidad que no tenía líder no tiene a quién volver y queda en `sinRegreso`. Mover una unidad a
 * mano cancela el regreso que tuviera pendiente: manda lo último que se hizo.
 * `porUsuarioId` nulo = lo hizo el sistema (el regreso programado).
 */
export async function traspasarUnidades(
  client: PoolClient,
  tenantId: string,
  porUsuarioId: string | null,
  entrada: { unidades: number[]; aLiderId: string | null; motivo: string; hasta?: string | null }
): Promise<{ movidas: number[]; sinCambio: number[]; sinRegreso: number[] }> {
  const ids = [...new Set(entrada.unidades)];
  const hasta = entrada.hasta ?? null;
  if (hasta && hasta < (await hoyEnLima(client))) {
    throw new AppError(400, "La fecha de regreso no puede ser anterior a hoy");
  }
  if (entrada.aLiderId) await exigirLiderDeLaEmpresa(client, tenantId, entrada.aLiderId);
  const existentes = await client.query<{ id: number }>(
    `SELECT id::int AS id FROM equipos
      WHERE tenant_id = $1 AND id = ANY($2::int[]) AND activo`,
    [tenantId, ids]
  );
  if (existentes.rowCount !== ids.length) throw new AppError(404, "Alguna unidad no existe");

  const movidas: number[] = [];
  const sinCambio: number[] = [];
  const sinRegreso: number[] = [];
  for (const equipoId of ids) {
    const reglas = await client.query<{ leader_id: string }>(
      `SELECT leader_id FROM mantenimiento_leader_alcance
        WHERE tenant_id = $1 AND tipo = 'unidad' AND equipo_id = $2 ORDER BY id`,
      [tenantId, equipoId]
    );
    const actuales = reglas.rows.map((r) => r.leader_id);
    const yaEsAsi =
      entrada.aLiderId === null
        ? actuales.length === 0
        : actuales.length === 1 && actuales[0] === entrada.aLiderId;
    if (yaEsAsi) {
      sinCambio.push(equipoId);
      continue;
    }
    await client.query(
      `UPDATE mantenimiento_traspasos_unidad
          SET regreso_estado = 'cancelado', regreso_resuelto_en = now()
        WHERE tenant_id = $1 AND equipo_id = $2 AND regreso_estado = 'pendiente'`,
      [tenantId, equipoId]
    );
    await client.query(
      `DELETE FROM mantenimiento_leader_alcance
        WHERE tenant_id = $1 AND tipo = 'unidad' AND equipo_id = $2`,
      [tenantId, equipoId]
    );
    if (entrada.aLiderId) {
      await client.query(
        `INSERT INTO mantenimiento_leader_alcance (tenant_id, leader_id, tipo, equipo_id, creado_por)
         VALUES ($1, $2, 'unidad', $3, $4)`,
        [tenantId, entrada.aLiderId, equipoId, porUsuarioId]
      );
    }
    const anterior = actuales[0] ?? null;
    const temporal = hasta !== null && anterior !== null;
    if (hasta !== null && anterior === null) sinRegreso.push(equipoId);
    await client.query(
      `INSERT INTO mantenimiento_traspasos_unidad
         (tenant_id, equipo_id, de_leader_id, a_leader_id, motivo, cambiado_por, hasta, regreso_estado)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        tenantId,
        equipoId,
        anterior,
        entrada.aLiderId,
        entrada.motivo.trim(),
        porUsuarioId,
        temporal ? hasta : null,
        temporal ? "pendiente" : null,
      ]
    );
    movidas.push(equipoId);
  }
  return { movidas, sinCambio, sinRegreso };
}

/** Pasa TODAS las unidades que un líder tiene a cargo a otro (descanso, vacaciones, cambio de turno…). */
export async function traspasarTodoElEquipo(
  client: PoolClient,
  tenantId: string,
  porUsuarioId: string,
  entrada: { deLiderId: string; aLiderId: string; motivo: string; hasta?: string | null }
) {
  if (entrada.deLiderId === entrada.aLiderId) {
    throw new AppError(400, "Elige un líder distinto al que las tiene hoy");
  }
  await exigirLiderDeLaEmpresa(client, tenantId, entrada.deLiderId);
  const r = await client.query<{ id: number }>(
    `SELECT e.id::int AS id
       FROM mantenimiento_leader_alcance a
       JOIN equipos e ON e.tenant_id = a.tenant_id AND e.id = a.equipo_id AND e.activo
      WHERE a.tenant_id = $1 AND a.tipo = 'unidad' AND a.leader_id = $2
      ORDER BY e.id`,
    [tenantId, entrada.deLiderId]
  );
  if (r.rowCount === 0) throw new AppError(409, "Ese líder no tiene unidades a cargo");
  return traspasarUnidades(client, tenantId, porUsuarioId, {
    unidades: r.rows.map((f) => f.id),
    aLiderId: entrada.aLiderId,
    motivo: entrada.motivo,
    hasta: entrada.hasta,
  });
}

/** Los últimos traspasos, de todas las unidades o de una. */
export async function historialDeTraspasos(
  client: PoolClient,
  tenantId: string,
  filtros: { equipoId?: number; limite: number }
): Promise<TraspasoRegistrado[]> {
  const params: (string | number)[] = [tenantId];
  let donde = "";
  if (filtros.equipoId) {
    params.push(filtros.equipoId);
    donde = ` AND t.equipo_id = $${params.length}`;
  }
  params.push(filtros.limite);
  const r = await client.query<TraspasoRegistrado>(
    `SELECT t.id::int AS id, t.equipo_id, e.placa_codigo,
            de.nombre AS de_nombre, a.nombre AS a_nombre, t.motivo,
            por.nombre AS cambiado_por_nombre, t.cambiado_en,
            to_char(t.hasta, 'YYYY-MM-DD') AS hasta, t.regreso_estado
       FROM mantenimiento_traspasos_unidad t
       JOIN equipos e ON e.tenant_id = t.tenant_id AND e.id = t.equipo_id
       LEFT JOIN usuarios de ON de.id = t.de_leader_id
       LEFT JOIN usuarios a ON a.id = t.a_leader_id
       LEFT JOIN usuarios por ON por.id = t.cambiado_por
      WHERE t.tenant_id = $1${donde}
      ORDER BY t.cambiado_en DESC, t.id DESC
      LIMIT $${params.length}`,
    params
  );
  return r.rows;
}

/** Quita el regreso programado de un traspaso temporal: la unidad se queda con el líder que tiene ahora. */
export async function cancelarRegreso(client: PoolClient, tenantId: string, traspasoId: number) {
  const r = await client.query(
    `UPDATE mantenimiento_traspasos_unidad
        SET regreso_estado = 'cancelado', regreso_resuelto_en = now()
      WHERE tenant_id = $1 AND id = $2 AND regreso_estado = 'pendiente'`,
    [tenantId, traspasoId]
  );
  if (!r.rowCount) throw new AppError(404, "Ese regreso ya no está pendiente");
}

/**
 * Devuelve al líder anterior las unidades cuyo traspaso temporal ya venció (hoy, en Lima, es posterior a `hasta`).
 * Corre solo, una vez al día de madrugada, y también alcanza lo que se haya atrasado si el servidor estuvo caído.
 *  · Si la unidad ya no está con el líder temporal (alguien la movió por otro lado) se cancela el regreso: manda lo
 *    último que se hizo.
 *  · Si el líder anterior ya no está disponible (desactivado o sin rol de líder) no se mueve nada: queda marcado
 *    «no devuelto» y el administrador decide.
 */
export async function devolverUnidadesVencidas(
  client: PoolClient,
  tenantId: string
): Promise<{ devueltas: number; canceladas: number; noDevueltas: number }> {
  const hoy = await hoyEnLima(client);
  const vencidos = await client.query<{
    id: number;
    equipo_id: number;
    de_leader_id: string | null;
    a_leader_id: string | null;
    activo: boolean;
  }>(
    `SELECT t.id::int AS id, t.equipo_id, t.de_leader_id, t.a_leader_id, e.activo
       FROM mantenimiento_traspasos_unidad t
       JOIN equipos e ON e.tenant_id = t.tenant_id AND e.id = t.equipo_id
      WHERE t.tenant_id = $1 AND t.regreso_estado = 'pendiente' AND t.hasta < $2::date
      ORDER BY t.id
      FOR UPDATE OF t`,
    [tenantId, hoy]
  );
  const resultado = { devueltas: 0, canceladas: 0, noDevueltas: 0 };
  const cerrar = (id: number, estado: EstadoDeRegreso) =>
    client.query(
      `UPDATE mantenimiento_traspasos_unidad
          SET regreso_estado = $3, regreso_resuelto_en = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, estado]
    );

  for (const t of vencidos.rows) {
    const reglas = await client.query<{ leader_id: string }>(
      `SELECT leader_id FROM mantenimiento_leader_alcance
        WHERE tenant_id = $1 AND tipo = 'unidad' AND equipo_id = $2`,
      [tenantId, t.equipo_id]
    );
    const actuales = reglas.rows.map((r) => r.leader_id);
    const sigueConElTemporal = t.a_leader_id
      ? actuales.length === 1 && actuales[0] === t.a_leader_id
      : actuales.length === 0;
    if (!t.activo || !sigueConElTemporal) {
      await cerrar(t.id, "cancelado");
      resultado.canceladas += 1;
      continue;
    }
    const anterior = t.de_leader_id
      ? await client.query(
          `SELECT 1 FROM usuarios
            WHERE tenant_id = $1 AND id = $2 AND activo AND rol IN (${ROLES_DE_LIDER_SQL})`,
          [tenantId, t.de_leader_id]
        )
      : null;
    if (!anterior?.rowCount) {
      await cerrar(t.id, "no_devuelto");
      resultado.noDevueltas += 1;
      continue;
    }
    // Primero se cierra este regreso, para que el traspaso de vuelta no lo marque como cancelado.
    await cerrar(t.id, "devuelto");
    await traspasarUnidades(client, tenantId, null, {
      unidades: [t.equipo_id],
      aLiderId: t.de_leader_id,
      motivo: "Regreso programado",
    });
    resultado.devueltas += 1;
  }
  return resultado;
}
