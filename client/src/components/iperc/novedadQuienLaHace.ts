// client/src/components/iperc/novedadQuienLaHace.ts
//
// Las etiquetas «Nuevo» de «Asignado a» y de corregir el área (#832), 24 horas desde el primer clic de cada una.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-quien-la-hace-2026-12";
export const quienLaHaceEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarQuienLaHaceVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

const CORREGIR = "iperc-corregir-tarea-2026-12";
export const corregirEsNuevo = () => novedadVigente(Date.now(), undefined, CORREGIR);
export const marcarCorregirVisto = () => marcarNovedadVista(Date.now(), undefined, CORREGIR);
