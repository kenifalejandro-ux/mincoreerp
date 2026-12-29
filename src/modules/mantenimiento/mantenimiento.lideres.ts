/** src/modules/mantenimiento/mantenimiento.lideres.ts
 *
 * Turnos del personal y alcance del líder (0219, F2b-1a).
 *
 * Cada empresa reparte a sus conductores entre sus líderes de una forma distinta (cada líder con su equipo, un
 * líder por turno, cruzado…), así que el reparto es DATO, no código: un líder tiene una lista de reglas y cada
 * regla apunta a una persona, a un turno, a una unidad o a un área entera (el bloque «Mina» es una área). Lo que
 * el líder alcanza es la unión de todas sus reglas.
 *
 * `alcanceDelLider` es lo que van a leer las pantallas y las rutas que limiten «solo lo suyo» (F2b-2).
 * El líder nunca se alcanza a sí mismo: su propio checklist lo firma otra persona, no él.
 *
 * Todo corre dentro de `withTenant` (RLS por empresa).
 */
import type { PoolClient } from "pg";

import type { GuardarAlcanceLiderInput } from "../../server/schemas/mantenimiento.schema";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { esLider, ROLES_DE_LIDER_SQL } from "../../server/shared/utils/rolesDeLider";

export interface TurnoConPersonas {
  id: number;
  nombre: string;
  personas: number;
  /** Hora de entrada y de salida («HH:MM», hora de Lima), o `null` si el turno no tiene horario. */
  inicio: string | null;
  fin: string | null;
}

export type TipoRegla = "persona" | "turno" | "unidad" | "area";

export interface ReglaDeAlcance {
  tipo: TipoRegla;
  /** El destino: uuid de la persona, o id numérico del turno, la unidad o el área. */
  id: string | number;
  /** Cómo se ve en pantalla: el nombre de la persona, del turno o del área, o la placa de la unidad. */
  etiqueta: string;
}

export interface PersonaConTurno {
  id: string;
  nombre: string;
  rol: string;
  turno_id: number | null;
}

export interface LiderConReglas {
  id: string;
  nombre: string;
  /** Cuántas reglas de alcance tiene hoy (0 = todavía no lidera a nadie). */
  reglas: number;
}

export interface AlcanceResuelto {
  /** Las personas que el líder alcanza (por regla de persona o por turno), sin él mismo. */
  personas: string[];
  /** Las unidades que alcanza (por regla de unidad o por área), solo las activas. */
  equipos: number[];
}

export async function listarTurnos(
  client: PoolClient,
  tenantId: string
): Promise<TurnoConPersonas[]> {
  const r = await client.query<TurnoConPersonas>(
    `SELECT t.id::int AS id, t.nombre, count(d.id)::int AS personas,
            to_char(t.hora_inicio, 'HH24:MI') AS inicio, to_char(t.hora_fin, 'HH24:MI') AS fin
       FROM mantenimiento_turnos t
       LEFT JOIN mantenimiento_usuario_datos d ON d.tenant_id = t.tenant_id AND d.turno_id = t.id
      WHERE t.tenant_id = $1
      GROUP BY t.id
      ORDER BY lower(t.nombre)`,
    [tenantId]
  );
  return r.rows;
}

export async function crearTurno(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  nombre: string
): Promise<TurnoConPersonas> {
  const repetido = await client.query(
    "SELECT 1 FROM mantenimiento_turnos WHERE tenant_id = $1 AND lower(trim(nombre)) = lower(trim($2))",
    [tenantId, nombre]
  );
  if (repetido.rowCount) throw new AppError(409, `Ya hay un turno llamado «${nombre}»`);
  const r = await client.query<{ id: number; nombre: string }>(
    `INSERT INTO mantenimiento_turnos (tenant_id, nombre, creado_por)
     VALUES ($1, $2, $3) RETURNING id::int AS id, nombre`,
    [tenantId, nombre, usuarioId]
  );
  return { ...r.rows[0], personas: 0, inicio: null, fin: null };
}

/** Pone o quita el horario de un turno (#813). */
export async function guardarHorarioDeTurno(
  client: PoolClient,
  tenantId: string,
  id: number,
  inicio: string | null,
  fin: string | null
): Promise<void> {
  const r = await client.query(
    "UPDATE mantenimiento_turnos SET hora_inicio = $3, hora_fin = $4 WHERE tenant_id = $1 AND id = $2",
    [tenantId, id, inicio, fin]
  );
  if (!r.rowCount) throw new AppError(404, "El turno no existe");
}

/** Un turno que todavía tiene personas, o que aparece en las reglas de un líder, no se quita. */
export async function quitarTurno(client: PoolClient, tenantId: string, id: number): Promise<void> {
  const turno = (await listarTurnos(client, tenantId)).find((t) => t.id === id);
  if (!turno) throw new AppError(404, "El turno no existe");
  if (turno.personas > 0) {
    throw new AppError(
      409,
      `El turno tiene ${turno.personas} ${turno.personas === 1 ? "persona" : "personas"}: cámbialas de turno antes de quitarlo`
    );
  }
  const enReglas = await client.query(
    "SELECT 1 FROM mantenimiento_leader_alcance WHERE tenant_id = $1 AND turno_id = $2 LIMIT 1",
    [tenantId, id]
  );
  if (enReglas.rowCount) {
    throw new AppError(409, "El turno está en el alcance de un líder: quítalo de ahí antes");
  }
  await client.query("DELETE FROM mantenimiento_turnos WHERE tenant_id = $1 AND id = $2", [
    tenantId,
    id,
  ]);
}

/**
 * El personal al que se le puede poner turno: las personas activas de la empresa, menos los administradores, con
 * el turno que tienen hoy. La pantalla decide qué roles mostrar primero (los del flujo de mina), no el servidor.
 */
export async function listarPersonal(
  client: PoolClient,
  tenantId: string
): Promise<PersonaConTurno[]> {
  const r = await client.query<PersonaConTurno>(
    `SELECT u.id, u.nombre, u.rol::text AS rol, d.turno_id::int AS turno_id
       FROM usuarios u
       LEFT JOIN mantenimiento_usuario_datos d ON d.tenant_id = u.tenant_id AND d.usuario_id = u.id
      WHERE u.tenant_id = $1 AND u.activo AND u.rol <> 'admin'
      ORDER BY lower(u.nombre), u.id`,
    [tenantId]
  );
  return r.rows;
}

/** Los líderes activos de la empresa con cuántas reglas de alcance tienen. */
export async function listarLideres(
  client: PoolClient,
  tenantId: string
): Promise<LiderConReglas[]> {
  const r = await client.query<LiderConReglas>(
    `SELECT u.id, u.nombre,
            (SELECT count(*)::int FROM mantenimiento_leader_alcance a
              WHERE a.tenant_id = u.tenant_id AND a.leader_id = u.id) AS reglas
       FROM usuarios u
      WHERE u.tenant_id = $1 AND u.activo AND u.rol IN (${ROLES_DE_LIDER_SQL})
      ORDER BY lower(u.nombre), u.id`,
    [tenantId]
  );
  return r.rows;
}

/** La persona, activa y de esta empresa; si no, 404 (no se distingue «no existe» de «es de otra empresa»). */
async function personaDeLaEmpresa(client: PoolClient, tenantId: string, usuarioId: string) {
  const r = await client.query<{ id: string; rol: string }>(
    "SELECT id, rol::text AS rol FROM usuarios WHERE tenant_id = $1 AND id = $2 AND activo",
    [tenantId, usuarioId]
  );
  if (!r.rows[0]) throw new AppError(404, "La persona no existe");
  return r.rows[0];
}

/** Pone o quita el turno de una persona. Guardar lo mismo no cambia nada. */
export async function asignarTurno(
  client: PoolClient,
  tenantId: string,
  porUsuarioId: string,
  usuarioId: string,
  turnoId: number | null
): Promise<{ usuario_id: string; turno_id: number | null }> {
  await personaDeLaEmpresa(client, tenantId, usuarioId);
  if (turnoId !== null) {
    const turno = await client.query(
      "SELECT 1 FROM mantenimiento_turnos WHERE tenant_id = $1 AND id = $2",
      [tenantId, turnoId]
    );
    if (!turno.rowCount) throw new AppError(404, "El turno no existe");
  }
  await client.query(
    `INSERT INTO mantenimiento_usuario_datos (tenant_id, usuario_id, turno_id, actualizado_por)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, usuario_id)
     DO UPDATE SET turno_id = EXCLUDED.turno_id, actualizado_en = now(),
                   actualizado_por = EXCLUDED.actualizado_por`,
    [tenantId, usuarioId, turnoId, porUsuarioId]
  );
  return { usuario_id: usuarioId, turno_id: turnoId };
}

/** Solo los líderes tienen alcance: el servicio rechaza a cualquier otro perfil. */
async function exigirLider(client: PoolClient, tenantId: string, liderId: string) {
  const persona = await personaDeLaEmpresa(client, tenantId, liderId);
  if (!esLider(persona.rol)) {
    throw new AppError(409, "Solo un líder tiene alcance");
  }
}

export async function leerAlcance(
  client: PoolClient,
  tenantId: string,
  liderId: string
): Promise<ReglaDeAlcance[]> {
  await exigirLider(client, tenantId, liderId);
  const r = await client.query<{
    tipo: TipoRegla;
    persona_id: string | null;
    turno_id: number | null;
    equipo_id: number | null;
    area_id: number | null;
    etiqueta: string;
  }>(
    `SELECT a.tipo, a.persona_id, a.turno_id::int AS turno_id, a.equipo_id, a.area_id::int AS area_id,
            COALESCE(p.nombre, t.nombre, e.placa_codigo, ar.nombre) AS etiqueta
       FROM mantenimiento_leader_alcance a
       LEFT JOIN usuarios p ON p.tenant_id = a.tenant_id AND p.id = a.persona_id
       LEFT JOIN mantenimiento_turnos t ON t.tenant_id = a.tenant_id AND t.id = a.turno_id
       LEFT JOIN equipos e ON e.tenant_id = a.tenant_id AND e.id = a.equipo_id
       LEFT JOIN mantenimiento_areas ar ON ar.tenant_id = a.tenant_id AND ar.id = a.area_id
      WHERE a.tenant_id = $1 AND a.leader_id = $2
      ORDER BY a.tipo, lower(COALESCE(p.nombre, t.nombre, e.placa_codigo, ar.nombre)), a.id`,
    [tenantId, liderId]
  );
  return r.rows.map((f) => ({
    tipo: f.tipo,
    id: f.persona_id ?? f.turno_id ?? f.equipo_id ?? (f.area_id as number),
    etiqueta: f.etiqueta,
  }));
}

/**
 * Reemplaza TODAS las reglas del líder por las que llegan (una lista vacía lo deja sin alcance). Todo o nada:
 * si algún destino no existe en esta empresa no se guarda ninguna. Las reglas repetidas se cuentan una vez.
 */
export async function guardarAlcance(
  client: PoolClient,
  tenantId: string,
  porUsuarioId: string,
  liderId: string,
  reglas: GuardarAlcanceLiderInput["reglas"]
): Promise<ReglaDeAlcance[]> {
  await exigirLider(client, tenantId, liderId);

  const unicas = new Map<string, { tipo: TipoRegla; id: string | number }>();
  for (const r of reglas) unicas.set(`${r.tipo}:${r.id}`, r);
  const lista = [...unicas.values()];
  const idsDe = (tipo: TipoRegla) => lista.filter((r) => r.tipo === tipo).map((r) => r.id);

  // Cada destino debe existir en ESTA empresa; se cuenta contra lo pedido para saber si falta alguno.
  const personas = idsDe("persona") as string[];
  if (personas.includes(liderId)) {
    throw new AppError(400, "Un líder no se lidera a sí mismo");
  }
  const existen = async (consulta: string, ids: (string | number)[], mensaje: string) => {
    if (ids.length === 0) return;
    const r = await client.query<{ n: number }>(consulta, [tenantId, ids]);
    if (r.rows[0].n !== ids.length) throw new AppError(404, mensaje);
  };
  await existen(
    "SELECT count(*)::int AS n FROM usuarios WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND activo",
    personas,
    "Alguna persona del alcance no existe"
  );
  await existen(
    "SELECT count(*)::int AS n FROM mantenimiento_turnos WHERE tenant_id = $1 AND id = ANY($2::bigint[])",
    idsDe("turno"),
    "Algún turno del alcance no existe"
  );
  await existen(
    "SELECT count(*)::int AS n FROM equipos WHERE tenant_id = $1 AND id = ANY($2::int[]) AND activo",
    idsDe("unidad"),
    "Alguna unidad del alcance no existe"
  );
  await existen(
    "SELECT count(*)::int AS n FROM mantenimiento_areas WHERE tenant_id = $1 AND id = ANY($2::bigint[])",
    idsDe("area"),
    "Alguna área del alcance no existe"
  );

  await client.query(
    "DELETE FROM mantenimiento_leader_alcance WHERE tenant_id = $1 AND leader_id = $2",
    [tenantId, liderId]
  );
  for (const r of lista) {
    // Una sola de las cuatro columnas lleva el destino, la que dice `tipo` (lo exige un CHECK de la tabla).
    const destino = (tipo: TipoRegla) => (r.tipo === tipo ? r.id : null);
    await client.query(
      `INSERT INTO mantenimiento_leader_alcance
         (tenant_id, leader_id, tipo, persona_id, turno_id, equipo_id, area_id, creado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        tenantId,
        liderId,
        r.tipo,
        destino("persona"),
        destino("turno"),
        destino("unidad"),
        destino("area"),
        porUsuarioId,
      ]
    );
  }
  return leerAlcance(client, tenantId, liderId);
}

/**
 * Lo que el líder alcanza hoy: la unión de sus reglas, resuelta contra los datos de este momento (una persona
 * que cambia de turno entra o sale del alcance de un líder «por turno» sin tocar sus reglas).
 */
export async function alcanceDelLider(
  client: PoolClient,
  tenantId: string,
  liderId: string
): Promise<AlcanceResuelto> {
  const personas = await client.query<{ id: string }>(
    `SELECT DISTINCT u.id
       FROM usuarios u
      WHERE u.tenant_id = $1 AND u.activo AND u.id <> $2
        AND (
          u.id IN (SELECT persona_id FROM mantenimiento_leader_alcance
                    WHERE tenant_id = $1 AND leader_id = $2 AND tipo = 'persona')
          OR u.id IN (SELECT d.usuario_id
                        FROM mantenimiento_usuario_datos d
                        JOIN mantenimiento_leader_alcance a
                          ON a.tenant_id = d.tenant_id AND a.turno_id = d.turno_id
                       WHERE a.tenant_id = $1 AND a.leader_id = $2 AND a.tipo = 'turno')
        )`,
    [tenantId, liderId]
  );
  const equipos = await client.query<{ id: number }>(
    `SELECT DISTINCT e.id
       FROM equipos e
      WHERE e.tenant_id = $1 AND e.activo
        AND (
          e.id IN (SELECT equipo_id FROM mantenimiento_leader_alcance
                    WHERE tenant_id = $1 AND leader_id = $2 AND tipo = 'unidad')
          OR e.id IN (SELECT d.equipo_id
                        FROM mantenimiento_equipo_datos d
                        JOIN mantenimiento_leader_alcance a
                          ON a.tenant_id = d.tenant_id AND a.area_id = d.area_id
                       WHERE a.tenant_id = $1 AND a.leader_id = $2 AND a.tipo = 'area')
        )`,
    [tenantId, liderId]
  );
  return {
    personas: personas.rows.map((r) => r.id),
    equipos: equipos.rows.map((r) => r.id).sort((a, b) => a - b),
  };
}
