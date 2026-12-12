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
  /** Con motivo, la orden está «En espera» (sigue en progreso). */
  espera_motivo?: string | null;
  fecha_limite?: string | null;
  /** Desde cuándo está contando el cronómetro. */
  cronometro_desde?: string | null;
}

export interface ResumenDelMecanico {
  pendiente: number;
  en_progreso: number;
  vencido: number;
  vence_hoy: number;
}

const PESO = { urgente: 0, alta: 1, media: 2, baja: 3 };

/** Lo que se puede trabajar ya va primero (empezado, después sin empezar); lo que está en espera, al final. */
const turno = (o: OrdenDeMiTrabajo) => (o.espera_motivo ? 2 : o.estado === "en_progreso" ? 0 : 1);

/** El tiempo contado, como 0:07:05. Un reloj de celular atrasado no muestra negativos. */
export function tiempoContado(desde: string, ahora: number): string {
  const s = Math.max(0, Math.floor((ahora - Date.parse(desde)) / 1000));
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${dos(Math.floor(s / 60) % 60)}:${dos(s % 60)}`;
}

/** Pendientes: primero por turno, después por prioridad y la más antigua antes. */
export function pendientes<T extends OrdenDeMiTrabajo>(ordenes: T[]): T[] {
  return ordenes
    .filter((o) => o.estado === "abierta" || o.estado === "en_progreso")
    .sort((a, b) => turno(a) - turno(b) || PESO[a.prioridad] - PESO[b.prioridad] || a.id - b.id);
}

export const terminadas = <T extends OrdenDeMiTrabajo>(ordenes: T[]): T[] =>
  ordenes.filter((o) => o.estado === "completada");

export const activoDe = (o: OrdenDeMiTrabajo) => o.placa_codigo ?? o.activo_texto ?? "Sin unidad";

const NOVEDAD = "ot-mi-trabajo-contadores-2026-12";
export const miTrabajoEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarMiTrabajoVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
