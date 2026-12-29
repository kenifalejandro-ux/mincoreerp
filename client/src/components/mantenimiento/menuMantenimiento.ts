// client/src/components/mantenimiento/menuMantenimiento.ts
//
// Qué lleva el menú lateral del ecosistema, sin React: los grupos, sus entradas y cuáles ya existen. Lo que
// todavía no está construido sale en su sitio con la marca «Pronto», como en la maqueta, y no se esconde.
//
// Autonomía: el ecosistema no exige ningún otro módulo. Las entradas de los módulos vecinos (Checklists,
// Órdenes de trabajo, Almacén, IPERC) solo se dibujan si la persona TIENE ese módulo, como lo hace la maqueta
// con los módulos que la empresa enciende; sin él, no hay entrada ni pantalla rota.
import type { SeccionDeRuta } from "./rutaMantenimiento";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo } from "../../modules/tieneModulo";

export type IconoDeMenu =
  | "centro"
  | "equipos"
  | "checklists"
  | "ordenes"
  | "preventivo"
  | "indicadores"
  | "historial"
  | "almacen"
  | "iperc"
  | "fatiga"
  | "jornadas";

export interface EntradaDelMenu {
  /** Una sección que ya existe (se abre) o un id propio de una que llega después. */
  id: string;
  label: string;
  icono: IconoDeMenu;
  /** Todavía no existe: se dibuja apagada con «Pronto». */
  pronto: boolean;
  /** Se muestra solo si la persona tiene este módulo. */
  requiereModulo?: string;
  /** Se muestra solo a estos perfiles (los que el servidor deja entrar). */
  soloPara?: (rol: string | undefined) => boolean;
}

export interface GrupoDelMenu {
  etiqueta: string;
  entradas: EntradaDelMenu[];
}

const GRUPOS: GrupoDelMenu[] = [
  {
    etiqueta: "Operación",
    entradas: [
      { id: "centro", label: "Centro de mantenimiento", icono: "centro", pronto: false },
      { id: "equipos", label: "Equipos", icono: "equipos", pronto: false },
      {
        id: "checklists",
        label: "Checklists",
        icono: "checklists",
        pronto: false,
        requiereModulo: "checklists",
      },
      {
        id: "fatiga",
        label: "Fatiga",
        icono: "fatiga",
        pronto: false,
        requiereModulo: "fatiga",
      },
      {
        id: "jornadas",
        label: "Jornadas",
        icono: "jornadas",
        pronto: false,
        requiereModulo: "checklists",
        soloPara: (rol) => rol === "admin" || rol === "supervisor_ssoma" || esLider(rol),
      },
      {
        id: "ordenes",
        label: "Órdenes de trabajo",
        icono: "ordenes",
        pronto: false,
        requiereModulo: "ordenes_trabajo",
      },
      { id: "preventivo", label: "Mantenimiento preventivo", icono: "preventivo", pronto: false },
    ],
  },
  {
    etiqueta: "Seguimiento",
    entradas: [
      { id: "indicadores", label: "Indicadores", icono: "indicadores", pronto: false },
      { id: "historial", label: "Historial", icono: "historial", pronto: true },
    ],
  },
  {
    etiqueta: "Recursos conectados",
    entradas: [
      {
        id: "almacen",
        label: "Almacén",
        icono: "almacen",
        pronto: false,
        requiereModulo: "repuestos",
      },
      {
        id: "iperc",
        label: "Seguridad · IPERC",
        icono: "iperc",
        pronto: false,
        requiereModulo: "iperc",
      },
    ],
  },
];

/** Las secciones que un perfil de vista restringida puede abrir; null = sin restricción. El líder ve solo su Centro, sus
 *  Indicadores, los Checklists, la Fatiga y el IPERC (suyos y de su equipo; el IPERC lo aprueba ahí) y las Jornadas de
 *  su equipo. El supervisor SSOMA ve además todo el proceso de seguridad: las órdenes que nacen de un checklist (el
 *  servidor decide cuáles). Sin Equipos, Preventivo ni Almacén. */
export function seccionesDelPerfil(rol: string | undefined | null): readonly string[] | null {
  if (esLider(rol)) return ["centro", "indicadores", "checklists", "fatiga", "jornadas", "iperc"];
  if (rol === "supervisor_ssoma")
    return ["centro", "indicadores", "checklists", "fatiga", "jornadas", "ordenes", "iperc"];
  return null;
}

/** ¿Este perfil puede abrir esta sección? */
export function puedeAbrirSeccion(rol: string | undefined | null, seccion: string): boolean {
  const permitidas = seccionesDelPerfil(rol);
  return permitidas === null || permitidas.includes(seccion);
}

/** Los grupos que esta persona ve: sin las entradas de módulos que no tiene y sin grupos que quedan vacíos. */
export function gruposDelMenu(
  usuario: { modulosPermitidos: string[]; rol?: string } | null | undefined
) {
  return GRUPOS.map((g) => ({
    ...g,
    entradas: g.entradas.filter((e) => {
      if (!puedeAbrirSeccion(usuario?.rol, e.id)) return false;
      if (e.soloPara && !e.soloPara(usuario?.rol)) return false;
      return !e.requiereModulo || tieneModulo(usuario, e.requiereModulo);
    }),
  })).filter((g) => g.entradas.length > 0);
}

/** ¿Esta entrada abre una pantalla? Solo las secciones que existen. */
export function esSeccion(id: string): id is SeccionDeRuta {
  return [
    "centro",
    "equipos",
    "checklists",
    "fatiga",
    "jornadas",
    "ordenes",
    "preventivo",
    "indicadores",
    "almacen",
    "iperc",
    "configuracion",
  ].includes(id);
}

/** La insignia numérica de una entrada, o null si no lleva. Equipos: las unidades de Operaciones por completar
 *  (0 sin Flota, el servidor lo decide). IPERC: las órdenes iniciadas sin IPERC autorizado. */
export function insigniaDe(
  id: string,
  porImportar: number,
  sinAutorizacion: number | null = null
): number | null {
  if (id === "equipos") return porImportar > 0 ? porImportar : null;
  if (id === "iperc")
    return sinAutorizacion !== null && sinAutorizacion > 0 ? sinAutorizacion : null;
  return null;
}

/** Lo que dice la insignia al lector de pantalla. */
export const textoDeInsignia = (id: string, n: number) =>
  id === "iperc" ? `${n} sin autorización` : `${n} por completar`;

/** Cuántos módulos vecinos comparten datos con el ecosistema hoy: Flota (el maestro de equipos), Almacén e IPERC
 *  (sus pantallas de recursos conectados). Los demás se cuentan cuando de verdad se integren. */
export function modulosIntegrados(usuario: { modulosPermitidos: string[] } | null | undefined) {
  return ["flota", "repuestos", "iperc"].filter((m) => tieneModulo(usuario, m)).length;
}
