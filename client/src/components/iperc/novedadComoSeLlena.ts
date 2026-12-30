// client/src/components/iperc/novedadComoSeLlena.ts
//
// La etiqueta «Nuevo» de la pestaña «Qué se llena» del IPERC continuo (#837), 24 horas desde el primer clic.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-como-se-llena-2026-12";
export const comoSeLlenaEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarComoSeLlenaVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
