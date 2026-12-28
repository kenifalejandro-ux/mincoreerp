// client/src/components/iperc/novedadSalida.ts
//
// La etiqueta «Nuevo» de «Corregir y volver a llenar» y de «Esperan tu respuesta» (#803).
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-salida-2026-12";
export const salidaEsNueva = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarSalidaVista = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
