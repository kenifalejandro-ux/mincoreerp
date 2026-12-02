/** src/modules/ordenes_trabajo/ordenes_trabajo.repuestos.ts
 *
 * Los repuestos usados en una orden de trabajo (E5-11, primera entrega): anotar, quitar y listar las líneas, y buscar en
 * el catálogo de Almacén. Todavía no tocan el stock. La orden NO exige Almacén: sin él, solo texto libre. Lo que lee
 * del catálogo es opcional (`opcionales` en registry.ts) y se omite sin el módulo. Corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import type { AnotarRepuestoInput } from "../../server/schemas/ordenes_trabajo.schema";
import { logger } from "../../server/config/logger";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { huellaDeRegistro, idempotentInsert } from "../../server/shared/utils/idempotentInsert";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";

/** Tope de líneas por orden: una orden con más que esto no es una orden. */
export const MAX_LINEAS_POR_ORDEN = 100;
const MAX_CATALOGO = 20;

const COLUMNAS = `r.id::int AS id, r.orden_trabajo_id, r.repuesto_id, r.descripcion, r.cantidad,
  r.precio_unitario::float8 AS precio_unitario, r.estado, r.movimiento_id::int AS movimiento_id,
  r.creado_en, u.nombre AS anotado_por`;
const DESDE = `FROM orden_trabajo_repuestos r LEFT JOIN usuarios u ON u.id = r.creado_por`;

async function leerLinea(client: PoolClient, tenantId: string, id: number) {
  const r = await client.query(`SELECT ${COLUMNAS} ${DESDE} WHERE r.tenant_id = $1 AND r.id = $2`, [
    tenantId,
    id,
  ]);
  return r.rows[0] ?? null;
}

/** La orden bloqueada (dos personas anotando o cerrándola a la vez hacen cola) y su estado. */
async function bloquearOrden(client: PoolClient, tenantId: string, ordenId: number) {
  const r = await client.query<{ estado: string }>(
    `SELECT estado FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`,
    [tenantId, ordenId]
  );
  if (!r.rows[0]) throw new AppError(404, "Orden de trabajo no encontrada");
  return r.rows[0].estado;
}

function exigirAbierta(estado: string) {
  if (estado !== "abierta" && estado !== "en_progreso") {
    throw new AppError(409, "La orden ya está cerrada: sus repuestos no se cambian");
  }
}

/** Las líneas de una orden, en el orden en que se anotaron. `con_almacen`: la empresa puede elegir del catálogo. */
export async function repuestosDeLaOrden(client: PoolClient, tenantId: string, ordenId: number) {
  const orden = await client.query(
    `SELECT 1 FROM ordenes_trabajo WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ordenId]
  );
  if (!orden.rows[0]) throw new AppError(404, "Orden de trabajo no encontrada");
  const lineas = await client.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE r.tenant_id = $1 AND r.orden_trabajo_id = $2 ORDER BY r.id`,
    [tenantId, ordenId]
  );
  return {
    con_almacen: await empresaTieneModulo(client, tenantId, "repuestos"),
    lineas: lineas.rows,
  };
}

/** Anota un repuesto en una orden abierta. Del catálogo exige Almacén y que el repuesto exista; en texto libre no
 *  exige nada. Un reintento con el mismo código no repite la línea. */
export async function anotarRepuesto(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  ordenId: number,
  data: AnotarRepuestoInput
) {
  return idempotentInsert({
    client,
    tenantId,
    modulo: "ordenes_trabajo",
    clienteUuid: data.cliente_uuid,
    // «Órdenes de trabajo» ya guarda claves sin huella (al crear una orden): un código de esas no es de aquí.
    huellaObligatoria: true,
    huella: huellaDeRegistro("ot_repuesto", {
      orden: ordenId,
      repuesto_id: data.repuesto_id,
      descripcion: data.descripcion,
      cantidad: data.cantidad,
    }),
    insertar: async () => {
      exigirAbierta(await bloquearOrden(client, tenantId, ordenId));
      const total = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM orden_trabajo_repuestos
          WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND estado <> 'anulado'`,
        [tenantId, ordenId]
      );
      if (total.rows[0].n >= MAX_LINEAS_POR_ORDEN) {
        throw new AppError(409, `Una orden admite hasta ${MAX_LINEAS_POR_ORDEN} repuestos`);
      }

      let descripcion = data.descripcion ?? "";
      if (data.repuesto_id !== undefined) {
        if (!(await empresaTieneModulo(client, tenantId, "repuestos"))) {
          throw new AppError(
            409,
            "Esta empresa no tiene Almacén: escribe el repuesto en texto libre"
          );
        }
        const repuesto = await client.query<{ codigo: string; nombre: string }>(
          `SELECT codigo, nombre FROM repuestos WHERE tenant_id = $1 AND id = $2`,
          [tenantId, data.repuesto_id]
        );
        if (!repuesto.rows[0]) throw new AppError(404, "El repuesto no existe en el catálogo");
        descripcion = `${repuesto.rows[0].codigo} · ${repuesto.rows[0].nombre}`.slice(0, 200);
      }

      const creada = await client.query<{ id: number }>(
        `INSERT INTO orden_trabajo_repuestos
           (tenant_id, orden_trabajo_id, repuesto_id, descripcion, cantidad, precio_unitario, estado, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id::int AS id`,
        [
          tenantId,
          ordenId,
          data.repuesto_id ?? null,
          descripcion,
          data.cantidad,
          data.precio_unitario ?? null,
          data.repuesto_id === undefined ? "texto_libre" : "anotado",
          usuarioId,
        ]
      );
      const id = creada.rows[0].id;
      return { id, fila: await leerLinea(client, tenantId, id) };
    },
    recuperar: (id) => leerLinea(client, tenantId, id),
  });
}

/** Quita una línea de una orden abierta. Una que ya movió el stock no se quita (queda su rastro). */
export async function quitarRepuesto(
  client: PoolClient,
  tenantId: string,
  ordenId: number,
  lineaId: number
) {
  exigirAbierta(await bloquearOrden(client, tenantId, ordenId));
  const r = await client.query<{ id: number; repuesto_id: number | null; cantidad: number }>(
    `DELETE FROM orden_trabajo_repuestos
      WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND id = $3
        AND estado IN ('anotado', 'texto_libre')
      RETURNING id::int AS id, repuesto_id, cantidad`,
    [tenantId, ordenId, lineaId]
  );
  if (r.rows[0]) return r.rows[0];
  const existe = await client.query(
    `SELECT 1 FROM orden_trabajo_repuestos WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND id = $3`,
    [tenantId, ordenId, lineaId]
  );
  if (existe.rows[0]) throw new AppError(409, "Ese repuesto ya salió del stock: no se quita");
  throw new AppError(404, "Ese repuesto no está en la orden");
}

/** El texto escrito sin los comodines de LIKE: se busca lo que se escribió, no un patrón. */
const literal = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);
/** Sin tildes ni mayúsculas, como busca el resto del ERP. */
const sinTildes = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
/** Lo mismo del lado de la base (sin la extensión unaccent, que no está en todas): las letras con tilde del español. */
const SQL_SIN_TILDES = (columna: string) =>
  `translate(lower(${columna}), 'áàäâéèëêíìïîóòöôúùüûñ', 'aaaaeeeeiiiioooouuuun')`;
/** Hasta cuántas palabras se usan para buscar. */
const MAX_PALABRAS = 6;

/** Busca en el catálogo de Almacén (hasta 20): cada palabra escrita tiene que estar en el código o en el nombre, en
 *  cualquier orden y sin importar tildes ni mayúsculas. Los que empiezan por lo escrito van primero. Sin Almacén no
 *  hay catálogo: `disponible` es false y no se lee nada. */
export async function buscarEnElCatalogo(client: PoolClient, tenantId: string, q: string) {
  if (!(await empresaTieneModulo(client, tenantId, "repuestos"))) {
    return { disponible: false, items: [] };
  }
  // Viene de la consulta de la petición: solo un texto se trabaja (un arreglo o un objeto no es una búsqueda).
  const escrito = typeof q === "string" ? q : "";
  const palabras = sinTildes(escrito).split(/\s+/).filter(Boolean).slice(0, MAX_PALABRAS);
  const texto = SQL_SIN_TILDES("codigo || ' ' || nombre");
  const params: unknown[] = [tenantId, `${literal(palabras[0] ?? "")}%`];
  const filtros = palabras.map((p) => {
    params.push(`%${literal(p)}%`);
    return `${texto} LIKE $${params.length}`;
  });
  const r = await client.query(
    `SELECT id::int AS id, codigo, nombre, stock, precio::float8 AS precio
       FROM repuestos
      WHERE tenant_id = $1 ${filtros.map((f) => `AND ${f}`).join(" ")}
      ORDER BY (${SQL_SIN_TILDES("nombre")} LIKE $2) DESC, nombre, id
      LIMIT ${MAX_CATALOGO}`,
    params
  );
  return { disponible: true, items: r.rows };
}

/** Lo que pasó con los repuestos al cerrar una orden. */
export interface ResumenDeRepuestos {
  /** Líneas que sacaron stock. */
  descontados: number;
  /** Líneas del catálogo que se usaron sin tener stock: quedan pendientes de conciliar (la orden se cerró igual). */
  sin_stock: number;
  /** Líneas de texto libre (no tocan el stock). */
  texto_libre: number;
  /** Líneas que quedaron sin precio (ni escrito ni en el catálogo). */
  sin_precio: number;
  /** Líneas anuladas por cancelar la orden. */
  anuladas: number;
  /** Algo falló al aplicar los repuestos: la orden se cerró igual y las líneas quedaron como estaban. */
  error: boolean;
  /** Los repuestos cuyo stock cambió, para avisar a las pantallas de Almacén. */
  tocados: number[];
}
const VACIO: ResumenDeRepuestos = {
  descontados: 0,
  sin_stock: 0,
  texto_libre: 0,
  sin_precio: 0,
  anuladas: 0,
  error: false,
  tocados: [],
};

/** Al CERRAR una orden:
 *  - cancelada: las líneas se anulan y no se toca el stock;
 *  - completada: cada línea del catálogo saca su cantidad del stock si hay (entera: sin stock suficiente no se saca
 *    nada); si no hay, o el repuesto ya no existe, queda «sin stock» y la orden se cierra igual. A cada línea se le
 *    fija el precio de ESE día: el escrito a mano manda (también un 0), si no el del catálogo, y un 0 del catálogo
 *    cuenta como «sin precio». Sin Almacén no se lee nada: lo del catálogo queda «sin stock».
 *  Corre en la MISMA transacción que el cierre y NO puede trabarlo: si algo falla, se deshace solo esto y se avisa.
 *  Los repuestos se recorren por orden de id: dos órdenes que se cierran a la vez con los mismos repuestos no se
 *  esperan en círculo. */
export async function cerrarRepuestosDeLaOrden(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  ordenId: number,
  estado: "completada" | "cancelada",
  cerradaEn: Date
): Promise<ResumenDeRepuestos> {
  await client.query("SAVEPOINT cierre_de_repuestos");
  try {
    const resumen = await aplicarCierre(client, tenantId, usuarioId, ordenId, estado, cerradaEn);
    await client.query("RELEASE SAVEPOINT cierre_de_repuestos");
    return resumen;
  } catch (err) {
    await client.query("ROLLBACK TO SAVEPOINT cierre_de_repuestos");
    logger.error(
      { err, tenantId, ordenId },
      "No se pudieron aplicar los repuestos al cerrar la orden"
    );
    return { ...VACIO, error: true };
  }
}

async function aplicarCierre(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  ordenId: number,
  estado: "completada" | "cancelada",
  cerradaEn: Date
): Promise<ResumenDeRepuestos> {
  if (estado === "cancelada") {
    const r = await client.query(
      `UPDATE orden_trabajo_repuestos SET estado = 'anulado'
        WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND estado IN ('anotado', 'texto_libre')`,
      [tenantId, ordenId]
    );
    return { ...VACIO, anuladas: r.rowCount ?? 0 };
  }

  const lineas = await client.query<{
    id: number;
    repuesto_id: number | null;
    cantidad: number;
    precio_unitario: string | null;
    estado: string;
  }>(
    `SELECT id::int AS id, repuesto_id, cantidad, precio_unitario, estado
       FROM orden_trabajo_repuestos
      WHERE tenant_id = $1 AND orden_trabajo_id = $2 AND estado IN ('anotado', 'texto_libre')
      ORDER BY repuesto_id NULLS LAST, id
      FOR UPDATE`,
    [tenantId, ordenId]
  );
  const conAlmacen = await empresaTieneModulo(client, tenantId, "repuestos");
  const resumen: ResumenDeRepuestos = { ...VACIO, tocados: [] };

  for (const l of lineas.rows) {
    const escrito = l.precio_unitario === null ? null : Number(l.precio_unitario);
    if (l.repuesto_id === null) {
      resumen.texto_libre++;
      if (escrito === null) resumen.sin_precio++;
      continue;
    }

    let nuevoEstado: "descontado" | "sin_stock" = "sin_stock";
    let movimientoId: number | null = null;
    let delCatalogo: number | null = null;
    if (conAlmacen) {
      const parte = await client.query<{ precio: string }>(
        `SELECT precio FROM repuestos WHERE tenant_id = $1 AND id = $2`,
        [tenantId, l.repuesto_id]
      );
      if (parte.rows[0]) {
        // 0 en el catálogo es «no tiene precio», no «gratis».
        delCatalogo = Number(parte.rows[0].precio) > 0 ? Number(parte.rows[0].precio) : null;
        const sale = await client.query(
          `UPDATE repuestos SET stock = stock - $3
            WHERE tenant_id = $1 AND id = $2 AND stock >= $3
            RETURNING id`,
          [tenantId, l.repuesto_id, l.cantidad]
        );
        if (sale.rows[0]) {
          const mov = await client.query<{ id: number }>(
            `INSERT INTO repuestos_movimientos
               (tenant_id, repuesto_id, tipo, cantidad, motivo, registrado_en, usuario_id, origen, metadata,
                estado, orden_trabajo_id)
             VALUES ($1, $2, 'salida', $3, $4, $5, $6, 'orden_trabajo', $7, 'aplicado', $8)
             RETURNING id::int AS id`,
            [
              tenantId,
              l.repuesto_id,
              l.cantidad,
              `Orden de trabajo #${ordenId}`,
              cerradaEn,
              usuarioId,
              JSON.stringify({ linea_id: l.id }),
              ordenId,
            ]
          );
          nuevoEstado = "descontado";
          movimientoId = mov.rows[0].id;
          resumen.tocados.push(l.repuesto_id);
        }
      }
    }

    const precio = escrito ?? delCatalogo;
    await client.query(
      `UPDATE orden_trabajo_repuestos
          SET estado = $3, movimiento_id = $4, precio_unitario = $5
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, l.id, nuevoEstado, movimientoId, precio]
    );
    resumen[nuevoEstado === "descontado" ? "descontados" : "sin_stock"]++;
    if (precio === null) resumen.sin_precio++;
  }
  return resumen;
}
