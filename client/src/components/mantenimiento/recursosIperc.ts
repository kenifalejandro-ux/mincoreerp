// client/src/components/mantenimiento/recursosIperc.ts
//
// «Recursos conectados · Seguridad · IPERC» (M12): cómo está la autorización de seguridad de las órdenes de
// trabajo, tal como la pinta la pantalla. Sin React. Solo lectura: el IPERC se llena, se firma y se autoriza en su
// módulo. Los cálculos son del servidor (GET /mantenimiento/recursos/iperc); aquí solo se ordenan los textos.
//
// Autonomía: sin Órdenes de trabajo el servidor manda las cifras en `null` (no es cero) y la pantalla lo dice.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export type EstadoDelIperc = "autorizado" | "pendiente" | "sin_autorizacion";

export interface OrdenConIperc {
  id: number;
  titulo: string;
  orden_estado: "abierta" | "en_progreso" | "completada";
  equipo_id: number | null;
  placa_codigo: string | null;
  activo_texto: string | null;
  /** Solo el nombre de quien la lleva; null si no tiene mecánico. */
  mecanico: string | null;
  iperc_id: number | null;
  iperc_estado: "borrador" | "aprobado" | "rechazado" | null;
  estado: EstadoDelIperc;
}

export interface CifrasDeIperc {
  autorizados: number | null;
  pendientes: number | null;
  sin_autorizacion: number | null;
}

export interface RecursosDeIperc {
  con_ordenes: boolean;
  /** La regla «no se inicia sin IPERC autorizado» de Configuración. */
  regla_bloquea: boolean;
  /** Cuántos días atrás cuentan las órdenes ya terminadas. */
  ventana_dias: number;
  cifras: CifrasDeIperc;
  ordenes: OrdenConIperc[];
  total_ordenes: number;
}

/** Lo que lleva la insignia del menú: las mismas cifras, sin la lista. */
export interface ResumenDeIperc {
  con_ordenes: boolean;
  cifras: CifrasDeIperc;
}

export interface CifraDeIperc {
  id: EstadoDelIperc;
  etiqueta: string;
  /** null = no se puede calcular sin Órdenes de trabajo. */
  valor: number | null;
  nota: string;
  tono: "bueno" | "alerta" | "grave" | "normal";
}

/** Las tres cifras de arriba, en el orden de la maqueta. Un dato que falta o un cero no alarman. */
export function cifrasDeIperc(
  datos: Pick<RecursosDeIperc, "cifras" | "regla_bloquea">
): CifraDeIperc[] {
  const { autorizados, pendientes, sin_autorizacion: sin } = datos.cifras;
  return [
    {
      id: "autorizado",
      etiqueta: "Autorizados",
      valor: autorizados,
      nota: "Pueden trabajar",
      tono: autorizados !== null && autorizados > 0 ? "bueno" : "normal",
    },
    {
      id: "pendiente",
      etiqueta: "Pendientes",
      valor: pendientes,
      nota: datos.regla_bloquea ? "No pueden iniciar" : "Se recomienda llenarlo",
      tono:
        pendientes !== null && pendientes > 0
          ? datos.regla_bloquea
            ? "grave"
            : "alerta"
          : "normal",
    },
    {
      id: "sin_autorizacion",
      etiqueta: "Sin autorización",
      valor: sin,
      nota: "Se inició sin señal; queda por autorizar",
      tono: sin !== null && sin > 0 ? "alerta" : "normal",
    },
  ];
}

/** El número de una cifra o «—» si no se puede calcular. */
export const textoDeCifra = (valor: number | null) =>
  valor === null ? "—" : valor.toLocaleString("es-PE");

/** El texto y el color del estado de una orden. */
export function estadoDeOrden(
  o: Pick<OrdenConIperc, "estado" | "orden_estado">,
  reglaBloquea: boolean
): { texto: string; clase: string } {
  if (o.estado === "autorizado")
    return { texto: "Autorizado", clase: "bg-emerald-100 text-emerald-700" };
  if (o.estado === "sin_autorizacion") {
    return {
      texto:
        o.orden_estado === "completada"
          ? "Terminada sin autorización"
          : "Iniciada sin autorización",
      clase: "bg-amber-100 text-amber-800",
    };
  }
  return reglaBloquea
    ? { texto: "Pendiente: bloquea el inicio", clase: "bg-red-100 text-red-700" }
    : { texto: "Pendiente: solo recomendado", clase: "bg-slate-100 text-slate-600" };
}

/** «IPERC #12 · borrador» si la orden tiene uno enlazado; null si no. */
export const detalleDelIperc = (
  o: Pick<OrdenConIperc, "iperc_id" | "iperc_estado">
): string | null =>
  o.iperc_id === null
    ? null
    : `IPERC #${o.iperc_id}${o.iperc_estado ? ` · ${o.iperc_estado}` : ""}`;

export const unidadDeOrden = (o: Pick<OrdenConIperc, "placa_codigo" | "activo_texto">) =>
  o.placa_codigo ?? o.activo_texto ?? "Sin unidad";

/** La regla de Configuración, dicha en una frase para el encabezado de la tabla. */
export const textoDeLaRegla = (reglaBloquea: boolean) =>
  reglaBloquea
    ? "Regla: no se inicia sin IPERC autorizado"
    : "Regla apagada: el IPERC es recomendado";

/** «Mostrando 200 de 340» cuando la lista llegó recortada; null si está completa. */
export const notaDeTope = (mostradas: number, total: number): string | null =>
  total > mostradas ? `Mostrando ${mostradas} de ${total}` : null;

/** El número de la insignia del menú: las órdenes que se iniciaron sin IPERC autorizado. null si no hay nada que
 *  decir (cero, o sin Órdenes de trabajo). */
export const insigniaDeIperc = (resumen: ResumenDeIperc | null): number | null => {
  const n = resumen?.cifras.sin_autorizacion ?? 0;
  return n > 0 ? n : null;
};

const NOVEDAD = "mantenimiento-iperc-2026-12";
export const ipercEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarIpercVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

/** Pide al App que abra el módulo IPERC del ERP (el aviso interno de cambio de pestaña es el de los demás enlaces
 *  entre paneles). El IPERC se llena y se autoriza allí. */
export function irAIperc(): void {
  window.dispatchEvent(new CustomEvent("mincore:ir-a-pestana", { detail: "iperc" }));
}
