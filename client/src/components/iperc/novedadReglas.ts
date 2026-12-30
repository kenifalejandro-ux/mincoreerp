// client/src/components/iperc/novedadReglas.ts
//
// La etiqueta «Nuevo» de «Salida del conductor» (#817), 24 horas desde el primer clic.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-reglas-salida-2026-12";
export const reglasEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarReglasVistas = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
