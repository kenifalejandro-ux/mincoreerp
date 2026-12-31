// client/src/components/checklists/novedadAsignar.ts
//
// La etiqueta «Nuevo» de «Asignado a» en los formatos (#833), 24 horas desde el primer clic.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "checklists-asignado-a-2026-12";
export const asignarEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarAsignarVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
