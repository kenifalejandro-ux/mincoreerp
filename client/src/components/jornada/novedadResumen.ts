// client/src/components/jornada/novedadResumen.ts
//
// La etiqueta «Nuevo» del resumen de la jornada y de la pestaña «Jornadas» (#774).
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "resumen-jornada-2026-12";
export const resumenEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarResumenVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
