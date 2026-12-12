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
  fallas: number | null;
}

/** Una barra de las siete semanas; `valor` null = esa semana no tiene datos. */
export interface PuntoSemanal {
  desde: string;
  valor: number | null;
}

/** El cumplimiento del preventivo contado desde el historial diario (M13). */
export interface CumplimientoHistorial {
  semanas: PuntoSemanal[];
  /** El valor de hace `periodo.dias` días; null si ese día no tiene fotos. */
  anterior: number | null;
  dias_de_historial: number;
}

export interface UnidadConFallas {
  equipo_id: number;
  placa: string;
  fallas: number;
  horas_perdidas: number;
}

export interface OrdenAntigua {
  id: number;
  titulo: string;
  placa: string | null;
  dias: number;
}

/** Los bloques que salen de las órdenes de trabajo; null sin ese módulo. */
export interface BloquesDeOrdenes {
  unidades_con_mas_fallas: UnidadConFallas[] | null;
  correctivo_vs_preventivo: { correctivo: number; preventivo: number } | null;
  antiguedad: {
    total: number;
    de_0_a_1_dias: number;
    de_2_a_3_dias: number;
    mas_de_3_dias: number;
    mas_viejas: OrdenAntigua[];
  } | null;
  /** `mecanico` null = sin asignar (viene al final). */
  carga_por_mecanico:
    { asignado_a: string | null; mecanico: string | null; ordenes: number }[] | null;
}

export interface FallaFrecuente {
  descripcion: string;
  veces: number;
  criticas: number;
}

export interface DisponibilidadDeArea {
  area_id: number | null;
  area: string | null;
  unidades: number;
  disponibilidad: number | null;
}

/** Lo que costaron las órdenes cerradas en el periodo (M14); null sin el módulo Órdenes de trabajo. */
export interface CostosDelPeriodo {
  ordenes: number;
  total: number;
  repuestos: number;
  repuestos_sin_precio: number;
  horas: number;
  tarifa_hora: number | null;
  /** null = hay horas y no hay tarifa (sin valorizar). */
  mano_de_obra: number | null;
  servicios: number;
  parcial: boolean;
  /** El presupuesto mensual prorrateado al periodo; null = sin presupuesto. */
  presupuesto: number | null;
  presupuesto_mensual: number | null;
  cumple: boolean | null;
  unidades_mas_caras: { equipo_id: number; placa: string; ordenes: number; total: number }[];
}

/** Por qué el costo es parcial, en palabras; null si está completo. */
export function notaDeCostos(c: CostosDelPeriodo): string | null {
  const falta: string[] = [];
  if (c.repuestos_sin_precio > 0) {
    falta.push(
      `${c.repuestos_sin_precio} ${c.repuestos_sin_precio === 1 ? "repuesto sin precio" : "repuestos sin precio"}`
    );
  }
  if (c.mano_de_obra === null) {
    falta.push(`la tarifa por hora (${c.horas.toLocaleString("es-PE")} h sin valorizar)`);
  }
  return falta.length ? `Costo parcial: falta ${falta.join(" y ")}.` : null;
}

export interface Indicadores {
  periodo: { dias: number; desde: string; hasta: string };
  unidades: number | null;
  metas: {
    disponibilidad: number | null;
    preventivo: number | null;
    mttr_horas: number | null;
    mtbf_horas: number | null;
  };
  supuestos: { horas_de_uso_por_dia: number; disponibilidad_aproximada: boolean } | null;
  cumplimiento_preventivo: ValorConMeta | null;
  cumplimiento_historial: CumplimientoHistorial | null;
  /** null sin el módulo Órdenes de trabajo. */
  tarjetas: {
    disponibilidad: TarjetaConVariacion | null;
    mttr: (TarjetaConVariacion & { reparaciones: number }) | null;
    mtbf: (TarjetaConVariacion & { fallas: number }) | null;
  } | null;
  horas_perdidas?: number | null;
  barras: BarraSemanal[] | null;
  disponibilidad_por_area: DisponibilidadDeArea[] | null;
  ordenes: BloquesDeOrdenes | null;
  costos: CostosDelPeriodo | null;
  vista_lider_resumida: boolean;
  /** null sin el módulo Checklists. */
  checklists: { fallas_frecuentes: FallaFrecuente[] } | null;
}

/** «70 %» de una parte sobre el total; 0 si no hay total. */
export function porcentajeDe(parte: number, total: number): number {
  return total > 0 ? Math.round((parte / total) * 100) : 0;
}

/** «Hoy», «1 día», «5 días». */
export function textoDeDias(dias: number): string {
  return dias <= 0 ? "Hoy" : dias === 1 ? "1 día" : `${dias} días`;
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

/** Lo que se dice bajo el cumplimiento sobre cuánto historial hay. */
export function notaDeHistorial(dias: number): string {
  if (dias <= 0) return "Aún sin historial: se guarda una foto cada noche.";
  return `${dias === 1 ? "1 día" : `${dias} días`} de historial. El valor es el de hoy; las barras y la variación salen del historial.`;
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
