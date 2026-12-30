// client/src/components/iperc/novedadPorTipo.ts
//
// La etiqueta «Nuevo» de la pestaña «IPERC específico» (#860), 24 horas desde el primer clic.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-especifico-2026-12";
export const especificoEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarEspecificoVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
