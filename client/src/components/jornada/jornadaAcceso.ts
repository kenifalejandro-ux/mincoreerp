// client/src/components/jornada/jornadaAcceso.ts
//
// «Mi jornada»: el inicio del celular de los conductores (mina y ruta) y del líder de mina (maqueta
// maqueta_mobile_perfil_conductor_minero). Es lo que ven en lugar de la pantalla de Checklists de la oficina.
//
// Sin React, para probarlo y para que el menú pueda preguntarlo sin cargar la pantalla.

import { agruparEnJornadas, type Turno } from "./jornadaTurnos";
import { esLider } from "../../modules/rolesDeLider";

/** Los perfiles que entran por «Mi jornada»: el conductor de mina, el de ruta (#811) y el líder de mina. El resto
 *  sigue con la pantalla de Checklists de siempre. */
export function usaMiJornada(rol: string | undefined | null): boolean {
  return rol === "conductor_mina" || rol === "conductor_ruta" || esLider(rol);
}

/** El nombre de la entrada del menú: para ellos «Mi jornada»; para los demás, el del módulo. */
export function etiquetaDeEntrada(id: string, etiqueta: string, rol: string | undefined | null) {
  return id === "checklists" && usaMiJornada(rol) ? "Mi jornada" : etiqueta;
}

export interface ChecklistDeLaJornada {
  id: number;
  /** De quién es (la lista del servidor lo trae; el líder recibe también los de su equipo). */
  usuario_id?: string;
  equipo_id: number | null;
  placa_codigo: string | null;
  activo_texto: string | null;
  resultado: string;
  /** libre, no_sale, por_autorizar, autorizada o rechazada. */
  salida?: string | null;
  /** Quién decidió la salida, cuándo y por qué. */
  salida_por_nombre?: string | null;
  salida_en?: string | null;
  salida_motivo?: string | null;
  /** Cuándo lo firmó quien lo llenó; null = falta su firma. */
  firmada_en?: string | null;
  creado_en: string;
  /** Cuándo llegó, si se llenó sin señal. */
  recibido_en?: string | null;
  /** El que lo llenó es un líder de mina: su checklist lleva el visto bueno de SSOMA (#739). */
  de_lider?: boolean;
  /** Se llenó sin señal y sigue en el teléfono (ver enElTelefono.ts). */
  sin_enviar?: boolean;
  visto_bueno?: { firmado_en: string; por_nombre: string } | null;
  /** El líder de mina que firmó el checklist de su conductor; null = todavía no. */
  firma_lider?: { firmado_en: string; por_nombre: string } | null;
}

export type ColorDeEstado = "g" | "a" | "r" | "m";

export interface EstadoDeLaJornada {
  texto: string;
  color: ColorDeEstado;
}

/** El día en Lima (la mina trabaja con esa hora aunque el teléfono esté en otra), como «2026-12-18». */
export function diaEnLima(fecha: Date | string): string {
  return new Date(fecha).toLocaleDateString("en-CA", { timeZone: "America/Lima" });
}

/** Lo de la jornada abierta (#813): lo de `lista` desde que empezó. `otros` son las horas de los demás registros de la
 *  misma persona (fatiga, IPERC): la jornada empieza con el primero de cualquiera. Sin jornada abierta, nada. */
export function deLaJornada<T extends { creado_en: string }>(
  lista: readonly T[],
  ahora: Date,
  turnos: readonly Turno[],
  otros: readonly string[] = []
): T[] {
  const momentos = [...lista.map((x) => x.creado_en), ...otros];
  const ultima = agruparEnJornadas(momentos, (m) => m, turnos).pop();
  if (!ultima || ahora.getTime() >= ultima.fin) return [];
  return lista.filter((x) => new Date(x.creado_en).getTime() >= ultima.inicio);
}

/** Los de la jornada abierta, del más nuevo al más viejo. */
export function deHoy(
  lista: ChecklistDeLaJornada[],
  ahora: Date = new Date(),
  turnos: readonly Turno[] = [],
  otros: readonly string[] = []
): ChecklistDeLaJornada[] {
  return deLaJornada(lista, ahora, turnos, otros).sort(
    (a, b) => new Date(b.creado_en).getTime() - new Date(a.creado_en).getTime()
  );
}

/** Cómo deja la jornada un checklist; sin ninguno, «Sin checklist hoy». */
export function estadoDelChecklist(ultimo: ChecklistDeLaJornada | undefined): EstadoDeLaJornada {
  if (!ultimo) return { texto: "Sin checklist hoy", color: "m" };
  if (ultimo.resultado === "no_apta" || ultimo.salida === "no_sale") {
    return { texto: "Detenida: no sale", color: "r" };
  }
  if (ultimo.salida === "rechazada") return { texto: "Salida no autorizada", color: "r" };
  if (ultimo.salida === "por_autorizar") return { texto: "Esperando autorización", color: "a" };
  if (ultimo.salida === "autorizada") return { texto: "Salida autorizada", color: "g" };
  return {
    texto: ultimo.resultado === "observado" ? "Apta con observaciones" : "Apta: puede salir",
    color: "g",
  };
}

/** Cómo está la jornada según su checklist más reciente. */
export function estadoDeLaJornada(
  lista: ChecklistDeLaJornada[],
  ahora: Date = new Date(),
  turnos: readonly Turno[] = [],
  otros: readonly string[] = []
): EstadoDeLaJornada {
  return estadoDelChecklist(deHoy(lista, ahora, turnos, otros)[0]);
}

/** La unidad (o el activo) de un checklist, para mostrarla. */
export function unidadDe(c: Pick<ChecklistDeLaJornada, "placa_codigo" | "activo_texto">): string {
  return c.placa_codigo ?? c.activo_texto ?? "—";
}

export interface DecisionDeSalida {
  autorizada: boolean;
  titulo: string;
  por: string | null;
  en: string | null;
  motivo: string | null;
}

/** Lo que decidieron sobre la salida de la unidad de este checklist; null mientras no la decida nadie. */
export function decisionDeSalida(c: ChecklistDeLaJornada | undefined): DecisionDeSalida | null {
  if (c?.salida !== "autorizada" && c?.salida !== "rechazada") return null;
  const autorizada = c.salida === "autorizada";
  return {
    autorizada,
    titulo: `${autorizada ? "Autorizaron" : "No autorizaron"} la salida de ${unidadDe(c)}`,
    por: c.salida_por_nombre ?? null,
    en: c.salida_en ?? null,
    motivo: c.salida_motivo?.trim() || null,
  };
}

/** ¿Cambió la unidad? La unidad asignada hoy todavía no tiene checklist y ya se hizo otro: es el caso en que «Mi
 *  jornada» ofrece con claridad hacer el de la nueva unidad (#786). Devuelve esa unidad, o null si no hay cambio:
 *  sin checklist de hoy, sin unidad asignada, o con la asignada ya revisada. Los demás casos se llegan por «Más
 *  opciones», colapsado, para que nadie llene checklists de más. */
export function unidadCambiada(
  hoy: (Pick<ChecklistDeLaJornada, "equipo_id"> & { placa_codigo?: string | null })[],
  asignada: { equipo_id: number; placa_codigo: string } | null
): { equipo_id: number; placa_codigo: string } | null {
  if (hoy.length === 0 || !asignada) return null;
  // La copia del teléfono no trae el id del equipo, solo su placa.
  return hoy.some(
    (c) => c.equipo_id === asignada.equipo_id || c.placa_codigo === asignada.placa_codigo
  )
    ? null
    : asignada;
}
