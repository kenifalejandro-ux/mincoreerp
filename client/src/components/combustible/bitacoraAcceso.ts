// client/src/components/combustible/bitacoraAcceso.ts
//
// Quién ve «Bitácora», sin React: App, el menú y «Gestión de operaciones» preguntan lo mismo.
//
// Administrador y operador: el servidor se la entrega solo a ellos (requireRole en combustible.routes.ts). A otro
// perfil la pantalla le salía vacía y decía «Todavía no hay movimientos», sin haber recibido ningún dato. Un
// permiso puesto a mano no lo cambia.

const PERFILES_DE_BITACORA: readonly string[] = ["admin", "operador"];

export function puedeVerBitacora(
  usuario:
    | { rol?: string; modulosPermitidos: string[]; permisosPestanas?: Record<string, boolean> }
    | null
    | undefined
): boolean {
  return (
    !!usuario &&
    PERFILES_DE_BITACORA.includes(usuario.rol ?? "") &&
    usuario.modulosPermitidos.includes("combustible") &&
    usuario.permisosPestanas?.["combustible:bitacora"] !== false
  );
}
