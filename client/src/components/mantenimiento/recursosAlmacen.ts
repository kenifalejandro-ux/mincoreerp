// client/src/components/mantenimiento/recursosAlmacen.ts
//
// «Recursos conectados · Almacén» (M12): lo que le importa a Mantenimiento del Almacén, tal como lo pinta la
// pantalla. Sin React. Solo lectura: el stock, las entradas y las salidas se gestionan en el módulo Almacén.
// Los cálculos son del servidor (GET /mantenimiento/recursos/almacen); aquí solo se ordenan los textos.
//
// Autonomía: sin Órdenes de trabajo el servidor manda las cifras de las órdenes en `null` (no es cero) y
// la pantalla lo dice en vez de mostrar «0».
import type { EstadoDeLinea } from "./repuestosDeOrden";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export interface LineaDeAlmacen {
  id: number;
  orden_id: number;
  titulo: string;
  orden_estado: "abierta" | "en_progreso" | "completada";
  equipo_id: number | null;
  placa_codigo: string | null;
  activo_texto: string | null;
  descripcion: string;
  cantidad: number;
  estado: EstadoDeLinea;
}

export interface ItemDelKitDeAlmacen {
  codigo: string;
  /** null si el repuesto ya no está en el catálogo. */
  nombre: string | null;
  necesita: number;
  /** null si el repuesto ya no está en el catálogo. */
  hay: number | null;
  falta: boolean;
}

export interface ServicioDeAlmacen {
  equipo_id: number;
  placa_codigo: string;
  tipo: string;
  area: string | null;
  estado: "vencido" | "proximo";
  nivel: number;
  kit: ItemDelKitDeAlmacen[];
  /** Cuántos repuestos del kit no alcanzan. */
  faltan: number;
}

export interface RecursosDeAlmacen {
  con_ordenes: boolean;
  /** La regla «alerta_repuestos» de Configuración está encendida. */
  alerta_activa: boolean;
  cifras: {
    en_ordenes_abiertas: number | null;
    usados_sin_stock: number | null;
    servicios_sin_kit_completo: number;
  };
  lineas: LineaDeAlmacen[];
  total_lineas: number;
  servicios: ServicioDeAlmacen[];
  total_servicios: number;
}

export interface CifraDeAlmacen {
  id: "abiertas" | "sin_stock" | "sin_kit";
  etiqueta: string;
  /** null = no se puede calcular sin Órdenes de trabajo. */
  valor: number | null;
  nota: string;
  /** «alerta» solo si hay algo que revisar; un cero o un dato que falta no alarma. */
  tono: "alerta" | "normal";
}

/** Las tres cifras de arriba, en el orden de la maqueta. */
export function cifrasDeAlmacen(datos: RecursosDeAlmacen): CifraDeAlmacen[] {
  const { en_ordenes_abiertas: abiertas, usados_sin_stock: sinStock } = datos.cifras;
  return [
    {
      id: "abiertas",
      etiqueta: "En órdenes abiertas",
      valor: abiertas,
      nota: "Repuestos pedidos por las OT en curso",
      tono: "normal",
    },
    {
      id: "sin_stock",
      etiqueta: "Usados sin stock",
      valor: sinStock,
      nota: "Los revisa el almacén",
      tono: sinStock !== null && sinStock > 0 ? "alerta" : "normal",
    },
    {
      id: "sin_kit",
      etiqueta: "Servicios sin kit completo",
      valor: datos.cifras.servicios_sin_kit_completo,
      nota: "Preventivos próximos o vencidos",
      tono: datos.cifras.servicios_sin_kit_completo > 0 ? "alerta" : "normal",
    },
  ];
}

/** El número de una cifra o «—» si no se puede calcular. */
export const textoDeCifra = (valor: number | null) =>
  valor === null ? "—" : valor.toLocaleString("es-PE");

/** La unidad de una orden: la placa si la unidad está en el maestro, el texto libre si no. */
export const unidadDeLinea = (l: Pick<LineaDeAlmacen, "placa_codigo" | "activo_texto">) =>
  l.placa_codigo ?? l.activo_texto ?? "Sin unidad";

/** «Mostrando 200 de 340» cuando la lista llegó recortada; null si está completa. */
export const notaDeTope = (mostradas: number, total: number): string | null =>
  total > mostradas ? `Mostrando ${mostradas} de ${total}` : null;

/** Cómo se lee un repuesto del kit: «MP1-001 × 2» y, si no alcanza, cuánto hay. */
export function textoDelItem(i: ItemDelKitDeAlmacen): string {
  const base = `${i.codigo} × ${i.necesita}`;
  if (i.hay === null) return `${base} · no está en el catálogo`;
  return i.falta ? `${base} · hay ${i.hay}` : base;
}

export const textoDelServicio = (s: Pick<ServicioDeAlmacen, "estado" | "nivel">) =>
  `MP${s.nivel} · ${s.estado === "vencido" ? "vencido" : "próximo"}`;

/** El aviso de la parte de arriba cuando la alerta de Configuración está apagada; null si no hace falta. */
export const avisoDeAlerta = (datos: RecursosDeAlmacen): string | null =>
  datos.alerta_activa
    ? null
    : "La alerta de falta de repuestos está apagada en Configuración. Aquí se sigue viendo el kit contra el stock de hoy.";

const NOVEDAD = "mantenimiento-almacen-2026-12";
export const almacenEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarAlmacenVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

/** Pide al App que abra el módulo Almacén del ERP (el aviso interno de cambio de pestaña es el mismo de los demás
 *  enlaces entre paneles). El stock y los movimientos se trabajan allí. */
export function irAAlmacen(): void {
  window.dispatchEvent(new CustomEvent("mincore:ir-a-pestana", { detail: "repuestos" }));
}
