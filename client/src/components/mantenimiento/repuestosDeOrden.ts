// client/src/components/mantenimiento/repuestosDeOrden.ts
//
// Los repuestos de una orden de trabajo (E5-11) tal como los pinta la pantalla: tipos, textos, costos y el formulario
// de «Agregar repuesto». Sin React. Los límites son espejo de ordenes_trabajo.schema.ts; el servidor sigue siendo la
// barrera real. Los precios se suman en centavos enteros: el mismo total en pantalla y en el servidor.
import { lecturaEscrita as numeroEscrito } from "./serviciosFormulario";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export type EstadoDeLinea = "anotado" | "texto_libre" | "descontado" | "sin_stock" | "anulado";

export interface LineaDeRepuesto {
  id: number;
  orden_trabajo_id: number;
  /** null si es texto libre. */
  repuesto_id: number | null;
  descripcion: string;
  cantidad: number;
  /** null = sin precio todavía. */
  precio_unitario: number | null;
  estado: EstadoDeLinea;
  movimiento_id: number | null;
  creado_en: string;
  anotado_por: string | null;
}

export interface RepuestosDeLaOrden {
  /** La empresa tiene Almacén: se puede elegir del catálogo. */
  con_almacen: boolean;
  lineas: LineaDeRepuesto[];
}

export interface ItemDelCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  stock: number;
  precio: number;
}

export interface ResultadoDelCatalogo {
  disponible: boolean;
  items: ItemDelCatalogo[];
}

/** Lo que pasó con los repuestos al cerrar la orden (viene en la respuesta del cambio de estado). */
export interface ResumenDeRepuestos {
  descontados: number;
  sin_stock: number;
  texto_libre: number;
  sin_precio: number;
  anuladas: number;
  error: boolean;
}

export const ESTADO_DE_LINEA: Record<EstadoDeLinea, { texto: string; clase: string }> = {
  anotado: { texto: "Por descontar", clase: "bg-blue-50 text-blue-700" },
  texto_libre: { texto: "Texto libre", clase: "bg-slate-100 text-slate-600" },
  descontado: { texto: "Descontado", clase: "bg-emerald-100 text-emerald-700" },
  sin_stock: { texto: "Usado sin stock", clase: "bg-amber-100 text-amber-800" },
  anulado: { texto: "Anulado", clase: "bg-slate-100 text-slate-500" },
};

/** Los que todavía se pueden quitar: los que ya movieron el stock dejan su rastro. */
export const sePuedeQuitar = (l: Pick<LineaDeRepuesto, "estado">) =>
  l.estado === "anotado" || l.estado === "texto_libre";

const centavos = (n: number) => Math.round(n * 100);

export const soles = (n: number) =>
  `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Precio por cantidad, en centavos enteros; null si la línea no tiene precio. */
export const subtotalDe = (l: Pick<LineaDeRepuesto, "precio_unitario" | "cantidad">) =>
  l.precio_unitario === null ? null : (centavos(l.precio_unitario) * l.cantidad) / 100;

export interface CostoDeLaOrden {
  total: number;
  conPrecio: number;
  sinPrecio: number;
}

/** Lo que cuestan los repuestos de la orden. Las líneas anuladas no cuentan. */
export function costoDeLaOrden(
  lineas: Pick<LineaDeRepuesto, "precio_unitario" | "cantidad" | "estado">[]
): CostoDeLaOrden {
  let cents = 0;
  let conPrecio = 0;
  let sinPrecio = 0;
  for (const l of lineas) {
    if (l.estado === "anulado") continue;
    if (l.precio_unitario === null) sinPrecio++;
    else {
      conPrecio++;
      cents += centavos(l.precio_unitario) * l.cantidad;
    }
  }
  return { total: cents / 100, conPrecio, sinPrecio };
}

/** «Costo de repuestos: S/ 1,240.00» si todos tienen precio; «Costo parcial: S/ 800.00 (2 sin precio)» si falta
 *  alguno; null si ninguno lo tiene (un total en cero parecería gratis). */
export function textoDelCosto(c: CostoDeLaOrden) {
  if (c.conPrecio === 0) return null;
  if (c.sinPrecio === 0) return `Costo de repuestos: ${soles(c.total)}`;
  return `Costo parcial: ${soles(c.total)} (${c.sinPrecio} sin precio)`;
}

const unidades = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** El aviso después de cerrar una orden: qué pasó con los repuestos. null si no hubo nada que contar. */
export function textoDelCierre(r: ResumenDeRepuestos | null) {
  if (!r) return null;
  if (r.error) {
    return "La orden se cerró, pero no se pudo aplicar el stock de sus repuestos. Revísalos antes de seguir.";
  }
  const partes: string[] = [];
  if (r.descontados > 0) {
    partes.push(`Se descontó del stock ${unidades(r.descontados, "repuesto", "repuestos")}.`);
  }
  if (r.sin_stock > 0) {
    partes.push(
      `${unidades(r.sin_stock, "se usó", "se usaron")} sin stock disponible: queda pendiente de conciliar con el almacén.`
    );
  }
  if (r.anuladas > 0) partes.push(`Se anularon ${unidades(r.anuladas, "repuesto", "repuestos")}.`);
  return partes.length > 0 ? partes.join(" ") : null;
}

export interface FormularioDeRepuesto {
  modo: "catalogo" | "libre";
  /** El repuesto elegido del catálogo (id como texto); vacío = ninguno. */
  repuestoId: string;
  descripcion: string;
  cantidad: string;
  /** Vacío = sin precio (se usa el del catálogo al cerrar, si lo tiene). */
  precio: string;
}

export const formularioDeRepuesto = (conAlmacen: boolean): FormularioDeRepuesto => ({
  modo: conAlmacen ? "catalogo" : "libre",
  repuestoId: "",
  descripcion: "",
  cantidad: "1",
  precio: "",
});

const CANTIDAD_MAXIMA = 100_000;
const PRECIO_MAXIMO = 9_999_999.99;

/** El primer problema que impide anotar, o null. */
export function problemaDelRepuesto(f: FormularioDeRepuesto): string | null {
  if (f.modo === "catalogo" && f.repuestoId === "") return "Elige un repuesto del catálogo.";
  if (f.modo === "libre") {
    const d = f.descripcion.trim();
    if (d === "") return "Escribe qué repuesto es.";
    if (d.length > 200) return "El nombre del repuesto pasa de 200 letras.";
  }
  const cantidad = /^\d{1,6}$/.test(f.cantidad.trim()) ? Number(f.cantidad) : NaN;
  if (!(cantidad >= 1 && cantidad <= CANTIDAD_MAXIMA)) {
    return "La cantidad es un número entero de 1 a 100,000.";
  }
  if (f.precio.trim() !== "") {
    if (f.precio.trim().startsWith("-")) return "El precio no puede ser negativo.";
    const precio = numeroEscrito(f.precio);
    if (precio === null)
      return "Escribe el precio así: 12.50 o 1,250.50 (los decimales van con punto).";
    if (precio > PRECIO_MAXIMO) return "El precio es demasiado grande.";
  }
  return null;
}

/** Lo que se envía. `cliente_uuid` lo fija quien abre el formulario, para que un reenvío no repita la línea. */
export function cuerpoDelRepuesto(clienteUuid: string, f: FormularioDeRepuesto) {
  const precio = f.precio.trim() === "" ? null : numeroEscrito(f.precio);
  return {
    cliente_uuid: clienteUuid,
    cantidad: Number(f.cantidad),
    ...(f.modo === "catalogo"
      ? { repuesto_id: Number(f.repuestoId) }
      : { descripcion: f.descripcion.trim() }),
    ...(precio === null ? {} : { precio_unitario: precio }),
  };
}

const NOVEDAD = "ordenes-repuestos-2026-12";
export const repuestosEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarRepuestosVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
