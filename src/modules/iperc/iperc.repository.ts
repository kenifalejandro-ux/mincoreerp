/** src/modules/iperc/iperc.repository.ts */

import type { PoolClient } from "pg";
import type { Paginacion, CursorPaginacion } from "../../server/shared/utils/pagination";
import type {
  CrearIpercInput,
  CorregirTareaInput,
  CrearLineaBaseInput,
  QueSeMuestraInput,
  ReevaluarLineaBaseInput,
} from "../../server/schemas/iperc.schema";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { columnaVencido, condicionVencido } from "../../server/services/retencionRegistros.service";
import type { Visibilidad } from "../../server/services/soloLoSuyo.service";
import { llegoHaceMenosDe } from "../../server/shared/utils/llenadoSinSenal";
import { ROLES_DE_LIDER_SQL } from "../../server/shared/utils/rolesDeLider";
import { gruposAResponder, type OtrosTextos, type Verificacion } from "./formatoSic013";
import { VERSION_DE_LA_MATRIZ } from "./matrizRiesgo";
import { calcularEvaluacion, type Evaluacion5x5 } from "./matrizRiesgo";
import type { Salida } from "./salida";

/** Las columnas de la evaluación del formato de la mina (5×5, inicial y residual). NULL = evaluación vieja (4×4). */
const EVAL = `prob_inicial, sev_inicial, ranking_inicial, banda_inicial,
         prob_residual, sev_residual, ranking_residual, banda_residual`;

interface FilaEstadoCambiado {
  id: number;
  estado: string;
  aprobado_por: string;
  aprobado_en: string;
  /** Quién lo redactó. Solo lo devuelve el IPERC (no la línea base): sirve
   *  para marcar la autoaprobación. */
  usuario_id?: string | null;
}

/** Resultado de cambiarEstado()/cambiarEstadoLineaBase(): distingue "no
 *  existe" de "existe pero ya no está en borrador" -- antes el UPDATE no
 *  filtraba por estado actual, así que dos aprobaciones/rechazos
 *  simultáneos (ej. dos supervisores en el mismo IPERC) se pisaban en
 *  silencio: los dos requests devolvían 200, y ganaba el que commiteó
 *  último sin que nadie se enterara del conflicto. */
export type ResultadoCambiarEstado =
  | { ok: true; fila: FilaEstadoCambiado }
  | { ok: false; motivo: "no_encontrado" }
  | { ok: false; motivo: "ya_procesado"; estadoActual: string };

/** Lo respondido, sin lo que no corresponde: si no lleva PETAR, el grupo PETAR no se guarda aunque venga. */
function verificacionParaGuardar(
  v: Verificacion | undefined,
  requierePetar: boolean | undefined
): string | null {
  if (!v) return null;
  const vigentes = new Set(gruposAResponder(requierePetar).map((g) => g.id as string));
  const limpia = Object.fromEntries(Object.entries(v).filter(([grupo]) => vigentes.has(grupo)));
  return JSON.stringify(limpia);
}

/** Los textos de «Otros:» que se guardan: solo los escritos y solo de los grupos que corresponden. */
function otrosParaGuardar(
  otros: OtrosTextos | undefined,
  requierePetar: boolean | undefined
): string | null {
  if (!otros) return null;
  const vigentes = new Set(gruposAResponder(requierePetar).map((g) => g.id as string));
  const limpios = Object.fromEntries(
    Object.entries(otros)
      .filter(([grupo, texto]) => vigentes.has(grupo) && texto.trim() !== "")
      .map(([grupo, texto]) => [grupo, texto.trim()])
  );
  return Object.keys(limpios).length > 0 ? JSON.stringify(limpios) : null;
}

/** La condición de «solo lo suyo»; agrega sus dos parámetros a `params`. */
function condicionDeVisibilidad(
  params: (string | number | string[] | number[] | null)[],
  visibilidad: Visibilidad
): string {
  params.push(visibilidad.usuarioIds);
  const personas = `$${params.length}::uuid[]`;
  params.push(visibilidad.equipoIds);
  const equipos = `$${params.length}::int[]`;
  return `(i.usuario_id = ANY(${personas}) OR i.equipo_id = ANY(${equipos}))`;
}

export const IpercRepository = {
  // Paginación por cursor (ver src/server/shared/utils/pagination.ts): la
  // otra tabla particionada además de checklists (migrations/0037).
  async findAll(
    client: PoolClient,
    tenantId: string,
    { pageSize, cursor }: CursorPaginacion,
    tipo?: string,
    visibilidad: Visibilidad | null = null
  ) {
    const params: (string | number | string[] | number[] | null)[] = [tenantId, cursor];
    let filtroTipo = "";
    if (tipo) {
      params.push(tipo);
      filtroTipo = ` AND i.tipo = $${params.length}`;
    }
    // «Solo lo suyo» del líder: lo que redactó él o su gente, o lo de sus unidades.
    if (visibilidad) filtroTipo += ` AND ${condicionDeVisibilidad(params, visibilidad)}`;
    params.push(pageSize + 1);

    const result = await client.query(
      `
      SELECT i.id, i.tipo, i.fecha, i.turno, i.area_frente, i.equipo_id, e.placa_codigo,
        i.linea_base_id, i.tarea_especifica,
        i.usuario_id, u.nombre AS usuario_nombre, i.estado,
        i.aprobado_por, ap.nombre AS aprobado_por_nombre, i.aprobado_en, i.creado_en, i.recibido_en,
        i.origen, i.iniciado_en, i.salida, i.salida_motivos, i.motivo_rechazo,
        (SELECT f.firmado_en FROM firmas_registros f
          WHERE f.tenant_id = i.tenant_id AND f.registro_tipo = 'iperc'
            AND f.registro_id = i.id::text AND f.usuario_id = i.usuario_id
          LIMIT 1) AS firmada_en,
        ${columnaVencido("i")}
      FROM ipercs i
      JOIN usuarios u ON u.id = i.usuario_id
      LEFT JOIN equipos e ON e.id = i.equipo_id
      LEFT JOIN usuarios ap ON ap.id = i.aprobado_por
      WHERE i.tenant_id = $1 AND ($2::int IS NULL OR i.id < $2)${filtroTipo}
      ORDER BY i.id DESC
      LIMIT $${params.length}
    `,
      params
    );
    return result.rows;
  },

  /** Los IPERC de un rango de días (día de Lima, ambos extremos), para el resumen en PDF. */
  async rango(
    client: PoolClient,
    tenantId: string,
    desde: string,
    hasta: string,
    visibilidad: Visibilidad | null = null,
    tipo?: "continuo" | "especifico"
  ) {
    const params: (string | number | string[] | number[] | null)[] = [tenantId, desde, hasta];
    const suyo = visibilidad ? ` AND ${condicionDeVisibilidad(params, visibilidad)}` : "";
    const deTipo = tipo ? ` AND i.tipo = $${params.push(tipo)}` : "";
    const r = await client.query(
      `SELECT i.id, i.usuario_id, i.tipo, i.fecha, i.turno, i.area_frente, e.placa_codigo,
              i.tarea_especifica, u.nombre AS usuario_nombre, i.estado, ap.nombre AS aprobado_por_nombre,
              i.aprobado_en, i.creado_en, i.recibido_en, i.salida, i.motivo_rechazo,
              EXISTS (SELECT 1 FROM firmas_registros f
                       WHERE f.tenant_id = i.tenant_id AND f.registro_tipo = 'iperc'
                         AND f.registro_id = i.id::text AND f.usuario_id = i.usuario_id) AS firmado,
              (SELECT count(*)::int FROM iperc_items x
                WHERE x.iperc_id = i.id AND x.tenant_id = i.tenant_id) AS peligros
         FROM ipercs i
         JOIN usuarios u ON u.id = i.usuario_id
         LEFT JOIN equipos e ON e.id = i.equipo_id
         LEFT JOIN usuarios ap ON ap.id = i.aprobado_por
        WHERE i.tenant_id = $1
          AND (i.creado_en AT TIME ZONE 'America/Lima')::date BETWEEN $2::date AND $3::date${suyo}${deTipo}
        ORDER BY i.creado_en
        LIMIT 1000`,
      params
    );
    return r.rows;
  },

  async findById(
    client: PoolClient,
    tenantId: string,
    id: number,
    visibilidad: Visibilidad | null = null
  ) {
    const params: (string | number | string[] | number[])[] = [id, tenantId];
    let suyo = "";
    if (visibilidad) {
      const condicion = condicionDeVisibilidad(params, visibilidad);
      // Quien debe firmarlo también lo abre (para ver qué firma y descargar el PDF), aunque no sea de su gente.
      let comoFirmante = "";
      if (visibilidad.yoId) {
        params.push(visibilidad.yoId);
        comoFirmante = ` OR EXISTS (SELECT 1 FROM iperc_firmantes fm
                          WHERE fm.tenant_id = i.tenant_id AND fm.iperc_id = i.id
                            AND fm.usuario_id = $${params.length}::uuid)`;
      }
      suyo = ` AND (${condicion}${comoFirmante})`;
    }
    const iperc = await client.query(
      `SELECT i.id, i.tipo, i.fecha, i.turno, i.area_frente, i.equipo_id, e.placa_codigo,
         i.linea_base_id, i.tarea_especifica,
         i.usuario_id, u.nombre AS usuario_nombre, i.estado,
         i.aprobado_por, ap.nombre AS aprobado_por_nombre, i.aprobado_en, i.creado_en, i.recibido_en,
         i.origen, i.iniciado_en,
         i.lugar, i.clasificacion, i.pets, i.requiere_petar, i.orden_trabajo, i.equipos_usados,
         i.herramientas_usadas, i.materiales_usados, i.verificacion, i.verificacion_otros,
         i.formato_version, COALESCE(i.linea_base_proceso, lb.proceso_actividad) AS linea_base_proceso,
         i.observacion_supervisor, i.medida_correctiva, i.salida, i.salida_motivos, i.motivo_rechazo,
         (SELECT f.firmado_en FROM firmas_registros f
          WHERE f.tenant_id = i.tenant_id AND f.registro_tipo = 'iperc'
            AND f.registro_id = i.id::text AND f.usuario_id = i.usuario_id
          LIMIT 1) AS firmada_en,
         ${columnaVencido("i")}
       FROM ipercs i
       JOIN usuarios u ON u.id = i.usuario_id
       LEFT JOIN equipos e ON e.id = i.equipo_id
       LEFT JOIN usuarios ap ON ap.id = i.aprobado_por
       LEFT JOIN iperc_lineas_base lb ON lb.id = i.linea_base_id AND lb.tenant_id = i.tenant_id
       WHERE i.id = $1 AND i.tenant_id = $2${suyo}`,
      params
    );
    if (iperc.rows.length === 0) return null;

    const items = await client.query(
      `SELECT id, linea_base_item_id, etapa_actividad, peligro, riesgo, probabilidad, severidad, nivel_riesgo, ${EVAL},
         medidas_control, comprendido
       FROM iperc_items
       WHERE iperc_id = $1 AND tenant_id = $2
       ORDER BY id ASC`,
      [id, tenantId]
    );

    return { ...iperc.rows[0], items: items.rows };
  },

  /** La firma de quien llenó el IPERC, para imprimirla en su renglón del formato. null si todavía no firmó. */
  async firmaDelAutor(client: PoolClient, tenantId: string, ipercId: number, usuarioId: string) {
    const r = await client.query<{
      metodo: "webauthn" | "dibujada";
      firmado_en: Date;
      firma_png: string | null;
    }>(
      `SELECT metodo, firmado_en, evidencia->>'firmaPng' AS firma_png
         FROM firmas_registros
        WHERE tenant_id = $1 AND registro_tipo = 'iperc' AND registro_id = $2 AND usuario_id = $3
        LIMIT 1`,
      [tenantId, String(ipercId), usuarioId]
    );
    return r.rows[0] ?? null;
  },

  /** Los compañeros a quienes se les puede pedir la firma: el personal de campo de la empresa, sin quien consulta. */
  async firmantesPosibles(client: PoolClient, tenantId: string, yoId: string) {
    const r = await client.query<{ id: string; nombre: string; rol: string }>(
      `SELECT id, nombre, rol FROM usuarios
        WHERE tenant_id = $1 AND activo AND id <> $2 AND rol IN ('conductor_mina', ${ROLES_DE_LIDER_SQL})
        ORDER BY nombre
        LIMIT 500`,
      [tenantId, yoId]
    );
    return r.rows;
  },

  /** A quiénes se les pidió la firma de este IPERC y si ya firmaron. */
  async firmantesDe(client: PoolClient, tenantId: string, ipercId: number) {
    const r = await client.query<{ usuario_id: string; nombre: string; firmada_en: Date | null }>(
      `SELECT fm.usuario_id, u.nombre,
              (SELECT f.firmado_en FROM firmas_registros f
                WHERE f.tenant_id = fm.tenant_id AND f.registro_tipo = 'iperc'
                  AND f.registro_id = fm.iperc_id::text AND f.usuario_id = fm.usuario_id
                LIMIT 1) AS firmada_en
         FROM iperc_firmantes fm JOIN usuarios u ON u.id = fm.usuario_id
        WHERE fm.tenant_id = $1 AND fm.iperc_id = $2
        ORDER BY fm.creado_en, u.nombre`,
      [tenantId, ipercId]
    );
    return r.rows;
  },

  /** Los que ya firmaron, con su firma, en el orden en que se pidió: es lo que se imprime en los renglones 2 a 20. */
  async firmantesParaPdf(client: PoolClient, tenantId: string, ipercId: number) {
    const r = await client.query<{
      usuario_id: string;
      nombre: string;
      metodo: "webauthn" | "dibujada";
      firmado_en: Date;
      firma_png: string | null;
    }>(
      `SELECT fm.usuario_id, u.nombre, f.metodo, f.firmado_en, f.evidencia->>'firmaPng' AS firma_png
         FROM iperc_firmantes fm
         JOIN usuarios u ON u.id = fm.usuario_id
         JOIN firmas_registros f ON f.tenant_id = fm.tenant_id AND f.registro_tipo = 'iperc'
                                AND f.registro_id = fm.iperc_id::text AND f.usuario_id = fm.usuario_id
        WHERE fm.tenant_id = $1 AND fm.iperc_id = $2
        ORDER BY fm.creado_en, u.nombre`,
      [tenantId, ipercId]
    );
    return r.rows;
  },

  /**
   * Deja la lista de firmantes como la pidió quien llenó el IPERC. Quien ya firmó no se quita (su firma queda en el
   * registro); los demás sí. Si alguno de los ids no es personal de campo activo de la empresa, no toca nada.
   */
  async guardarFirmantes(
    client: PoolClient,
    tenantId: string,
    ipercId: number,
    autorId: string | null,
    quienLoPide: string,
    ids: string[]
  ): Promise<{ ok: true } | { ok: false; invalidos: string[] }> {
    const unicos = [...new Set(ids)].filter((id) => id !== autorId);
    const validos = await client.query<{ id: string }>(
      `SELECT id FROM usuarios
        WHERE tenant_id = $1 AND activo AND id = ANY($2::uuid[])
          AND rol IN ('conductor_mina', ${ROLES_DE_LIDER_SQL})`,
      [tenantId, unicos]
    );
    const bien = new Set(validos.rows.map((v) => v.id));
    const invalidos = unicos.filter((id) => !bien.has(id));
    if (invalidos.length > 0) return { ok: false, invalidos };

    await client.query(
      `DELETE FROM iperc_firmantes fm
        WHERE fm.tenant_id = $1 AND fm.iperc_id = $2 AND NOT (fm.usuario_id = ANY($3::uuid[]))
          AND NOT EXISTS (SELECT 1 FROM firmas_registros f
                           WHERE f.tenant_id = fm.tenant_id AND f.registro_tipo = 'iperc'
                             AND f.registro_id = fm.iperc_id::text AND f.usuario_id = fm.usuario_id)`,
      [tenantId, ipercId, unicos]
    );
    await client.query(
      `INSERT INTO iperc_firmantes (tenant_id, iperc_id, usuario_id, agregado_por)
       SELECT $1, $2, x, $4 FROM unnest($3::uuid[]) AS x
       ON CONFLICT DO NOTHING`,
      [tenantId, ipercId, unicos, quienLoPide]
    );
    return { ok: true };
  },

  /** Los IPERC en borrador donde piden SU firma y todavía no firmó. */
  async porFirmar(client: PoolClient, tenantId: string, usuarioId: string) {
    const r = await client.query(
      `SELECT i.id, i.area_frente, i.creado_en, u.nombre AS autor_nombre
         FROM iperc_firmantes fm
         JOIN ipercs i ON i.id = fm.iperc_id AND i.tenant_id = fm.tenant_id
         JOIN usuarios u ON u.id = i.usuario_id
        WHERE fm.tenant_id = $1 AND fm.usuario_id = $2 AND i.estado = 'borrador'
          AND NOT EXISTS (SELECT 1 FROM firmas_registros f
                           WHERE f.tenant_id = fm.tenant_id AND f.registro_tipo = 'iperc'
                             AND f.registro_id = fm.iperc_id::text AND f.usuario_id = fm.usuario_id)
        ORDER BY i.creado_en DESC
        LIMIT 50`,
      [tenantId, usuarioId]
    );
    return r.rows;
  },

  async crear(
    client: PoolClient,
    tenantId: string,
    usuarioId: string,
    data: CrearIpercInput,
    /** Cuándo se llenó, si estuvo en la cola sin señal; null = ahora. */
    llenadoEn: Date | null = null
  ) {
    const iperc = await client.query(
      `INSERT INTO ipercs (tenant_id, tipo, area_frente, turno, equipo_id, linea_base_id, tarea_especifica, usuario_id,
         origen, iniciado_en, lugar, clasificacion, pets, requiere_petar, orden_trabajo, equipos_usados,
         herramientas_usadas, materiales_usados, verificacion, verificacion_otros, formato_version, linea_base_proceso,
         creado_en, recibido_en, fecha)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21,
         (SELECT proceso_actividad FROM iperc_lineas_base WHERE tenant_id = $1 AND id = $6),
         COALESCE($22::timestamptz, now()), CASE WHEN $22::timestamptz IS NOT NULL THEN now() END,
         COALESCE(($22::timestamptz AT TIME ZONE 'America/Lima')::date, CURRENT_DATE))
       RETURNING id, tipo, fecha, turno, area_frente, equipo_id, linea_base_id, tarea_especifica, usuario_id, estado,
         origen, lugar, clasificacion, pets, requiere_petar, orden_trabajo, equipos_usados, herramientas_usadas,
         materiales_usados, verificacion, verificacion_otros, formato_version, creado_en, recibido_en`,
      [
        tenantId,
        data.tipo,
        data.area_frente,
        data.turno ?? null,
        data.equipo_id ?? null,
        data.linea_base_id ?? null,
        data.tarea_especifica ?? null,
        usuarioId,
        data.origen,
        data.iniciado_en ?? null,
        data.lugar || null,
        data.clasificacion ?? null,
        data.pets || null,
        data.requiere_petar ?? null,
        data.orden_trabajo || null,
        data.equipos_usados || null,
        data.herramientas_usadas || null,
        data.materiales_usados || null,
        verificacionParaGuardar(data.verificacion, data.requiere_petar),
        otrosParaGuardar(data.verificacion_otros, data.requiere_petar),
        // Con qué hoja del formato se llenó: se reimprime con esa aunque la mina publique otra versión.
        VERSION_DE_LA_MATRIZ,
        llenadoEn,
      ]
    );
    const ipercId = iperc.rows[0].id;
    // ipercs está particionada por RANGE(creado_en) (migración 0037): la FK
    // de iperc_items es compuesta (iperc_id, iperc_creado_en) →
    // ipercs(id, creado_en). Ya vino gratis en el RETURNING de arriba.
    const ipercCreadoEn = iperc.rows[0].creado_en;

    const items = [];
    for (const item of data.items) {
      let { etapa_actividad, peligro, riesgo, medidas_control } = item;
      let evaluacion: Evaluacion5x5;

      // Si el ítem referencia un ítem de la línea base, se copian sus
      // campos desde el catálogo (mismo tenant) — nunca se confía en lo
      // que mande el cliente para esos campos, para que el registro
      // quede consistente con lo ya evaluado y aprobado.
      if (item.linea_base_item_id !== undefined) {
        const base = await client.query(
          `SELECT etapa_actividad, peligro, riesgo, medidas_control, prob_inicial, sev_inicial, prob_residual, sev_residual
           FROM iperc_linea_base_items WHERE id = $1 AND tenant_id = $2`,
          [item.linea_base_item_id, tenantId]
        );
        if (base.rows.length === 0) {
          throw new Error(`linea_base_item_id ${item.linea_base_item_id} no existe en este tenant`);
        }
        const fila = base.rows[0];
        // La evaluación vieja (4×4) no se convierte: esa línea base se re-evalúa antes de usarse.
        if (fila.prob_inicial === null) {
          throw new AppError(
            400,
            "La línea base está por re-evaluar con la matriz 5×5: pídele a SSOMA que la evalúe y la apruebe de nuevo"
          );
        }
        ({ etapa_actividad, peligro, riesgo, medidas_control } = fila);
        evaluacion = {
          prob_inicial: fila.prob_inicial,
          sev_inicial: fila.sev_inicial,
          prob_residual: fila.prob_residual,
          sev_residual: fila.sev_residual,
        };
      } else {
        evaluacion = {
          prob_inicial: item.prob_inicial!,
          sev_inicial: item.sev_inicial!,
          prob_residual: item.prob_residual!,
          sev_residual: item.sev_residual!,
        };
      }
      const e = calcularEvaluacion(evaluacion);

      const result = await client.query(
        `INSERT INTO iperc_items (tenant_id, iperc_id, iperc_creado_en, linea_base_item_id, etapa_actividad, peligro, riesgo,
           medidas_control, comprendido,
           prob_inicial, sev_inicial, ranking_inicial, banda_inicial,
           prob_residual, sev_residual, ranking_residual, banda_residual)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING id, linea_base_item_id, etapa_actividad, peligro, riesgo, medidas_control, comprendido, ${EVAL}`,
        [
          tenantId,
          ipercId,
          ipercCreadoEn,
          item.linea_base_item_id ?? null,
          etapa_actividad,
          peligro,
          riesgo,
          medidas_control,
          item.comprendido === true,
          e.prob_inicial,
          e.sev_inicial,
          e.ranking_inicial,
          e.banda_inicial,
          e.prob_residual,
          e.sev_residual,
          e.ranking_residual,
          e.banda_residual,
        ]
      );
      items.push(result.rows[0]);
    }

    return { ...iperc.rows[0], items };
  },

  /** Lo que resultó de las respuestas del conductor (ver salida.ts), con lo que se le dijo. */
  async guardarSalida(
    client: PoolClient,
    tenantId: string,
    id: number,
    salida: Salida,
    motivos: string[]
  ) {
    await client.query(
      `UPDATE ipercs SET salida = $3, salida_motivos = $4::text[] WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, salida, motivos]
    );
  },

  /**
   * Los IPERC de conductores de mina que no pueden empezar sin una respuesta: los que esperan confirmación y los que no
   * dejan salir. Ya firmados por quien los llenó (sin su firma no se deciden) y nunca los de quien consulta. Solo los del
   * último día, y no los que el conductor ya corrigió llenando otro de la misma tarea: el resto sigue en la lista de siempre.
   *
   * Con `todos` (el celular del líder, #778): además, los demás ya firmados que siguen sin aprobar, de la última semana.
   * Primero los que tienen a alguien esperando.
   */
  async porResponder(
    client: PoolClient,
    tenantId: string,
    yoId: string,
    visibilidad: Visibilidad | null,
    todos = false
  ) {
    const params: (string | number | string[] | number[] | null)[] = [tenantId, yoId];
    const suyo = visibilidad ? ` AND ${condicionDeVisibilidad(params, visibilidad)}` : "";
    const detenido = `COALESCE(i.salida IN ('espera', 'no_sale'), false)`;
    const r = await client.query(
      `SELECT i.id, i.area_frente, i.lugar, i.creado_en, i.recibido_en, u.nombre AS usuario_nombre, i.salida, i.salida_motivos
         FROM ipercs i JOIN usuarios u ON u.id = i.usuario_id
        WHERE i.tenant_id = $1 AND i.estado = 'borrador'
          AND ${todos ? llegoHaceMenosDe("i", "7 days") : `${detenido} AND ${llegoHaceMenosDe("i", "24 hours")}`}
          AND i.usuario_id <> $2${suyo}
          AND NOT (${detenido} AND EXISTS (
                SELECT 1 FROM ipercs n
                 WHERE n.tenant_id = i.tenant_id AND n.usuario_id = i.usuario_id
                   AND n.linea_base_id = i.linea_base_id AND n.id > i.id
                   AND n.creado_en < i.creado_en + interval '24 hours'))
          AND (i.origen <> 'celular' OR EXISTS (
                SELECT 1 FROM firmas_registros f
                 WHERE f.tenant_id = i.tenant_id AND f.registro_tipo = 'iperc'
                   AND f.registro_id = i.id::text AND f.usuario_id = i.usuario_id))
        ORDER BY ${detenido} DESC, i.creado_en
        LIMIT 50`,
      params
    );
    return r.rows;
  },

  // WHERE ... AND estado = 'borrador' a propósito: sin ese filtro, dos
  // aprobaciones/rechazos que llegan casi al mismo tiempo se pisan en
  // silencio (el segundo UPDATE gana, sin que nadie se entere). Si el
  // UPDATE no afecta ninguna fila, el segundo SELECT distingue "no
  // existe" de "ya lo procesó otro" -- ver ResultadoCambiarEstado.
  async cambiarEstado(
    client: PoolClient,
    tenantId: string,
    id: number,
    estado: "aprobado" | "rechazado",
    aprobadoPor: string,
    /** Lo que escribió quien aprueba (observación y medida) o quien rechaza (motivo); lo otro no se guarda. */
    escrito: { observacion?: string; medida_correctiva?: string; motivo?: string } = {}
  ): Promise<ResultadoCambiarEstado> {
    const aprobando = estado === "aprobado";
    const result = await client.query<FilaEstadoCambiado>(
      `UPDATE ipercs SET estado = $1, aprobado_por = $2, aprobado_en = now(),
              observacion_supervisor = $5, medida_correctiva = $6, motivo_rechazo = $7
       WHERE id = $3 AND tenant_id = $4 AND estado = 'borrador'
       -- usuario_id (quién lo redactó) viaja de vuelta para poder marcar la
       -- AUTOAPROBACIÓN: que el mismo que evaluó el riesgo sea el que lo
       -- aprueba no se bloquea --en una operación chica puede no haber otro--
       -- pero tiene que quedar dicho, que es de lo que se trata el control.
       RETURNING id, estado, aprobado_por, aprobado_en, usuario_id`,
      [
        estado,
        aprobadoPor,
        id,
        tenantId,
        (aprobando && escrito.observacion) || null,
        (aprobando && escrito.medida_correctiva) || null,
        (!aprobando && escrito.motivo) || null,
      ]
    );
    if (result.rows[0]) return { ok: true, fila: result.rows[0] };

    const actual = await client.query<{ estado: string }>(
      `SELECT estado FROM ipercs WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (actual.rows.length === 0) return { ok: false, motivo: "no_encontrado" };
    return { ok: false, motivo: "ya_procesado", estadoActual: actual.rows[0].estado };
  },

  /** Borrar un IPERC SOLO si sigue en borrador.
   *
   *  Un IPERC aprobado es el registro de que alguien evaluó el riesgo de una
   *  tarea y lo autorizó: es el documento que se presenta ante una
   *  fiscalización o después de un accidente. Hasta la 5ª auditoría un admin
   *  podía borrarlo con un DELETE real --la fila desaparecía-- y en la
   *  bitácora quedaba "se eliminó el IPERC #12", sin su contenido.
   *
   *  Devuelve la fila borrada (para que la auditoría guarde de QUÉ se trataba)
   *  o el motivo del rechazo. */
  async eliminar(
    client: PoolClient,
    tenantId: string,
    id: number
  ): Promise<
    | { ok: true; fila: Record<string, unknown> }
    | { ok: false; motivo: "no_encontrado" | "aprobado"; estadoActual?: string }
  > {
    const result = await client.query<Record<string, unknown>>(
      `DELETE FROM ipercs i WHERE i.id = $1 AND i.tenant_id = $2
          AND (i.estado = 'borrador' OR ${condicionVencido("i")})
       RETURNING id, tipo, area_frente, turno, equipo_id, linea_base_id, tarea_especifica,
                 usuario_id, estado, creado_en`,
      [id, tenantId]
    );
    if (result.rows[0]) {
      // Sin clave foránea (ipercs está particionada): la lista de firmantes se va con el IPERC.
      await client.query(`DELETE FROM iperc_firmantes WHERE tenant_id = $1 AND iperc_id = $2`, [
        tenantId,
        id,
      ]);
      return { ok: true, fila: result.rows[0] };
    }

    const actual = await client.query<{ estado: string }>(
      `SELECT estado FROM ipercs WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (actual.rows.length === 0) return { ok: false, motivo: "no_encontrado" };
    return { ok: false, motivo: "aprobado", estadoActual: actual.rows[0].estado };
  },

  // ── Línea Base ───────────────────────────────────────────────────────
  async findLineasBase(client: PoolClient, tenantId: string, { pageSize, offset }: Paginacion) {
    const result = await client.query(
      `
      SELECT id, proceso_actividad, area_frente, estado, aprobado_por, aprobado_en, creado_por, creado_en, usar_ultima,
        ocultos, perfiles,
        EXISTS (SELECT 1 FROM iperc_linea_base_items i
                 WHERE i.linea_base_id = iperc_lineas_base.id AND i.tenant_id = iperc_lineas_base.tenant_id
                   AND i.prob_inicial IS NULL) AS por_reevaluar,
        COUNT(*) OVER() AS total_count
      FROM iperc_lineas_base
      WHERE tenant_id = $1
      ORDER BY id DESC
      LIMIT $2 OFFSET $3
    `,
      [tenantId, pageSize, offset]
    );
    return result.rows;
  },

  /** Las líneas base aprobadas con sus peligros, en una sola lectura: es lo que el celular necesita para llenar (y se
   *  guarda para llenar sin señal). Con `perfil`, solo las que hace ese perfil (#832). */
  async lineasBaseParaLlenar(client: PoolClient, tenantId: string, perfil: string | null) {
    const bases = await client.query(
      `SELECT id, proceso_actividad, area_frente, usar_ultima, ocultos, ocultos_en, perfiles_en
         FROM iperc_lineas_base
        WHERE tenant_id = $1 AND estado = 'aprobado'
          AND ($2::text IS NULL OR cardinality(perfiles) = 0 OR $2 = ANY(perfiles))
          AND NOT EXISTS (SELECT 1 FROM iperc_linea_base_items x
                           WHERE x.linea_base_id = iperc_lineas_base.id AND x.tenant_id = iperc_lineas_base.tenant_id
                             AND x.prob_inicial IS NULL)
        ORDER BY lower(proceso_actividad), id`,
      [tenantId, perfil]
    );
    const items = await client.query(
      `SELECT i.id, i.linea_base_id, i.etapa_actividad, i.peligro, i.riesgo, i.medidas_control,
              i.prob_inicial, i.sev_inicial, i.ranking_inicial, i.banda_inicial,
              i.prob_residual, i.sev_residual, i.ranking_residual, i.banda_residual
         FROM iperc_linea_base_items i
         JOIN iperc_lineas_base b ON b.id = i.linea_base_id AND b.tenant_id = i.tenant_id
        WHERE i.tenant_id = $1 AND b.estado = 'aprobado'
        ORDER BY i.linea_base_id, i.id`,
      [tenantId]
    );
    return bases.rows.map((b) => ({
      ...b,
      items: items.rows
        .filter((i) => i.linea_base_id === b.id)
        .map(({ linea_base_id: _l, ...i }) => i),
    }));
  },

  async cambiarUsarUltima(client: PoolClient, tenantId: string, id: number, usar: boolean) {
    const r = await client.query<{ id: number; usar_ultima: boolean }>(
      `UPDATE iperc_lineas_base SET usar_ultima = $3 WHERE tenant_id = $1 AND id = $2
       RETURNING id, usar_ultima`,
      [tenantId, id, usar]
    );
    return r.rows[0] ?? null;
  },

  /** Corrige el nombre y el área de la tarea (#832). Los IPERC ya llenados conservan el nombre que tenían: los nuevos lo
   *  guardan al crearse, y a los de antes de la 0254 se les fija aquí. Devuelve también lo anterior, para la auditoría. */
  async corregirTarea(client: PoolClient, tenantId: string, id: number, data: CorregirTareaInput) {
    const previa = await client.query<{ proceso_actividad: string; area_frente: string | null }>(
      `SELECT proceso_actividad, area_frente FROM iperc_lineas_base WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [tenantId, id]
    );
    if (previa.rows.length === 0) return null;
    const antes = previa.rows[0];
    if (antes.proceso_actividad !== data.proceso_actividad) {
      await client.query(
        `UPDATE ipercs SET linea_base_proceso = $3
          WHERE tenant_id = $1 AND linea_base_id = $2 AND linea_base_proceso IS NULL`,
        [tenantId, id, antes.proceso_actividad]
      );
    }
    const r = await client.query<{
      id: number;
      proceso_actividad: string;
      area_frente: string | null;
    }>(
      `UPDATE iperc_lineas_base SET proceso_actividad = $3, area_frente = $4
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, proceso_actividad, area_frente`,
      [tenantId, id, data.proceso_actividad, data.area_frente || null]
    );
    return { antes, fila: r.rows[0] };
  },

  /** Guarda qué perfiles hacen la tarea (#832). `perfiles_en` solo se mueve si la lista cambió de verdad. */
  async cambiarQuienLaHace(client: PoolClient, tenantId: string, id: number, perfiles: string[]) {
    const r = await client.query<{ id: number; perfiles: string[] }>(
      `UPDATE iperc_lineas_base
          SET perfiles = $3::text[],
              perfiles_en = CASE WHEN perfiles IS DISTINCT FROM $3::text[] THEN now() ELSE perfiles_en END
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, perfiles`,
      [tenantId, id, perfiles]
    );
    return r.rows[0] ?? null;
  },

  async quienLaHace(client: PoolClient, tenantId: string, id: number) {
    const r = await client.query<{ perfiles: string[]; perfiles_en: Date | null }>(
      `SELECT perfiles, perfiles_en FROM iperc_lineas_base WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id]
    );
    return r.rows[0] ?? null;
  },

  /** Guarda qué no se le muestra a quien llena (#837). `ocultos_en` solo se mueve si la lista cambió de verdad. */
  async cambiarQueSeMuestra(
    client: PoolClient,
    tenantId: string,
    id: number,
    ocultos: QueSeMuestraInput["ocultos"]
  ) {
    // Un bloque que se muestra entero no se guarda: «todo» es siempre {}, venga de fábrica o elegido.
    const soloLoOculto = Object.fromEntries(
      Object.entries(ocultos).filter(([, o]) => o.length > 0)
    );
    const r = await client.query<{ id: number; ocultos: Partial<QueSeMuestraInput["ocultos"]> }>(
      `UPDATE iperc_lineas_base
          SET ocultos = $3::jsonb,
              ocultos_en = CASE WHEN ocultos IS DISTINCT FROM $3::jsonb THEN now() ELSE ocultos_en END
        WHERE tenant_id = $1 AND id = $2
        RETURNING id, ocultos`,
      [tenantId, id, JSON.stringify(soloLoOculto)]
    );
    return r.rows[0] ?? null;
  },

  /**
   * El último IPERC de la persona en cada tarea que permite reutilizarlo (#836). `sirve` es false si el último fue
   * rechazado: no se copia y no se salta a uno anterior. Si no lo dejaba salir sí se copia: la salida se calcula de nuevo.
   */
  async ultimosDeLaPersona(client: PoolClient, tenantId: string, usuarioId: string) {
    const r = await client.query(
      `SELECT DISTINCT ON (i.linea_base_id)
              i.linea_base_id, i.creado_en,
              (i.estado <> 'rechazado') AS sirve,
              i.lugar, i.clasificacion, i.pets, i.requiere_petar, i.orden_trabajo, i.equipos_usados,
              i.herramientas_usadas, i.materiales_usados, i.verificacion, i.verificacion_otros
         FROM ipercs i
         JOIN iperc_lineas_base b ON b.id = i.linea_base_id AND b.tenant_id = i.tenant_id
        WHERE i.tenant_id = $1 AND i.usuario_id = $2 AND b.estado = 'aprobado' AND b.usar_ultima
        ORDER BY i.linea_base_id, i.id DESC`,
      [tenantId, usuarioId]
    );
    return r.rows;
  },

  /** ¿La línea base está aprobada y cada ítem es suyo? El IPERC del celular no admite otra cosa. */
  async lineaBaseCoincide(
    client: PoolClient,
    tenantId: string,
    lineaBaseId: number,
    itemIds: number[]
  ) {
    const r = await client.query<{ item_id: number }>(
      `SELECT i.id AS item_id
         FROM iperc_linea_base_items i
         JOIN iperc_lineas_base b ON b.id = i.linea_base_id AND b.tenant_id = i.tenant_id
        WHERE i.tenant_id = $1 AND b.id = $2 AND b.estado = 'aprobado' AND i.id = ANY($3::int[])`,
      [tenantId, lineaBaseId, itemIds]
    );
    return new Set(itemIds).size === r.rows.length;
  },

  async findLineaBaseConItems(client: PoolClient, tenantId: string, id: number) {
    const lineaBase = await client.query(
      `SELECT id, proceso_actividad, area_frente, estado, aprobado_por, aprobado_en, creado_por, creado_en
       FROM iperc_lineas_base WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (lineaBase.rows.length === 0) return null;

    const items = await client.query(
      `SELECT id, etapa_actividad, peligro, riesgo, probabilidad, severidad, nivel_riesgo, ${EVAL}, medidas_control
       FROM iperc_linea_base_items
       WHERE linea_base_id = $1 AND tenant_id = $2
       ORDER BY id ASC`,
      [id, tenantId]
    );

    return { ...lineaBase.rows[0], items: items.rows };
  },

  async crearLineaBase(
    client: PoolClient,
    tenantId: string,
    creadoPor: string,
    data: CrearLineaBaseInput
  ) {
    const lineaBase = await client.query(
      `INSERT INTO iperc_lineas_base (tenant_id, proceso_actividad, area_frente, creado_por, perfiles)
       VALUES ($1, $2, $3, $4, $5::text[])
       RETURNING id, proceso_actividad, area_frente, estado, creado_por, creado_en, perfiles`,
      [tenantId, data.proceso_actividad, data.area_frente ?? null, creadoPor, data.perfiles]
    );
    const lineaBaseId = lineaBase.rows[0].id;

    const items = [];
    for (const item of data.items) {
      const e = calcularEvaluacion(item);
      const result = await client.query(
        `INSERT INTO iperc_linea_base_items (tenant_id, linea_base_id, etapa_actividad, peligro, riesgo, medidas_control,
           prob_inicial, sev_inicial, ranking_inicial, banda_inicial,
           prob_residual, sev_residual, ranking_residual, banda_residual)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id, etapa_actividad, peligro, riesgo, medidas_control, ${EVAL}`,
        [
          tenantId,
          lineaBaseId,
          item.etapa_actividad,
          item.peligro,
          item.riesgo,
          item.medidas_control,
          e.prob_inicial,
          e.sev_inicial,
          e.ranking_inicial,
          e.banda_inicial,
          e.prob_residual,
          e.sev_residual,
          e.ranking_residual,
          e.banda_residual,
        ]
      );
      items.push(result.rows[0]);
    }

    return { ...lineaBase.rows[0], items };
  },

  /** Re-evalúa TODOS los ítems de una línea base con la matriz 5×5 (la evaluación vieja 4×4 no se convierte sola).
   *  La línea base vuelve a «borrador»: lo que se aprobó con otra evaluación no queda aprobado con esta; SSOMA la
   *  aprueba de nuevo y recién entonces se ofrece para llenar. */
  async reevaluarLineaBase(
    client: PoolClient,
    tenantId: string,
    id: number,
    data: ReevaluarLineaBaseInput
  ): Promise<
    | { ok: true }
    | { ok: false; motivo: "no_encontrada" }
    | { ok: false; motivo: "items_no_coinciden" }
    | { ok: false; motivo: "ya_evaluada" }
  > {
    // Se toma la fila con bloqueo: dos re-evaluaciones a la vez no se pisan.
    const existe = await client.query<{ estado: string }>(
      `SELECT estado FROM iperc_lineas_base WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, tenantId]
    );
    if (existe.rows.length === 0) return { ok: false, motivo: "no_encontrada" };
    // Una línea base ya evaluada en 5×5 y aprobada o rechazada no se reabre desde aquí: es lo que respalda IPERC emitidos.
    // Solo se re-evalúa la que sigue en borrador o la que trae la evaluación vieja.
    const vieja = await client.query(
      `SELECT 1 FROM iperc_linea_base_items WHERE linea_base_id = $1 AND tenant_id = $2 AND prob_inicial IS NULL LIMIT 1`,
      [id, tenantId]
    );
    if (existe.rows[0].estado !== "borrador" && vieja.rows.length === 0) {
      return { ok: false, motivo: "ya_evaluada" };
    }

    const propios = await client.query<{ id: number }>(
      `SELECT id FROM iperc_linea_base_items WHERE linea_base_id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    const enviados = new Set(data.items.map((i) => i.id));
    if (
      enviados.size !== data.items.length ||
      enviados.size !== propios.rows.length ||
      !propios.rows.every((f) => enviados.has(f.id))
    ) {
      return { ok: false, motivo: "items_no_coinciden" };
    }

    for (const item of data.items) {
      const e = calcularEvaluacion(item);
      await client.query(
        `UPDATE iperc_linea_base_items
            SET prob_inicial = $3, sev_inicial = $4, ranking_inicial = $5, banda_inicial = $6,
                prob_residual = $7, sev_residual = $8, ranking_residual = $9, banda_residual = $10
          WHERE id = $1 AND tenant_id = $2`,
        [
          item.id,
          tenantId,
          e.prob_inicial,
          e.sev_inicial,
          e.ranking_inicial,
          e.banda_inicial,
          e.prob_residual,
          e.sev_residual,
          e.ranking_residual,
          e.banda_residual,
        ]
      );
    }
    await client.query(
      `UPDATE iperc_lineas_base SET estado = 'borrador', aprobado_por = NULL, aprobado_en = NULL
        WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    return { ok: true };
  },

  // Mismo motivo que cambiarEstado() de arriba -- ver ese comentario.
  async cambiarEstadoLineaBase(
    client: PoolClient,
    tenantId: string,
    id: number,
    estado: "aprobado" | "rechazado",
    aprobadoPor: string
  ): Promise<ResultadoCambiarEstado> {
    const result = await client.query<FilaEstadoCambiado>(
      `UPDATE iperc_lineas_base SET estado = $1, aprobado_por = $2, aprobado_en = now()
       WHERE id = $3 AND tenant_id = $4 AND estado = 'borrador'
       RETURNING id, estado, aprobado_por, aprobado_en`,
      [estado, aprobadoPor, id, tenantId]
    );
    if (result.rows[0]) return { ok: true, fila: result.rows[0] };

    const actual = await client.query<{ estado: string }>(
      `SELECT estado FROM iperc_lineas_base WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (actual.rows.length === 0) return { ok: false, motivo: "no_encontrado" };
    return { ok: false, motivo: "ya_procesado", estadoActual: actual.rows[0].estado };
  },

  /** Mismo criterio que `eliminar` para el IPERC: una línea base APROBADA es
   *  el catálogo de peligros con el que se evalúan las tareas, y los IPERC
   *  ya emitidos la referencian. Borrarla deja esos IPERC hablando de una
   *  línea base que no existe. Solo se borra la que sigue en borrador, y la
   *  fila borrada vuelve para que la auditoría guarde su contenido. */
  async eliminarLineaBase(
    client: PoolClient,
    tenantId: string,
    id: number
  ): Promise<
    | { ok: true; fila: Record<string, unknown> }
    | { ok: false; motivo: "no_encontrado" | "aprobado"; estadoActual?: string }
  > {
    const result = await client.query<Record<string, unknown>>(
      `DELETE FROM iperc_lineas_base
        WHERE id = $1 AND tenant_id = $2 AND estado = 'borrador'
        RETURNING *`,
      [id, tenantId]
    );
    if (result.rows[0]) return { ok: true, fila: result.rows[0] };

    const actual = await client.query<{ estado: string }>(
      `SELECT estado FROM iperc_lineas_base WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    if (actual.rows.length === 0) return { ok: false, motivo: "no_encontrado" };
    return { ok: false, motivo: "aprobado", estadoActual: actual.rows[0].estado };
  },
};
