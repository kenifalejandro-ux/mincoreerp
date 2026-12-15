import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export interface OrdenDeMiEquipo {
  id: number;
  titulo: string;
  placa_codigo: string | null;
  activo_texto: string | null;
  estado: "abierta" | "en_progreso" | "completada" | "cancelada";
  asignado_a_nombre: string | null;
  taller_externo: string | null;
  espera_motivo: string | null;
  origen: "manual" | "checklist";
  requiere_conformidad?: boolean;
  conformidad_en?: string | null;
  requiere_liberacion?: boolean;
  liberada_en?: string | null;
  liberada_por_nombre?: string | null;
}

export const estadoVisible: Record<OrdenDeMiEquipo["estado"], string> = {
  abierta: "Abierta",
  en_progreso: "En progreso",
  completada: "Completada",
  cancelada: "Cancelada",
};

export const unidadVisible = (orden: OrdenDeMiEquipo) =>
  orden.placa_codigo ?? orden.activo_texto ?? "Sin unidad";

export const quienAtiende = (orden: OrdenDeMiEquipo) =>
  orden.asignado_a_nombre ?? orden.taller_externo ?? "Sin asignar";

const NOVEDAD = "ot-conductor-lider-2026-12";
export const ordenesDeMiEquipoSonNuevas = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarOrdenesDeMiEquipoVistas = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD);
