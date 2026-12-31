// client/src/components/jornada/novedadRuta.ts
//
// La etiqueta «Nuevo» de «Mi jornada» en el menú del conductor de ruta (#811). Los demás perfiles ya la tenían.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "jornada-conductor-ruta-2026-12";

export const jornadaDeRutaEsNueva = (rol: string | undefined) =>
  rol === "conductor_ruta" && novedadVigente(Date.now(), undefined, NOVEDAD);

export const marcarJornadaDeRutaVista = (rol: string | undefined) => {
  if (rol === "conductor_ruta") marcarNovedadVista(Date.now(), undefined, NOVEDAD);
};
