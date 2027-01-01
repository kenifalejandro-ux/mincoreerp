// client/src/components/checklists/novedadFirmaLider.ts
//
// La etiqueta «Nuevo» de la firma del líder de mina en el checklist de su conductor: en «Por confirmar» del celular y en
// Checklists de la laptop.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "lider-firma-checklist-2027-01";
export const firmaLiderEsNueva = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarFirmaLiderVista = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);
