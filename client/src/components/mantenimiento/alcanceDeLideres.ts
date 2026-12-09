// client/src/components/mantenimiento/alcanceDeLideres.ts
//
// La lógica del panel «Líderes y su alcance», sin pantalla: qué se puede elegir para cada tipo de regla y cómo se
// cuenta lo que el líder alcanza. Cada regla apunta a UNA cosa: una persona, un turno, una unidad o un área.
import type { ReglaAlcance, TipoReglaAlcance } from "./mantenimientoApi";

export const TIPOS_DE_REGLA: { tipo: TipoReglaAlcance; etiqueta: string; plural: string }[] = [
  { tipo: "persona", etiqueta: "Persona", plural: "Personas" },
  { tipo: "turno", etiqueta: "Turno", plural: "Turnos" },
  { tipo: "unidad", etiqueta: "Unidad", plural: "Unidades" },
  { tipo: "area", etiqueta: "Área", plural: "Áreas" },
];

export interface Opcion {
  id: string | number;
  etiqueta: string;
}

export interface Catalogo {
  personas: { id: string; nombre: string }[];
  turnos: { id: number; nombre: string }[];
  equipos: { id: number; placa_codigo: string }[];
  areas: { id: number; nombre: string }[];
}

export const claveDeRegla = (r: { tipo: TipoReglaAlcance; id: string | number }) =>
  `${r.tipo}:${r.id}`;

/** Lo que todavía se puede agregar de ese tipo: sin las que ya están y, en personas, sin el propio líder. */
export function opcionesDe(
  tipo: TipoReglaAlcance,
  catalogo: Catalogo,
  liderId: string,
  reglas: ReglaAlcance[]
): Opcion[] {
  const elegidas = new Set(reglas.map(claveDeRegla));
  const todas: Opcion[] =
    tipo === "persona"
      ? catalogo.personas
          .filter((p) => p.id !== liderId)
          .map((p) => ({ id: p.id, etiqueta: p.nombre }))
      : tipo === "turno"
        ? catalogo.turnos.map((t) => ({ id: t.id, etiqueta: t.nombre }))
        : tipo === "unidad"
          ? catalogo.equipos.map((e) => ({ id: e.id, etiqueta: e.placa_codigo }))
          : catalogo.areas.map((a) => ({ id: a.id, etiqueta: a.nombre }));
  return todas.filter((o) => !elegidas.has(claveDeRegla({ tipo, id: o.id })));
}

/** «3 personas y 2 unidades», o «Todavía no lidera a nadie». */
export function resumenDeAlcance(personas: number, equipos: number): string {
  if (personas === 0 && equipos === 0) return "Todavía no lidera a nadie";
  const p = `${personas} ${personas === 1 ? "persona" : "personas"}`;
  const e = `${equipos} ${equipos === 1 ? "unidad" : "unidades"}`;
  return `${p} y ${e}`;
}

/** ¿Las reglas en pantalla son distintas de las guardadas? (el orden no cuenta) */
export function hayCambios(guardadas: ReglaAlcance[], actuales: ReglaAlcance[]): boolean {
  if (guardadas.length !== actuales.length) return true;
  const g = new Set(guardadas.map(claveDeRegla));
  return actuales.some((r) => !g.has(claveDeRegla(r)));
}
