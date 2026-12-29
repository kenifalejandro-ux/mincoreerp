// La etiqueta «Nuevo» de los turnos del personal en Configuración (24 horas desde el primer clic). Reusa el
// mecanismo del Control TV con su propia clave. La clave cambió al sumar el horario de cada turno (#813).
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "mantenimiento-turnos-horario-2026-12";

export const turnosEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarTurnosVistos = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

// «Líderes y su alcance» (F2b-1b-2): su propia etiqueta «Nuevo».
const NOVEDAD_LIDERES = "mantenimiento-lideres-alcance-2026-12";

export const lideresEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD_LIDERES);
export const marcarLideresVistos = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD_LIDERES);
