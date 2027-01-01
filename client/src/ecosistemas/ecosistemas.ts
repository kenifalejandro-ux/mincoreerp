// client/src/ecosistemas/ecosistemas.ts
//
// Registro central de los ecosistemas de MinCoreERP.
//
// Un ecosistema es un espacio independiente dentro del ERP:
// - Menú propio.
// - Cabecera propia.
// - Identidad visual propia.
// - Dirección propia.
// - Control de acceso independiente.
//
// App.tsx, el menú y los tests consultan este registro.
// Para agregar un ecosistema nuevo, basta con declararlo aquí
// y conectar su módulo correspondiente.
//
// IMPORTANTE:
// - Un ecosistema no exige ningún otro módulo.
// - puedeVer() evalúa únicamente los módulos propios. «Operaciones» no tiene módulo en el servidor: reúne pantallas
//   de Flota, Viajes y Combustible, y sus pestañas llevan nombre propio (`operaciones:…`) para no llevarse las de
//   esos módulos, que el personal de campo sigue usando desde el menú del ERP.
// - Las pestañas internas gestionan sus dependencias por separado.
// - La seguridad real también debe validarse en el backend.

import { puedeVerMantenimiento } from "../components/mantenimiento/mantenimientoAcceso";
import { PREFIJO_DE_RUTA as PREFIJO_DE_MANTENIMIENTO } from "../components/mantenimiento/rutaMantenimiento";
import { puedeVerOperaciones } from "../components/operaciones/operacionesAcceso";
import { PREFIJO_DE_RUTA as PREFIJO_DE_OPERACIONES } from "../components/operaciones/rutaOperaciones";
import { puedeVerProveedores } from "../components/proveedores/proveedoresAcceso";
import { PREFIJO_DE_RUTA as PREFIJO_DE_PROVEEDORES } from "../components/proveedores/rutaProveedores";

// -----------------------------------------------------------------------------
// TIPOS
// -----------------------------------------------------------------------------

type UsuarioDeEcosistema =
  | {
      modulosPermitidos: string[];
      rol?: string;
    }
  | null
  | undefined;

/**
 * Íconos disponibles para los ecosistemas.
 * Se resuelven centralmente desde iconos.ts.
 */
export type NombreDeIcono = "edificio" | "panel" | "herramienta" | "engranaje" | "ruta";

/**
 * Identidad cromática de cada ecosistema.
 *
 * lima     -> Proveedores
 * naranja  -> Gestión de Flotas / Mantenimiento
 * azul     -> Operaciones
 */
export type AcentoDeEcosistema = "lima" | "naranja" | "azul";

/**
 * Cada elemento del submenú representa una pestaña interna.
 */
export interface EntradaDeSubmenu {
  readonly tab: string;
  readonly label: string;
  readonly icono: NombreDeIcono;
  readonly imagen?: string;
}

/**
 * Definición completa de un ecosistema.
 */
export interface DefinicionDeEcosistema {
  /** Identificador único del ecosistema. */
  readonly id: string;

  /** Nombre que aparece en la pantalla de carga y en el menú. */
  readonly titulo: string;

  /** Imagen de identidad visual del ecosistema. */
  readonly imagen?: string;

  /** La misma imagen en miniatura (96×54), escrita acá: se pinta desde el primer instante, mientras llega la
   *  grande. Al cambiar la imagen hay que volver a generarla. */
  readonly vistaPrevia?: string;

  /** Ícono principal. */
  readonly icono: NombreDeIcono;

  /** Color identificativo del ecosistema. */
  readonly acento?: AcentoDeEcosistema;

  /**
   * Módulos que pertenecen a este ecosistema.
   * No son dependencias obligatorias.
   */
  readonly modulos: readonly string[];

  /** Prefijo de las direcciones del ecosistema. */
  readonly prefijoDeRuta: string;

  /** Pestaña inicial al entrar. */
  readonly pestaniaDeEntrada: string;

  /** Elementos del menú interno. */
  readonly submenu: readonly EntradaDeSubmenu[];

  /**
   * Pestañas del menú del ERP que ya viven dentro de este ecosistema: a quien puede verlo, el menú deja de
   * mostrárselas. Los demás perfiles las conservan.
   */
  readonly trasladadas?: readonly string[];

  /** Identificador de novedad, si corresponde. */
  readonly novedad?: string;

  /**
   * Determina si el usuario puede acceder al ecosistema.
   * Evalúa únicamente los módulos propios.
   */
  readonly puedeVer: (usuario: UsuarioDeEcosistema) => boolean;
}

// -----------------------------------------------------------------------------
// REGISTRO CENTRAL DE ECOSISTEMAS
// -----------------------------------------------------------------------------

export const ECOSISTEMAS = [
  {
    id: "proveedores",
    titulo: "Gestión de proveedores",

    imagen: "/ecosistemas/ecosistema_vendor.webp",
    vistaPrevia:
      "data:image/webp;base64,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",
    icono: "edificio",
    acento: "lima",

    modulos: ["proveedores"],

    prefijoDeRuta: PREFIJO_DE_PROVEEDORES,

    pestaniaDeEntrada: "proveedores:centro",

    submenu: [
      {
        tab: "proveedores:centro",
        label: "Centro de administración",
        icono: "panel",
      },
    ],

    novedad: "gestion-proveedores-2026-11",

    puedeVer: puedeVerProveedores,
  },

  {
    id: "mantenimiento",
    titulo: "Gestión de mantenimiento",

    imagen: "/ecosistemas/ecosistema_mantenimiento.webp",
    vistaPrevia:
      "data:image/webp;base64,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",
    icono: "engranaje",
    acento: "naranja",

    // Actualmente vive aquí su módulo propio.
    // Checklists y Órdenes de trabajo podrán incorporarse posteriormente
    // sin convertirse en requisitos para acceder al ecosistema.
    modulos: ["mantenimiento"],

    prefijoDeRuta: PREFIJO_DE_MANTENIMIENTO,

    pestaniaDeEntrada: "mantenimiento:centro",

    submenu: [
      {
        tab: "mantenimiento:centro",
        label: "Centro de mantenimiento",
        icono: "herramienta",
      },
    ],

    novedad: "gestion-mantenimiento-2026-11",

    puedeVer: puedeVerMantenimiento,
  },

  {
    id: "operaciones",
    titulo: "Gestión de operaciones",

    imagen: "/ecosistemas/ecosistema_operaciones.webp",
    vistaPrevia:
      "data:image/webp;base64,UklGRggFAABXRUJQVlA4IPwEAAAwFwCdASpgADYAPt1YokyopSMiMBv7URAbiWwAr7dtSOC2vlB3cKA3WB6T+S8Mccdd3Lm1CbS6ppFduEvwgQfEHJ5D2bV2/xXb1WhGFqL+E8ZzfGww7rzC/JtvNHoMLVP7TVDtfhpW7WbdzgqXC4v7SIpIpqgGFJH8tepNEijuiwlLVfbDtc3gANdj2n3E4WR0fzCVFYy5Qf0Y7scmo3mSwdPTULljip6bew1CAlnqZ4+ibbJr/d1C/juFTywgRTc20AD+54Bv+qlhyIpRpQTvhlLyFJJf/jWU5+Us1mi38LbLzRZT4HyD+VtqTqOwlg+UVaR6QS/W/MoXFS7eNuB5eMHyblprl6U26zi3Z1brCHlGTm+ys1zyZ+UVPB7WEwMrcLjvpRcXVfAp2R+XjS0tLsXhX6XB6+M8rTCRpgLBheTNwzJgkS06ye7GDvuHrfeuYOI5jt9eoWfdgeOz9Dc/+bHiLdapMd5tdhbBsNI3TI/0ZAN7eYYYyj09eihTXTqCVqP4YLrv5wU0rWy//T9EjngBN0Xo4vjL4oF8iBdvj0bcZJvszQ+Q+R7FD1u8VMwkxCoJ3m9SWmUqzCj8BXIs0D2xTFURbGitPKoWEcqZ/iyXweKczLlI/WDGUkpnvwquCLEBMF1m11esOtIVCBceYhvi2GedWrT2Dv+eVvafcY1FE54N0Hs3Q2Hrv728ZRxtVODkKW6yyX1tNvFGTYJP0oqeOivNYIHnJmTLZISrhA99I62XodPfu6aYgXheRVDEovRj5GjZHUn7rNP+0Lw+uxQpZNyLPG809+02hU0nj3LCq6CQFj7ym0Il+bH/strcqG2fTWK48LVLLDmP5Pi/eepaZMXF0jzLdP0Qv9KiiRqk92H9YpIuacmTqGEYfXqmwL+iId2V5CQ5RKtmvdilb9lqDQ9+sR3YbLtsLN2bKHse+lHs6pvdtObygxNOBD2hwDtRkyJCPEscX4YV8BiJGIJTzcafmQI3GiNxFgsnDEsn/Z5Q4inVJeVXoYEuADE0JWEd1SCRjlp6KgNyxUn8eN1gm9lbBtCrL7HX6qJA0jU83BaX5aWFgJ+OtjzDxil7BpUKsNtk7JMxJoJPPScrOmU+HRttK638rQJaIJzGIsEabCe7hrgctnwjoJl4eqAASXDkV7UFjf210zTsokWLtA59iSHgVO57DMRpG7UoUIEifEJBO2AoPuiSxxLsfErvhFlaiogv35C2Qwce51ewdcEIPKcMHy0oeYIy0wFC1uZowp6WDxSzB42KehOtWsuYyFRNUxgHVWgC4j1L4BuMkOSInFLuWK1F+o+uFK2gKVZx4E9HDrdZhvw6/1eTYwHZwIR9vzoZ3BdMJG3myEBMgJMyTuArj1SBnSLTqe4XEPcABE+bT87mtT5hM65IWsCPJl8yGTTxNMqfVLK05hik4kFGUJz3O9F1PAY9h1Q2TWvqCo+fzZXnpNONih+JC/vtOMs3KcmmFP2qgXjcWRe+6RIjEO2SK7yJYf3g6QSLdweqJQ0iVIy6cBHtpbkzhuYv8C/XdkCo1Mo6t6/URym1oxw6lFfpbno5UejN+IEcfH+2Oi3golCdLl4rc5AHw+BiVUPWHyHgjBjBwemBsHA7TD6zAO5EWOXBKuoJjpFfOPg8E2OYjnnXU8pffk2Q4/tEPUH/YxaAnC0AqPBoACjyOh2hKYGzz/rtAAAA",
    icono: "ruta",
    acento: "azul",

    // Módulo solo del cliente (ver modules/registry.tsx): no se contrata ni se asigna.
    modulos: ["operaciones"],

    prefijoDeRuta: PREFIJO_DE_OPERACIONES,

    pestaniaDeEntrada: "operaciones:centro",

    submenu: [
      {
        tab: "operaciones:centro",
        label: "Centro de operaciones",
        icono: "panel",
      },
    ],

    trasladadas: [
      "combustible:historico",
      "combustible:auditoria",
      "combustible:bitacora",
      "combustible:precios",
      "combustible:cisternas",
      // «combustible» a secas es la pestaña «Tanques».
      "combustible",
      "combustible:tanquetas",
      "combustible:urea",
      "combustible:compra_ruta",
    ],

    novedad: "gestion-operaciones-2026-12",

    puedeVer: puedeVerOperaciones,
  },
] as const satisfies readonly DefinicionDeEcosistema[];

// -----------------------------------------------------------------------------
// UTILIDADES
// -----------------------------------------------------------------------------

/**
 * Obtiene el módulo detrás de una pestaña.
 *
 * Ejemplo:
 * "combustible:urea" -> "combustible"
 */
export function moduloDeLaPestana(tab: string): string {
  const tabNormalizada = tab.trim();
  const separador = tabNormalizada.indexOf(":");

  return (separador === -1 ? tabNormalizada : tabNormalizada.slice(0, separador)).trim();
}

/**
 * Obtiene el ecosistema al que pertenece un módulo.
 */
export function ecosistemaDeModulo(
  moduloId: string,
  ecosistemas: readonly DefinicionDeEcosistema[] = ECOSISTEMAS
): DefinicionDeEcosistema | undefined {
  return ecosistemas.find((ecosistema) => ecosistema.modulos.includes(moduloId));
}

/**
 * Obtiene el ecosistema al que pertenece una pestaña.
 */
export function ecosistemaDeLaPestana(
  tab: string,
  ecosistemas: readonly DefinicionDeEcosistema[] = ECOSISTEMAS
): DefinicionDeEcosistema | undefined {
  return ecosistemaDeModulo(moduloDeLaPestana(tab), ecosistemas);
}

/**
 * Normaliza una dirección para realizar comparaciones.
 *
 * Ejemplos:
 * "/proveedores/"       -> "/proveedores"
 * "proveedores"         -> "/proveedores"
 * "/proveedores/?x=1"   -> "/proveedores"
 */
function normalizarRuta(ruta: string): string {
  const sinParametros = (ruta.split(/[?#]/, 1)[0] ?? "").trim();

  const conBarraInicial = sinParametros.startsWith("/") ? sinParametros : `/${sinParametros}`;

  const sinBarraFinal = conBarraInicial.replace(/\/+$/, "");

  return sinBarraFinal || "/";
}

/**
 * Determina el ecosistema dueño de una dirección.
 *
 * El prefijo debe representar un segmento completo.
 *
 * Ejemplos:
 * /proveedores                  -> proveedores
 * /proveedores/directorio/3     -> proveedores
 * /proveedores/                 -> proveedores
 * /proveedoresX                 -> undefined
 */
export function ecosistemaDeLaRuta(
  pathname: string,
  ecosistemas: readonly DefinicionDeEcosistema[] = ECOSISTEMAS
): DefinicionDeEcosistema | undefined {
  const ruta = normalizarRuta(pathname);

  return ecosistemas.find((ecosistema) => {
    const prefijo = normalizarRuta(ecosistema.prefijoDeRuta);

    return ruta === prefijo || (prefijo !== "/" && ruta.startsWith(`${prefijo}/`));
  });
}

/**
 * El ecosistema donde ya vive una pestaña del menú del ERP, para esta persona.
 */
export function ecosistemaQueLaTraslado(
  tab: string,
  usuario: UsuarioDeEcosistema,
  ecosistemas: readonly DefinicionDeEcosistema[] = ECOSISTEMAS
): DefinicionDeEcosistema | undefined {
  return ecosistemas.find(
    (ecosistema) => ecosistema.trasladadas?.includes(tab) && ecosistema.puedeVer(usuario)
  );
}

/**
 * ¿Esta pestaña del menú del ERP ya vive dentro de un ecosistema, para esta persona?
 */
export function pestaniaTrasladada(
  tab: string,
  usuario: UsuarioDeEcosistema,
  ecosistemas: readonly DefinicionDeEcosistema[] = ECOSISTEMAS
): boolean {
  return ecosistemaQueLaTraslado(tab, usuario, ecosistemas) !== undefined;
}

/**
 * Obtiene todos los módulos que pertenecen a ecosistemas.
 *
 * Se conserva el orden de declaración y se evitan duplicados.
 */
export function modulosDeEcosistemas(
  ecosistemas: readonly DefinicionDeEcosistema[] = ECOSISTEMAS
): string[] {
  return [...new Set(ecosistemas.flatMap((ecosistema) => ecosistema.modulos))];
}

/** Las imágenes de las pantallas de carga de los ecosistemas que esta persona puede abrir. */
export function imagenesDeEcosistemas(
  usuario: Parameters<DefinicionDeEcosistema["puedeVer"]>[0],
  ecosistemas: readonly DefinicionDeEcosistema[] = ECOSISTEMAS
): string[] {
  return ecosistemas.flatMap((e) => (e.imagen && e.puedeVer(usuario) ? [e.imagen] : []));
}
