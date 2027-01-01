// client/src/components/jornada/novedadPorConfirmar.ts
//
// La etiqueta «Nuevo» del aviso «Por confirmar» del líder de mina (#778).
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "lider-por-confirmar-2026-12";
export const porConfirmarEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarPorConfirmarVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
