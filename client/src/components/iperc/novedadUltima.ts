// client/src/components/iperc/novedadUltima.ts
//
// La etiqueta «Nuevo» de «Como la última vez» y de su interruptor (#836), 24 horas desde el primer clic.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-ultima-vez-2026-12";
export const ultimaEsNueva = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarUltimaVista = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
