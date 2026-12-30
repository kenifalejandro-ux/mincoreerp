// client/src/components/operaciones/operacionesAcceso.ts
//
// Quién ve el ecosistema «Gestión de operaciones», sin React.
//
// Va por perfil: es el espacio de la oficina. Los perfiles de campo y los de los demás equipos conservan su menú de
// siempre. No es un módulo del servidor: lo abre tener cualquiera de los módulos cuyas pantallas reúne.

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
