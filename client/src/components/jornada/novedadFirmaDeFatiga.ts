// client/src/components/jornada/novedadFirmaDeFatiga.ts
//
// La etiqueta «Nuevo» de «Firmar» en la fatiga de «Mi jornada» (la que se llenó sin señal se firma desde ahí).
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "firmar-fatiga-jornada-2026-12";
export const firmaDeFatigaEsNueva = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarFirmaDeFatigaVista = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
