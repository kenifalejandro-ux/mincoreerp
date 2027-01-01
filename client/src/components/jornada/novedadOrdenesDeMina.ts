// client/src/components/jornada/novedadOrdenesDeMina.ts
//
// La etiqueta «Nuevo» de las órdenes de trabajo en «Mi jornada»: la sección del líder en «Por confirmar» y el aviso de la
// firma que le falta al conductor.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const DEL_LIDER = "ordenes-por-confirmar-2027-01";
const DEL_CONDUCTOR = "orden-por-firmar-2027-01";
export const ordenesPorConfirmarSonNuevas = () => novedadVigente(Date.now(), undefined, DEL_LIDER);
export const marcarOrdenesPorConfirmarVistas = () =>
  marcarNovedadVista(Date.now(), undefined, DEL_LIDER);
export const ordenPorFirmarEsNueva = () => novedadVigente(Date.now(), undefined, DEL_CONDUCTOR);
export const marcarOrdenPorFirmarVista = () =>
  marcarNovedadVista(Date.now(), undefined, DEL_CONDUCTOR);
