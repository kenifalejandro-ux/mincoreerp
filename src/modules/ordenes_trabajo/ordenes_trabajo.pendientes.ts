/** src/modules/ordenes_trabajo/ordenes_trabajo.pendientes.ts
 *
 * Lo que una orden espera de la gente de mina, para avisarlo en «Mi jornada» sin abrir orden por orden:
 *   · del líder: firmar la recepción, pasarla al jefe o liberar la unidad.
 *   · de quien llenó el checklist (el conductor): su firma, sin la que el taller no puede completarla.
 *
 * Las reglas son las mismas de `ordenes_trabajo.falla.ts` y `ordenes_trabajo.liberacion.ts`, leídas para muchas
 * órdenes a la vez; quien decide al firmar, pasar o liberar siguen siendo ellas. Todo corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import type { Visibilidad } from "../../server/services/soloLoSuyo.service";
import { condicionDeVisibilidad } from "./ordenes_trabajo.consulta";
import { FIRMA_CONDUCTOR, FIRMA_LIDER, recepcionDeFallas } from "./ordenes_trabajo.falla";

/** Cuántas trae cada lista como máximo. */
const MAXIMO = 50;

export interface OrdenPendiente {
  id: number;
  titulo: string;
  placa_codigo: string | null;
  activo_texto: string | null;
  creado_en: Date;
}

export interface OrdenPorConfirmar extends OrdenPendiente {
  /** Quien llenó el checklist; null si la orden no nació de uno. */
  conductor_id: string | null;
  conductor_nombre: string | null;
  /** Le falta la recepción del líder: firmarla y pasarla al jefe. */
  por_recibir: boolean;
  /** Este líder ya firmó la recepción. */
  firme: boolean;
  /** Ya está la firma de quien llenó el checklist, que hace falta para pasarla. */
  conductor_firmo: boolean;
  /** El taller la cerró y la unidad sigue parada hasta que el líder la libere. */
  por_liberar: boolean;
}

const unidad = (conUnidades: boolean) => ({
  columna: conUnidades ? "e.placa_codigo" : "NULL::text AS placa_codigo",
  join: conUnidades ? "LEFT JOIN equipos e ON e.id = ot.equipo_id" : "",
});

/** ¿Hay una firma de `tipo` hecha por `persona` después de que la orden existe? Las de otros no cuentan. */
const firmada = (tipo: string, persona: string) => `EXISTS (
  SELECT 1 FROM firmas_registros f
   WHERE f.tenant_id = ot.tenant_id AND f.registro_tipo = '${tipo}' AND f.registro_id = ot.id::text
     AND f.usuario_id = ${persona} AND f.firmado_en >= ot.creado_en)`;

/** Las órdenes de su alcance que esperan algo del líder. Primero las que puede resolver ya; las que esperan al
 *  conductor van al final. */
export async function ordenesPorConfirmar(
  client: PoolClient,
  tenantId: string,
  liderId: string,
  visibilidad: Visibilidad | null,
  conUnidades: boolean
): Promise<OrdenPorConfirmar[]> {
  // Con la regla apagada las órdenes que nacieron con pasos quedan libres (ver falla.ts).
  const conPasos = (await recepcionDeFallas(client, tenantId)) !== null;
  const params: (string | number | string[] | number[])[] = [tenantId, liderId];
  const suyo = visibilidad ? ` AND ${condicionDeVisibilidad(params, visibilidad)}` : "";
  const u = unidad(conUnidades);
  const r = await client.query<OrdenPorConfirmar>(
    `SELECT * FROM (
       SELECT ot.id, ot.titulo, ${u.columna}, ot.activo_texto, ot.creado_en,
              q.id AS conductor_id, q.nombre AS conductor_nombre,
              (${conPasos} AND ot.recepcion_falla IS NOT DISTINCT FROM 'lider' AND q.id IS NOT NULL
                AND ot.pasada_al_jefe_en IS NULL AND ot.estado <> 'cancelada') AS por_recibir,
              ${firmada(FIRMA_LIDER, "$2::uuid")} AS firme,
              ${firmada(FIRMA_CONDUCTOR, "c.usuario_id")} AS conductor_firmo,
              (ot.estado = 'completada' AND ot.requiere_liberacion AND ot.liberada_en IS NULL
                AND (NOT ot.requiere_conformidad OR ot.conformidad_en IS NOT NULL)) AS por_liberar
         FROM ordenes_trabajo ot
         ${u.join}
         LEFT JOIN checklists c ON c.tenant_id = ot.tenant_id AND c.id = ot.checklist_id
         LEFT JOIN usuarios q ON q.tenant_id = c.tenant_id AND q.id = c.usuario_id
        WHERE ot.tenant_id = $1${suyo}
     ) o
     WHERE o.por_recibir OR o.por_liberar
     ORDER BY o.por_liberar DESC, (o.firme AND NOT o.conductor_firmo), o.id
     LIMIT ${MAXIMO}`,
    params
  );
  return r.rows;
}

/** Las órdenes sin cerrar que nacieron de un checklist de esta persona y esperan su firma. */
export async function ordenesPorFirmar(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  conUnidades: boolean
): Promise<OrdenPendiente[]> {
  if (!(await recepcionDeFallas(client, tenantId))) return [];
  const u = unidad(conUnidades);
  const r = await client.query<OrdenPendiente>(
    `SELECT ot.id, ot.titulo, ${u.columna}, ot.activo_texto, ot.creado_en
       FROM ordenes_trabajo ot
       ${u.join}
       JOIN checklists c ON c.tenant_id = ot.tenant_id AND c.id = ot.checklist_id
      WHERE ot.tenant_id = $1 AND c.usuario_id = $2 AND ot.recepcion_falla IS NOT NULL
        AND ot.estado IN ('abierta', 'en_progreso')
        AND NOT ${firmada(FIRMA_CONDUCTOR, "c.usuario_id")}
      ORDER BY ot.id
      LIMIT ${MAXIMO}`,
    [tenantId, usuarioId]
  );
  return r.rows;
}
