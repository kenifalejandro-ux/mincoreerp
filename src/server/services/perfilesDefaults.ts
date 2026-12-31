/** src/server/services/perfilesDefaults.ts
 *
 * Con qué arranca cada PERFIL. Es la traducción a código de la matriz
 * robusta de visibilidad (profile_user.xlsx, hojas "Matriz robusta" y
 * "Acciones por perfil"), y es un punto de PARTIDA, no un límite: el admin
 * del tenant lo ajusta después desde Administración → Configuración, y el
 * dueño de la plataforma puede hacer lo mismo desde el panel central.
 *
 * Vive aparte de permisosTenant/auth a propósito: los dos lo necesitan (uno
 * al dar de alta, el otro al cambiar de perfil) y tenerlo en cualquiera de
 * ellos cerraría un ciclo de imports entre ambos.
 *
 * El reparto de PESTAÑAS dentro de cada módulo vive en
 * permisosPestanas.service.ts (`defaultsDeRol`); acá está solo el nivel con
 * el que se entra a cada módulo.
 */
import { esLider, ROLES_DE_LIDER } from "../shared/utils/rolesDeLider";
import type { UsuarioPayload } from "./auth.service";

export type NivelModulo = "operar" | "consultas";

/** - Admin y Operador operan todo lo que la empresa tenga contratado.
 *    Administración y Facturación no son módulos del registry y se cortan
 *    por rol en otro lado (ver App.tsx y facturacion.ts).
 *  - Lectura consulta todo y nunca opera: el nivel es lo que de verdad le
 *    bloquea el POST/PUT/DELETE en `requireNivelParaEscribir`.
 *  - Los tres perfiles de cancha (grifero, conductor de ruta y encargado de
 *    urea) solo entran a Combustible; el resto de módulos ni les aparece.
 *    El conductor de ruta suma Viajes ("Mi viaje") y, para «Mi jornada»
 *    (#811), Checklists y Fatiga. */
export function moduloPorDefectoDeRol(
  rol: UsuarioPayload["rol"],
  modulo: string
): { asignado: boolean; nivel: NivelModulo } {
  if (rol === "lectura") return { asignado: true, nivel: "consultas" };
  if (rol === "admin" || rol === "operador") return { asignado: true, nivel: "operar" };
  if (
    modulo === "firmas" &&
    [
      "conductor_mina",
      "conductor_ruta",
      ...ROLES_DE_LIDER,
      "supervisor_ssoma",
      "mecanico",
      "operario",
    ].includes(rol)
  ) {
    return { asignado: true, nivel: "operar" };
  }
  // El conductor de ruta también entra a Viajes ("Mi viaje") y llena su fatiga y su checklist (#811). Vale para los
  // que se dan de alta; a los que ya existen se los activa el administrador, persona por persona.
  if (rol === "conductor_ruta" && ["viajes", "checklists", "fatiga"].includes(modulo)) {
    return { asignado: true, nivel: "operar" };
  }
  // El mecánico trabaja sus órdenes; el operario (0202) sigue sin otros módulos: ver MODULOS_POR_ROL en auth.service.ts.
  if (rol === "mecanico") return { asignado: modulo === "ordenes_trabajo", nivel: "operar" };
  // Solo Combustible, para sus tanquetas (0229).
  if (rol === "operario") return { asignado: modulo === "combustible", nivel: "operar" };
  // Los perfiles del flujo de mina consultan sus Órdenes de trabajo; Checklists sigue operando.
  if (rol === "conductor_mina" || esLider(rol)) {
    if (modulo === "checklists") return { asignado: true, nivel: "operar" };
    // Fatiga (#731): el conductor y el líder llenan la suya; ven lo suyo (y el líder lo de su gente).
    if (modulo === "fatiga") return { asignado: true, nivel: "operar" };
    if (rol === "conductor_mina" && modulo === "combustible")
      return { asignado: true, nivel: "operar" };
    if (modulo === "ordenes_trabajo") return { asignado: true, nivel: "consultas" };
    if (esLider(rol) && modulo === "mantenimiento") return { asignado: true, nivel: "consultas" };
    // IPERC (#771): el conductor y el líder llenan el suyo en el celular; el líder además aprueba el de su gente (ver
    // iperc.aprobacion.ts). Ninguno arma uno a mano ni lo borra: lo cierra el controlador.
    if (modulo === "iperc") return { asignado: true, nivel: "operar" };
    return { asignado: false, nivel: "operar" };
  }
  if (rol === "supervisor_ssoma") {
    // Todo en consulta: ve los checklists de todos para seguir el flujo, las órdenes que nacen de un checklist y el
    // IPERC, pero no llena ni firma nada por defecto (el administrador le da más, persona por persona).
    // La excepción es IPERC (#771): ahí opera, porque crea y aprueba las líneas base (los peligros y controles de cada
    // tarea). Aun así no llena un IPERC: la ruta de llenado no es suya.
    const asignado = ["mantenimiento", "checklists", "ordenes_trabajo", "iperc", "fatiga"].includes(
      modulo
    );
    return { asignado, nivel: modulo === "iperc" ? "operar" : "consultas" };
  }
  // Jefe de mantenimiento: opera las órdenes y el preventivo (en Mantenimiento, equipos y áreas siguen siendo de
  // admin y operador) y consulta Almacén. El administrador puede cambiar el nivel persona por persona.
  if (rol === "jefe_mantenimiento") {
    if (modulo === "ordenes_trabajo" || modulo === "mantenimiento") {
      return { asignado: true, nivel: "operar" };
    }
    return { asignado: modulo === "repuestos", nivel: "consultas" };
  }
  return { asignado: modulo === "combustible", nivel: "operar" };
}
