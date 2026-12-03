// client/src/components/mantenimiento/indicadoresMantenimiento.ts
//
// Lo que la pantalla de Indicadores (M11) necesita saber, sin React: la forma de lo que manda el servidor
// (GET /mantenimiento/indicadores), la consulta de los filtros y cómo se escriben las cifras y su variación.
// Los cálculos son del servidor; aquí solo se presentan.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export const PERIODOS = [7, 30, 90] as const;
export type Periodo = (typeof PERIODOS)[number];

export interface FiltrosDeIndicadores {
  dias: Periodo;
  /** Vacío = todos. */
  tipo: string;
  /** Vacío = todas; `sin_area` o el id del área. */
  area: string;
  propiedad: "" | "propia" | "alquilada";
}

export const FILTROS_INICIALES: FiltrosDeIndicadores = {
  dias: 30,
  tipo: "",
  area: "",
  propiedad: "",
};

/** Un valor contra su meta; `valor` y `cumple` son null cuando no hay datos para calcularlo. */
export interface ValorConMeta {
  valor: number | null;
  meta: number;
  cumple: boolean | null;
}

export interface TarjetaConVariacion extends ValorConMeta {
  /** El mismo cálculo en el periodo anterior, del mismo largo. */
  anterior: number | null;
}

export interface BarraSemanal {
  desde: string;
  disponibilidad: number | null;
  mttr: number | null;
  mtbf: number | null;
  fallas: number;
}

export interface Indicadores {
  periodo: { dias: number; desde: string; hasta: string };
  unidades: number;
  metas: { disponibilidad: number; preventivo: number; mttr_horas: number; mtbf_horas: number };
  supuestos: { horas_de_uso_por_dia: number; disponibilidad_aproximada: boolean };
  cumplimiento_preventivo: ValorConMeta;
  /** null sin el módulo Órdenes de trabajo. */
  tarjetas: {
    disponibilidad: TarjetaConVariacion;
    mttr: TarjetaConVariacion & { reparaciones: number };
    mtbf: TarjetaConVariacion & { fallas: number };
  } | null;
  horas_perdidas?: number;
  barras: BarraSemanal[] | null;
}

/** La consulta del servidor para unos filtros (solo lo que se eligió). */
export function consultaDe(f: FiltrosDeIndicadores): string {
  const p = new URLSearchParams({ dias: String(f.dias) });
  if (f.tipo) p.set("tipo", f.tipo);
  if (f.area) p.set("area", f.area);
  if (f.propiedad) p.set("propiedad", f.propiedad);
  return `?${p.toString()}`;
}

/** «95 %», «14 h», «150 h»; «Sin datos» si no hay valor. */
export function textoDeValor(valor: number | null, unidad: "%" | "h"): string {
  if (valor === null) return "Sin datos";
  return `${valor.toLocaleString("es-PE", { maximumFractionDigits: 1 })} ${unidad}`;
}

export interface Variacion {
  texto: string;
  /** true si el cambio es para bien; null si no cambió. */
  mejora: boolean | null;
}

/** Cuánto cambió contra el periodo anterior; null si falta alguno de los dos valores. `mayorEsMejor` decide si
 *  subir es bueno (disponibilidad, MTBF) o malo (MTTR). */
export function variacionDe(
  valor: number | null,
  anterior: number | null,
  mayorEsMejor: boolean,
  unidad: "%" | "h"
): Variacion | null {
  if (valor === null || anterior === null) return null;
  const dif = Math.round((valor - anterior) * 10) / 10;
  if (dif === 0) return { texto: "Sin cambio", mejora: null };
  const signo = dif > 0 ? "+" : "−";
  const medida = unidad === "%" ? "pts" : "h";
  return {
    texto: `${signo}${Math.abs(dif).toLocaleString("es-PE", { maximumFractionDigits: 1 })} ${medida}`,
    mejora: dif > 0 === mayorEsMejor,
  };
}

/** Alto de una barra en % del máximo de la serie; las barras sin dato miden 0 y las con dato, al menos 4. */
export function altoDeBarra(valor: number | null, maximo: number): number {
  if (valor === null || maximo <= 0 || valor <= 0) return 0;
  return Math.max(4, Math.round((valor / maximo) * 100));
}

/** «12 may» para la semana que empieza ese día (hora de Perú). */
export function etiquetaDeSemana(desde: string): string {
  return new Date(desde)
    .toLocaleDateString("es-PE", { day: "numeric", month: "short", timeZone: "America/Lima" })
    .replace(".", "");
}

const NOVEDAD = "mantenimiento-indicadores-2026-12";
export const indicadoresEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarIndicadoresVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
