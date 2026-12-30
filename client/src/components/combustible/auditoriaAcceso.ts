// client/src/components/combustible/auditoriaAcceso.ts
//
// Quién ve «Auditoría», sin React: App, el menú y «Gestión de operaciones» preguntan lo mismo.
//
// Solo el administrador: sus reportes sirven para controlar a quienes registran y el servidor se los entrega
// únicamente a él (requireRole en combustible.routes.ts). A otro perfil la pantalla le salía vacía y decía que
// «nadie redujo ningún control», sin haber recibido ningún dato. Un permiso puesto a mano no lo cambia.

export function puedeVerAuditoria(
  usuario:
    | { rol?: string; modulosPermitidos: string[]; permisosPestanas?: Record<string, boolean> }
    | null
    | undefined
): boolean {
  return (
    usuario?.rol === "admin" &&
    usuario.modulosPermitidos.includes("combustible") &&
    usuario.permisosPestanas?.["combustible:auditoria"] !== false
  );
}
