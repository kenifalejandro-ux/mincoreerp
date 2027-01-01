// client/src/components/operaciones/rutaOperaciones.ts
//
// Las direcciones del ecosistema «Gestión de operaciones», sin React.

export const PREFIJO_DE_RUTA = "/operaciones";

export type SeccionDeRuta =
  | "centro"
  | "cisternas"
  | "tanques"
  | "tanquetas"
  | "urea"
  | "compra_ruta"
  | "historico"
  | "auditoria"
  | "bitacora"
  | "precios";

const SLUG_DE_SECCION: Record<SeccionDeRuta, string> = {
  centro: "",
  cisternas: "cisternas",
  tanques: "tanques",
  tanquetas: "tanquetas",
  urea: "urea",
  compra_ruta: "compra-en-ruta",
  historico: "historico",
  auditoria: "auditoria",
  bitacora: "bitacora",
  precios: "precios",
};

const ETIQUETA_DE_SECCION: Record<SeccionDeRuta, string> = {
  centro: "Centro de operaciones",
  cisternas: "Cisternas",
  tanques: "Tanques",
  tanquetas: "Tanquetas",
  urea: "Urea",
  compra_ruta: "Compra en ruta",
  historico: "Histórico",
  auditoria: "Auditoría",
  bitacora: "Bitácora",
  precios: "Precios",
};

/** La sección que describe una dirección, o `null` si no es del ecosistema. */
export function leerSeccion(pathname: string): SeccionDeRuta | null {
  if (pathname !== PREFIJO_DE_RUTA && !pathname.startsWith(`${PREFIJO_DE_RUTA}/`)) return null;
  const primera = pathname.slice(PREFIJO_DE_RUTA.length).split("/").filter(Boolean)[0];
  const seccion = (Object.keys(SLUG_DE_SECCION) as SeccionDeRuta[]).find(
    (s) => SLUG_DE_SECCION[s] !== "" && SLUG_DE_SECCION[s] === primera?.toLowerCase()
  );
  return seccion ?? "centro";
}

export function rutaDe(seccion: SeccionDeRuta): string {
  const slug = SLUG_DE_SECCION[seccion];
  return slug === "" ? PREFIJO_DE_RUTA : `${PREFIJO_DE_RUTA}/${slug}`;
}

/** El título de la pestaña del navegador. */
export function tituloDeRuta(seccion: SeccionDeRuta): string {
  return `${ETIQUETA_DE_SECCION[seccion]} · Gestión de operaciones`;
}
