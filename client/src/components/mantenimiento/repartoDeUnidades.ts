// client/src/components/mantenimiento/repartoDeUnidades.ts
//
// «Unidades y líderes» (#740), sin React: filtrar la lista, los motivos que se sugieren y cómo se cuenta un traspaso.
import type { UnidadDelReparto } from "./mantenimientoApi";

/** Motivos de siempre; los que la empresa ya usó se suman delante. El motivo es libre. */
export const MOTIVOS_POR_DEFECTO = [
  "Descanso",
  "Vacaciones",
  "Cambio de turno",
  "Rotación de personal",
] as const;

export const SIN_LIDER = "sin_lider";
export const TODAS_LAS_AREAS = "todas";
export const SIN_AREA = "sin_area";

export interface FiltrosDelReparto {
  texto: string;
  area: string;
  soloSinLider: boolean;
}

export const FILTROS_INICIALES: FiltrosDelReparto = {
  texto: "",
  area: TODAS_LAS_AREAS,
  soloSinLider: false,
};

/** Las unidades que cumplen los filtros: texto en placa, tipo, marca, modelo, conductor o área. */
export function filtrarUnidades(
  unidades: readonly UnidadDelReparto[],
  f: FiltrosDelReparto
): UnidadDelReparto[] {
  const t = f.texto.trim().toLowerCase();
  return unidades.filter((u) => {
    if (f.soloSinLider && u.lider_id !== null) return false;
    if (f.area === SIN_AREA && u.area !== null) return false;
    if (f.area !== TODAS_LAS_AREAS && f.area !== SIN_AREA && u.area !== f.area) return false;
    if (!t) return true;
    return [u.placa_codigo, u.tipo, u.marca, u.modelo, u.conductor, u.area]
      .filter(Boolean)
      .some((x) => (x as string).toLowerCase().includes(t));
  });
}

/** Las áreas que aparecen en las unidades, ordenadas, y si hay unidades sin área. */
export function areasDelReparto(unidades: readonly UnidadDelReparto[]) {
  const nombres = [...new Set(unidades.map((u) => u.area).filter((a): a is string => !!a))].sort(
    (a, b) => a.localeCompare(b, "es")
  );
  return { nombres, haySinArea: unidades.some((u) => u.area === null) };
}

/** Los motivos que se sugieren: los usados antes y los de siempre, sin repetir (sin mirar mayúsculas). */
export function motivosSugeridos(usados: readonly string[]): string[] {
  const vistos = new Set<string>();
  const lista: string[] = [];
  for (const m of [...usados, ...MOTIVOS_POR_DEFECTO]) {
    const clave = m.trim().toLowerCase();
    if (!clave || vistos.has(clave)) continue;
    vistos.add(clave);
    lista.push(m.trim());
  }
  return lista;
}

/** «Pasaron 3 unidades» / «No cambió nada: ya estaban con ese líder». */
export function resumenDelTraspaso(r: {
  movidas: number[];
  sinCambio: number[];
  sinRegreso?: number[];
}): string {
  if (r.movidas.length === 0) return "No cambió nada: ya estaban así.";
  const pasaron = r.movidas.length === 1 ? "Pasó 1 unidad" : `Pasaron ${r.movidas.length} unidades`;
  const partes = [pasaron];
  if (r.sinCambio.length > 0) {
    partes.push(
      r.sinCambio.length === 1 ? "1 ya estaba así" : `${r.sinCambio.length} ya estaban así`
    );
  }
  const sin = r.sinRegreso?.length ?? 0;
  if (sin > 0) {
    partes.push(
      sin === 1
        ? "1 no tenía líder, así que no vuelve sola"
        : `${sin} no tenían líder, así que no vuelven solas`
    );
  }
  return `${partes.join(". ")}.`;
}

/** Hoy en Lima (YYYY-MM-DD), con la zona y no restando horas. */
export function hoyEnLima(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

/** El día en que la unidad vuelve a su líder: el siguiente al último día con el líder temporal. «31/12/2026». */
export function diaDeRegreso(hasta: string): string {
  const d = new Date(`${hasta}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

/** «30/12/2026» a partir de YYYY-MM-DD, sin pasar por la zona horaria del navegador. */
export function fechaCorta(dia: string): string {
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}
