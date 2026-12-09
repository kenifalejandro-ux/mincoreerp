// La etiqueta «Nuevo» de los turnos del personal en Configuración (24 horas desde el primer clic). Reusa el
// mecanismo del Control TV con su propia clave.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "mantenimiento-turnos-2026-12";

export const turnosEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarTurnosVistos = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
