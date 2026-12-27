// La etiqueta «Nuevo» de «¿Quién firma?» y «Por firmar» del IPERC en el celular (24 horas desde el primer clic). Reusa el
// mecanismo del Control TV con su propia clave.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-firmantes-2026-12";

export const firmantesEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarFirmantesVistos = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
