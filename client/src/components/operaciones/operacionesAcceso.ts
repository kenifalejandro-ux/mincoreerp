// client/src/components/operaciones/operacionesAcceso.ts
//
// Quién ve el ecosistema «Gestión de operaciones», sin React.
//
// Va por perfil: es el espacio de la oficina. Los perfiles de campo y los de los demás equipos conservan su menú de
// siempre. No es un módulo del servidor: lo abre tener cualquiera de los módulos cuyas pantallas reúne.

import type { SeccionDeRuta } from "./rutaOperaciones";
import { puedeVerAuditoria } from "../combustible/auditoriaAcceso";
import { puedeVerBitacora } from "../combustible/bitacoraAcceso";
import { puedeVerCisternas } from "../combustible/cisternasAcceso";
import { puedeCompraEnRuta } from "../combustible/compraEnRutaAcceso";
import { puedeVerPrecios } from "../combustible/preciosAcceso";

const PERFILES_DE_OPERACIONES: readonly string[] = ["admin", "operador", "lectura"];
const MODULOS_DE_OPERACIONES: readonly string[] = ["flota", "viajes", "combustible"];

export function puedeVerOperaciones(
  usuario: { modulosPermitidos: string[]; rol?: string } | null | undefined
): boolean {
  return (
    !!usuario &&
    PERFILES_DE_OPERACIONES.includes(usuario.rol ?? "") &&
    MODULOS_DE_OPERACIONES.some((modulo) => usuario.modulosPermitidos.includes(modulo))
  );
}

/** ¿Puede abrir esta sección? El Centro, quien ve el ecosistema. Cada pantalla trasladada, además, con su módulo y
 *  el mismo permiso por persona que tenía en el menú del ERP. Auditoría, además, solo el administrador; Bitácora, administrador y operador. */
export function puedeAbrirSeccion(
  usuario:
    | {
        modulosPermitidos: string[];
        modulosConsulta?: string[];
        rol?: string;
        permisosPestanas?: Record<string, boolean>;
      }
    | null
    | undefined,
  seccion: SeccionDeRuta
): boolean {
  if (!usuario || !puedeVerOperaciones(usuario)) return false;
  if (seccion === "centro") return true;
  if (seccion === "cisternas") {
    return (
      usuario.modulosPermitidos.includes("combustible") &&
      puedeVerCisternas({ ...usuario, rol: usuario.rol ?? "" })
    );
  }
  if (seccion === "tanques") {
    return (
      usuario.modulosPermitidos.includes("combustible") &&
      usuario.permisosPestanas?.["combustible:tanques"] !== false
    );
  }
  if (seccion === "tanquetas") {
    return (
      usuario.modulosPermitidos.includes("combustible") &&
      usuario.permisosPestanas?.["combustible:tanquetas"] !== false
    );
  }
  if (seccion === "urea") {
    return (
      usuario.modulosPermitidos.includes("combustible") &&
      usuario.permisosPestanas?.["combustible:urea"] !== false
    );
  }
  if (seccion === "compra_ruta") return puedeCompraEnRuta({ ...usuario, rol: usuario.rol ?? "" });
  if (seccion === "auditoria") return puedeVerAuditoria(usuario);
  if (seccion === "bitacora") return puedeVerBitacora(usuario);
  if (seccion === "precios") return puedeVerPrecios({ ...usuario, rol: usuario.rol ?? "" });
  return (
    usuario.modulosPermitidos.includes("combustible") &&
    usuario.permisosPestanas?.["combustible:historico"] !== false
  );
}
