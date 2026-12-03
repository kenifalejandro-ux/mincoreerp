/** src/modules/repuestos/repuestos.catalogo.ts
 *
 * Lo que otros módulos pueden LEER del catálogo de Almacén sin ser Almacén: buscar un repuesto y traer varios por su
 * código. Es del módulo dueño (Almacén) para que Órdenes de trabajo y Mantenimiento no tengan cada uno su copia.
 * Quien lo llama decide si la empresa tiene Almacén; aquí también se comprueba, y sin él no se lee nada.
 * Corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";

const MAX_CATALOGO = 20;

/** El texto escrito sin los comodines de LIKE: se busca lo que se escribió, no un patrón. */
const literal = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);
/** Sin tildes ni mayúsculas, como busca el resto del ERP. */
const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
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

export interface RepuestoDelCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  stock: number;
  precio: number;
}

/** Los repuestos con esos códigos (exactos, como están en el catálogo), por código. Sin Almacén o sin códigos, vacío. */
export async function repuestosPorCodigo(
  client: PoolClient,
  tenantId: string,
  codigos: string[]
): Promise<Map<string, RepuestoDelCatalogo>> {
  const unicos = [...new Set(codigos)];
  if (unicos.length === 0 || !(await empresaTieneModulo(client, tenantId, "repuestos"))) {
    return new Map();
  }
  const r = await client.query<RepuestoDelCatalogo>(
    `SELECT id::int AS id, codigo, nombre, stock, precio::float8 AS precio
       FROM repuestos WHERE tenant_id = $1 AND codigo = ANY($2::text[])`,
    [tenantId, unicos]
  );
  return new Map(r.rows.map((x) => [x.codigo, x]));
}
