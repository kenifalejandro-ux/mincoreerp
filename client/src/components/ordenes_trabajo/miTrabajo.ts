// client/src/components/ordenes_trabajo/miTrabajo.ts
//
// La lógica de «Mi trabajo» (la pantalla del mecánico), sin React: qué órdenes están pendientes, en qué orden se
// muestran y la etiqueta «Nuevo».
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export interface OrdenDeMiTrabajo {
  id: number;
  titulo: string;
  descripcion: string | null;
  placa_codigo?: string | null;
  activo_texto: string | null;
  prioridad: "baja" | "media" | "alta" | "urgente";
  estado: "abierta" | "en_progreso" | "completada" | "cancelada";
}

const PESO = { urgente: 0, alta: 1, media: 2, baja: 3 };

/** Pendientes: lo que ya empezó primero, después por prioridad y la más antigua antes. */
export function pendientes<T extends OrdenDeMiTrabajo>(ordenes: T[]): T[] {
  return ordenes
    .filter((o) => o.estado === "abierta" || o.estado === "en_progreso")
    .sort(
      (a, b) =>
        Number(b.estado === "en_progreso") - Number(a.estado === "en_progreso") ||
        PESO[a.prioridad] - PESO[b.prioridad] ||
        a.id - b.id
    );
}

export const terminadas = <T extends OrdenDeMiTrabajo>(ordenes: T[]): T[] =>
  ordenes.filter((o) => o.estado === "completada");

export const activoDe = (o: OrdenDeMiTrabajo) => o.placa_codigo ?? o.activo_texto ?? "Sin unidad";

const NOVEDAD = "ot-mi-trabajo-2026-12";
export const miTrabajoEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarMiTrabajoVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
