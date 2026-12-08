// client/src/components/mantenimiento/costosDeOrden.ts
//
// Horas de taller, servicios externos y el costo total de una orden de trabajo (M14), tal como los pinta el panel de
// la orden. Sin React. Los montos se suman en céntimos enteros. Los límites son espejo de ordenes_trabajo.schema.ts:
// el servidor sigue siendo la barrera real.
//
// Un dato que falta no es cero: sin tarifa por hora la mano de obra queda «sin valorizar» y el total es parcial.
import { costoDeLaOrden, soles, type LineaDeRepuesto } from "./repuestosDeOrden";

export interface HorasDeOrden {
  id: number;
  mecanico_id: string | null;
  mecanico: string | null;
  /** AAAA-MM-DD. */
  fecha: string;
  horas: number;
  nota: string | null;
  anotado_por: string | null;
}

export interface ServicioDeOrden {
  id: number;
  descripcion: string;
  proveedor: string | null;
  monto: number;
  anotado_por: string | null;
}

export interface CostosDeLaOrden {
  horas: HorasDeOrden[];
  servicios: ServicioDeOrden[];
  /** La empresa tiene Mantenimiento (donde se define la tarifa). */
  con_mantenimiento: boolean;
  /** Soles por hora; null = sin definir. */
  tarifa_hora: number | null;
}

const centavos = (n: number) => Math.round(n * 100);

/** Las horas anotadas, sumadas sin errores de redondeo. */
export const totalDeHoras = (horas: Pick<HorasDeOrden, "horas">[]) =>
  horas.reduce((s, h) => s + centavos(h.horas), 0) / 100;

/** Horas × tarifa; null si hay horas y no hay tarifa (no se sabe cuánto cuestan). */
export function manoDeObra(horas: Pick<HorasDeOrden, "horas">[], tarifa: number | null) {
  const total = totalDeHoras(horas);
  if (total === 0) return 0;
  return tarifa === null ? null : Math.round(total * tarifa * 100) / 100;
}

export const totalDeServicios = (servicios: Pick<ServicioDeOrden, "monto">[]) =>
  servicios.reduce((s, x) => s + centavos(x.monto), 0) / 100;

export interface CostoTotal {
  total: number;
  repuestos: number;
  /** null = sin valorizar (hay horas y no hay tarifa). */
  mano_de_obra: number | null;
  servicios: number;
  /** Por qué el total es parcial; vacío si está completo. */
  falta: string[];
}

/** El costo de la orden: repuestos + mano de obra + servicios. null si no hay nada anotado (un cero parecería
 *  gratis). */
export function costoTotal(
  lineas: Pick<LineaDeRepuesto, "precio_unitario" | "cantidad" | "estado">[],
  costos: {
    horas: Pick<HorasDeOrden, "horas">[];
    servicios: Pick<ServicioDeOrden, "monto">[];
    tarifa_hora: number | null;
  }
): CostoTotal | null {
  const rep = costoDeLaOrden(lineas);
  const hayRepuestos = rep.conPrecio + rep.sinPrecio > 0;
  if (!hayRepuestos && costos.horas.length === 0 && costos.servicios.length === 0) return null;
  const mo = manoDeObra(costos.horas, costos.tarifa_hora);
  const servicios = totalDeServicios(costos.servicios);
  const falta: string[] = [];
  if (rep.sinPrecio > 0) {
    falta.push(
      `${rep.sinPrecio} ${rep.sinPrecio === 1 ? "repuesto sin precio" : "repuestos sin precio"}`
    );
  }
  if (mo === null) falta.push("la tarifa por hora");
  return {
    total: (centavos(rep.total) + centavos(mo ?? 0) + centavos(servicios)) / 100,
    repuestos: rep.total,
    mano_de_obra: mo,
    servicios,
    falta,
  };
}

/** «Costo total: S/ 1,250.00» o «Costo parcial: S/ 800.00 (falta la tarifa por hora)». */
export function textoDelTotal(c: CostoTotal) {
  if (c.falta.length === 0) return `Costo total: ${soles(c.total)}`;
  return `Costo parcial: ${soles(c.total)} (falta ${c.falta.join(" y ")})`;
}

/** Lo que se dice cuando no hay tarifa: dónde se define, o que no se puede sin Mantenimiento. */
export const avisoDeTarifa = (c: Pick<CostosDeLaOrden, "con_mantenimiento">) =>
  c.con_mantenimiento
    ? "Sin tarifa por hora: la mano de obra no se valoriza. Se define en Gestión de mantenimiento → Configuración."
    : "La mano de obra no se valoriza: la tarifa por hora se define en Gestión de mantenimiento, y esta empresa no lo tiene.";

/** «3,5» o «3.5» → 3.5; entre 0 y 24 con hasta 2 decimales, o por qué no sirve. */
export function leerHoras(texto: string): { valor: number } | { error: string } {
  const limpio = texto.trim().replace(",", ".");
  const valor = Number(limpio);
  if (!/^\d+(\.\d{1,2})?$/.test(limpio) || valor <= 0 || valor > 24) {
    return { error: "Escribe las horas: más de 0 y hasta 24, con hasta 2 decimales." };
  }
  return { valor };
}

/** El monto de un servicio en soles («1,250.50», «850,5», «S/ 300»), o por qué no sirve. */
export function leerMontoDeServicio(texto: string): { valor: number } | { error: string } {
  const limpio = texto.trim().replace(/^S\/\s*/i, "");
  const normal = /^\d+,\d{1,2}$/.test(limpio) ? limpio.replace(",", ".") : limpio.replace(/,/g, "");
  const valor = Number(normal);
  if (!/^\d+(\.\d{1,2})?$/.test(normal) || valor > 9_999_999_999.99) {
    return { error: "Escribe el monto en soles, con hasta 2 decimales." };
  }
  return { valor };
}

/** Hoy en Lima, como AAAA-MM-DD: la fecha que se propone al anotar horas. */
export const hoyEnLima = (ahora = new Date()) =>
  ahora.toLocaleDateString("en-CA", { timeZone: "America/Lima" });

/** «12/05/2026» para una fecha AAAA-MM-DD (sin pasar por la zona horaria del navegador). */
export const fechaCorta = (fecha: string) => fecha.split("-").reverse().join("/");
