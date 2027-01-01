/** src/modules/fatiga/fatiga.service.ts
 *
 * Fatiga y somnolencia (#731, entrega A): el conductor (o el líder) llena el test antes de conducir; el servidor
 * calcula si está apto, si no conduce o si pasa por evaluación médica. «Solo lo suyo» sigue las mismas reglas que los
 * checklists (soloLoSuyo.service): el conductor ve lo suyo, el líder lo de su gente, SSOMA y el administrador todo.
 */
import type { PoolClient } from "pg";

import type { CrearFatigaInput } from "../../server/schemas/fatiga.schema";
import {
  columnasDeFirmas,
  condicionLeTocaA,
  condicionSinRevision,
} from "../../server/services/revisionFatiga.service";
import type { Visibilidad } from "../../server/services/soloLoSuyo.service";
import { avisoDeUnidad } from "../../server/services/unidadAsignada.service";
import { idempotentInsert } from "../../server/shared/utils/idempotentInsert";
import type { CursorPaginacion } from "../../server/shared/utils/pagination";
import { resultadoDeFatiga, type ResultadoDeFatiga } from "./fatiga.formato";

const unidadDe = (conUnidades: boolean) =>
  conUnidades
    ? { columna: "e.placa_codigo", join: "LEFT JOIN equipos e ON e.id = r.equipo_id" }
    : { columna: "NULL::text AS placa_codigo", join: "" };

const COLUMNAS = (conUnidades: boolean) => `
  r.id, r.usuario_id, u.nombre AS usuario_nombre, r.equipo_id, ${unidadDe(conUnidades).columna},
  r.activo_texto, r.formato, r.licencia, r.respuestas, r.resultado, r.creado_en, r.recibido_en, r.aviso_registro,
  ${columnasDeFirmas("r", "u")}`;

export interface FiltrosDeFatiga {
  resultado?: ResultadoDeFatiga | "alerta";
  soloSinRevision?: boolean;
  /** Lo que le toca firmar a esta persona: un líder (a sus conductores) o SSOMA (a los líderes). */
  porFirmarDe?: { quien: "lider" | "ssoma"; usuarioId: string };
  desde?: string;
  hasta?: string;
  usuarioId?: string;
}

export const FatigaService = {
  /** Idempotente por `cliente_uuid`: el reintento de un envío cuya respuesta se perdió no duplica. */
  crear(
    client: PoolClient,
    tenantId: string,
    usuarioId: string,
    data: CrearFatigaInput,
    conUnidades = true,
    /** Cuándo se llenó, si estuvo en la cola sin señal (ver llenadoSinSenal.ts). */
    llenadoEn: Date | null = null
  ) {
    return idempotentInsert({
      client,
      tenantId,
      modulo: "fatiga",
      clienteUuid: data.cliente_uuid,
      insertar: async () => {
        const respuestas = data.respuestas.map((r) => ({
          respuesta: r.respuesta,
          detalle: r.detalle?.trim() || null,
        }));
        // Solo con maestro de unidades: sin él el activo es texto libre y no hay nada contra qué comparar.
        const aviso = conUnidades
          ? await avisoDeUnidad(client, tenantId, usuarioId, {
              equipoId: data.equipo_id,
              activoTexto: data.activo_texto,
              motivo: data.unidad_motivo,
            })
          : null;
        const r = await client.query<{ id: number }>(
          `INSERT INTO fatiga_registros
             (tenant_id, usuario_id, equipo_id, activo_texto, licencia, respuestas, resultado, aviso_registro,
              creado_en, recibido_en)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             COALESCE($9::timestamptz, now()), CASE WHEN $9::timestamptz IS NOT NULL THEN now() END)
           RETURNING id`,
          [
            tenantId,
            usuarioId,
            data.equipo_id ?? null,
            data.activo_texto?.trim() || null,
            data.licencia,
            JSON.stringify(respuestas),
            resultadoDeFatiga(respuestas),
            aviso,
            llenadoEn,
          ]
        );
        const fila = await FatigaService.porId(client, tenantId, r.rows[0].id, conUnidades);
        return { id: r.rows[0].id, fila: fila! };
      },
      recuperar: (filaId) => FatigaService.porId(client, tenantId, filaId, conUnidades),
    });
  },

  async lista(
    client: PoolClient,
    tenantId: string,
    { pageSize, cursor }: CursorPaginacion,
    conUnidades: boolean,
    filtros: FiltrosDeFatiga,
    visibilidad: Visibilidad | null
  ) {
    const params: (string | number | string[] | number[] | null)[] = [tenantId, cursor];
    let donde = "";
    if (filtros.resultado === "alerta") {
      donde += ` AND r.resultado <> 'apto'`;
    } else if (filtros.resultado) {
      params.push(filtros.resultado);
      donde += ` AND r.resultado = $${params.length}`;
    }
    if (filtros.soloSinRevision) donde += ` AND ${condicionSinRevision("r", "u")}`;
    if (filtros.porFirmarDe) {
      params.push(filtros.porFirmarDe.usuarioId);
      donde += ` AND ${condicionLeTocaA(filtros.porFirmarDe.quien, `$${params.length}`)}`;
    }
    for (const [valor, comparacion] of [
      [filtros.desde, ">="],
      [filtros.hasta, "<="],
    ] as const) {
      if (!valor) continue;
      params.push(valor);
      donde += ` AND (r.creado_en AT TIME ZONE 'America/Lima')::date ${comparacion} $${params.length}::date`;
    }
    if (filtros.usuarioId) {
      params.push(filtros.usuarioId);
      donde += ` AND r.usuario_id = $${params.length}::uuid`;
    }
    if (visibilidad) {
      params.push(visibilidad.usuarioIds, visibilidad.equipoIds);
      donde += ` AND (r.usuario_id = ANY($${params.length - 1}::uuid[]) OR r.equipo_id = ANY($${params.length}::int[]))`;
    }
    params.push(pageSize + 1);
    const r = await client.query(
      `SELECT ${COLUMNAS(conUnidades)}
         FROM fatiga_registros r
         JOIN usuarios u ON u.id = r.usuario_id
         ${unidadDe(conUnidades).join}
        WHERE r.tenant_id = $1 AND ($2::int IS NULL OR r.id < $2)${donde}
        ORDER BY r.id DESC
        LIMIT $${params.length}`,
      params
    );
    return r.rows;
  },

  /** Las personas que aparecen en las fatigas que se pueden ver, para el filtro de la lista. */
  async personas(client: PoolClient, tenantId: string, visibilidad: Visibilidad | null) {
    const params: (string | string[] | number[])[] = [tenantId];
    let suyo = "";
    if (visibilidad) {
      params.push(visibilidad.usuarioIds, visibilidad.equipoIds);
      suyo = ` AND (r.usuario_id = ANY($2::uuid[]) OR r.equipo_id = ANY($3::int[]))`;
    }
    const r = await client.query<{ id: string; nombre: string }>(
      `SELECT u.id, u.nombre FROM usuarios u
        WHERE EXISTS (SELECT 1 FROM fatiga_registros r
                       WHERE r.tenant_id = $1 AND r.usuario_id = u.id${suyo})
        ORDER BY lower(u.nombre), u.id`,
      params
    );
    return r.rows;
  },

  async porId(
    client: PoolClient,
    tenantId: string,
    id: number,
    conUnidades: boolean,
    visibilidad: Visibilidad | null = null
  ) {
    const params: (string | number | string[] | number[])[] = [tenantId, id];
    let suyo = "";
    if (visibilidad) {
      params.push(visibilidad.usuarioIds, visibilidad.equipoIds);
      suyo = ` AND (r.usuario_id = ANY($3::uuid[]) OR r.equipo_id = ANY($4::int[]))`;
    }
    const r = await client.query(
      `SELECT ${COLUMNAS(conUnidades)}
         FROM fatiga_registros r
         JOIN usuarios u ON u.id = r.usuario_id
         ${unidadDe(conUnidades).join}
        WHERE r.tenant_id = $1 AND r.id = $2${suyo}`,
      params
    );
    return r.rows[0] ?? null;
  },

  /** Los tests de un rango de fechas (día de Lima, ambos extremos), para el resumen en PDF. */
  async rango(
    client: PoolClient,
    tenantId: string,
    desde: string,
    hasta: string,
    conUnidades: boolean,
    visibilidad: Visibilidad | null
  ) {
    const params: (string | string[] | number[])[] = [tenantId, desde, hasta];
    let suyo = "";
    if (visibilidad) {
      params.push(visibilidad.usuarioIds, visibilidad.equipoIds);
      suyo = ` AND (r.usuario_id = ANY($4::uuid[]) OR r.equipo_id = ANY($5::int[]))`;
    }
    const r = await client.query(
      `SELECT ${COLUMNAS(conUnidades)}
         FROM fatiga_registros r
         JOIN usuarios u ON u.id = r.usuario_id
         ${unidadDe(conUnidades).join}
        WHERE r.tenant_id = $1
          AND (r.creado_en AT TIME ZONE 'America/Lima')::date BETWEEN $2::date AND $3::date${suyo}
        ORDER BY r.creado_en
        LIMIT 1000`,
      params
    );
    return r.rows;
  },
};
