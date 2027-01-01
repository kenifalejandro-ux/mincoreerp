// client/src/components/iperc/ipercCelular.ts
//
// El IPERC que el conductor y el líder de mina llenan en el celular (#771), sin React para probarlo. Parte de una línea
// base APROBADA (los peligros y controles los define el supervisor); la persona responde cada peligro («Comprendo y
// cumpliré») y firma. El sistema nunca marca por ella: el envío se apaga hasta que cada peligro tenga su respuesta.
import {
  faltanPorVerificar,
  gruposAResponder,
  type Clasificacion,
  type OtrosTextos,
  type Verificacion,
} from "./formatoSic013";
import type { Ocultos } from "./queSeMuestra";
import { perfilDeTarea } from "./quienLaHace";
import type { Salida } from "./salida";
import { apiFetch } from "../../services/apiClient";

export interface PeligroParaLlenar {
  id: number;
  etapa_actividad: string;
  peligro: string;
  riesgo: string;
  medidas_control: string;
  /** La evaluación 5×5 de la línea base aprobada (ranking 1-25 y banda A/M/B), inicial y residual. */
  ranking_inicial: number;
  banda_inicial: string;
  ranking_residual: number;
  banda_residual: string;
}

export interface TareaParaLlenar {
  id: number;
  proceso_actividad: string;
  area_frente: string | null;
  items: PeligroParaLlenar[];
  /** SSOMA permite reutilizar lo de la última vez en esta tarea (#836). */
  usar_ultima?: boolean;
  /** Los riesgos y el EPP que SSOMA no muestra en esta tarea (#837), y desde cuándo. */
  ocultos?: Ocultos;
  ocultos_en?: string | null;
  /** Cuándo cambió quién hace la tarea (#832); null = nunca. */
  perfiles_en?: string | null;
}

export interface IpercDeLaPersona {
  id: number;
  fecha: string;
  area_frente: string;
  estado: "borrador" | "aprobado" | "rechazado";
  creado_en: string;
  origen?: string;
  /** Cuándo firmó quien lo llenó; null = la firma está pendiente. */
  firmada_en: string | null;
  linea_base_id: number | null;
  /** Si el conductor de mina puede empezar, y por qué no (#803). null = no es de un conductor, o es anterior. */
  salida?: Salida | null;
  salida_motivos?: string[] | null;
  motivo_rechazo?: string | null;
  aprobado_por_nombre?: string | null;
  aprobado_en?: string | null;
  /** Se llenó sin señal y sigue en el teléfono (ver copiaDeIperc.ts). */
  sin_enviar?: boolean;
}

/** Lo que cambia la lista de IPERC o las tareas para llenar: la pantalla los escucha en vivo (ver useEnVivo). */
export const EVENTOS_DE_IPERC = [
  "iperc.creado",
  "iperc.estado_cambiado",
  "iperc.eliminado",
  "iperc.firmado",
] as const;
export const EVENTOS_DE_LINEA_BASE = [
  "iperc.linea_base_creada",
  "iperc.linea_base_reevaluada",
  "iperc.linea_base_estado_cambiado",
  "iperc.linea_base_eliminada",
  "iperc.linea_base_usar_ultima",
  "iperc.linea_base_que_se_muestra",
  "iperc.linea_base_quien_la_hace",
  "iperc.linea_base_corregida",
] as const;

/** Las líneas base aprobadas que hace este perfil, con sus peligros. null = no se pudo leer (sin señal y sin copia
 *  guardada, o la copia es de otra persona con otro perfil que usó este teléfono). */
export async function leerTareasParaLlenar(
  rol: string | undefined
): Promise<TareaParaLlenar[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc/para-llenar");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    // Una copia de antes de #832 no trae `perfil`: sirve igual.
    if (cuerpo.perfil && cuerpo.perfil !== perfilDeTarea(rol)) return null;
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** Los IPERC de la persona (el servidor ya entrega solo lo suyo). null = no se pudo leer. */
export async function leerMisIperc(): Promise<IpercDeLaPersona[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc?pageSize=20");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** «Comprendo y cumpliré», por peligro: id del peligro → lo marcó. */
export type Comprendidos = Record<number, boolean>;

/** La cabecera del formato que la persona llena: lo que el papel pide antes de la tabla de peligros. */
export interface DatosDelTrabajo {
  lugar: string;
  clasificacion: Clasificacion | "";
  /** «Indicar el PETS»: texto libre mientras no haya catálogo de PETS. */
  pets: string;
  /** «Además del PETS requiere PETAR»: null = sin responder (no se premarca). */
  requierePetar: boolean | null;
  ordenTrabajo: string;
  equipos: string;
  herramientas: string;
  materiales: string;
}

export const DATOS_VACIOS: DatosDelTrabajo = {
  lugar: "",
  clasificacion: "",
  pets: "",
  requierePetar: null,
  ordenTrabajo: "",
  equipos: "",
  herramientas: "",
  materiales: "",
};

/** ¿Está completa la cabecera? Lugar, clasificación y PETAR sí/no son obligatorios; lo demás se llena si aplica. */
export const datosCompletos = (d: DatosDelTrabajo) =>
  d.lugar.trim() !== "" && d.clasificacion !== "" && d.requierePetar !== null;

/** ¿Se puede enviar? Hay tarea, la cabecera completa, cada peligro respondido y cada verificación respondida. Sin huecos. */
export function puedeEnviarIperc(
  tarea: TareaParaLlenar | null,
  datos: DatosDelTrabajo,
  comprendidos: Comprendidos,
  verificacion: Verificacion,
  otros: OtrosTextos = {}
): boolean {
  if (!tarea || tarea.items.length === 0 || !datosCompletos(datos)) return false;
  if (faltanPorVerificar(verificacion, datos.requierePetar, otros) > 0) return false;
  return tarea.items.every((p) => comprendidos[p.id] === true);
}

/** Cuántos peligros faltan por responder. */
export const faltanPorResponder = (tarea: TareaParaLlenar, comprendidos: Comprendidos) =>
  tarea.items.filter((p) => comprendidos[p.id] !== true).length;

/** El cuerpo que se envía. El servidor copia los textos de la línea base: aquí solo viajan los ids y las respuestas. */
export function cuerpoDelIperc(
  tarea: TareaParaLlenar,
  datos: DatosDelTrabajo,
  comprendidos: Comprendidos,
  verificacion: Verificacion,
  clienteUuid: string,
  iniciadoEn: string,
  otros: OtrosTextos = {}
) {
  const opcional = (t: string) => (t.trim() === "" ? undefined : t.trim());
  return {
    cliente_uuid: clienteUuid,
    origen: "celular" as const,
    tipo: "continuo" as const,
    // El ÁREA del formato sale de la línea base; si no la trae, vale el lugar.
    area_frente: (tarea.area_frente ?? "").trim() || datos.lugar.trim(),
    lugar: datos.lugar.trim(),
    clasificacion: datos.clasificacion || undefined,
    pets: opcional(datos.pets),
    requiere_petar: datos.requierePetar ?? undefined,
    orden_trabajo: opcional(datos.ordenTrabajo),
    equipos_usados: opcional(datos.equipos),
    herramientas_usadas: opcional(datos.herramientas),
    materiales_usados: opcional(datos.materiales),
    // Si no lleva PETAR, las respuestas de ese grupo no viajan aunque se hayan tocado antes.
    verificacion: Object.fromEntries(
      gruposAResponder(datos.requierePetar)
        .filter((g) => verificacion[g.id])
        .map((g) => [g.id, verificacion[g.id]])
    ),
    // Lo escrito en las líneas «Otros:»; solo las que tienen texto y corresponden a un grupo que se respondió.
    verificacion_otros: Object.fromEntries(
      gruposAResponder(datos.requierePetar)
        .filter((g) => (otros[g.id] ?? "").trim() !== "")
        .map((g) => [g.id, otros[g.id].trim()])
    ),
    linea_base_id: tarea.id,
    // Con qué lista de perfiles llenó: si cambió mientras no tenía señal, el servidor igual lo recibe.
    perfiles_vistos_en: tarea.perfiles_en ?? null,
    iniciado_en: iniciadoEn,
    items: tarea.items.map((p) => ({
      linea_base_item_id: p.id,
      comprendido: comprendidos[p.id] === true,
    })),
  };
}

/** Cómo se ve el estado de un IPERC para quien lo llenó. */
export function estadoDelIperc(
  i: Pick<IpercDeLaPersona, "estado" | "firmada_en" | "sin_enviar"> & { salida?: Salida | null }
): {
  texto: string;
  color: "g" | "a" | "r";
} {
  if (i.sin_enviar) return { texto: "Falta enviar", color: "a" };
  if (i.estado === "aprobado") return { texto: "Aprobado", color: "g" };
  if (i.estado === "rechazado") return { texto: "Rechazado", color: "r" };
  if (i.salida === "no_sale") return { texto: "No sale", color: "r" };
  if (!i.firmada_en) return { texto: "Falta tu firma", color: "a" };
  if (i.salida === "sale") return { texto: "Firmado", color: "g" };
  return { texto: "Esperando aprobación", color: "a" };
}

/** Lo mismo para la lista de la laptop, donde lo lee otra persona. undefined = el estado tal cual. Solo al llenado en el
 *  celular se le pide la firma de quien lo llenó; el de oficina se aprueba sin ella. */
export function textoDelBorrador(
  i: Pick<IpercDeLaPersona, "estado"> & {
    firmada_en?: string | null;
    origen?: string | null;
    salida?: Salida | null;
  },
  conFirmas: boolean
): string | undefined {
  if (i.estado !== "borrador") return undefined;
  if (i.salida === "no_sale") return "Por corregir";
  if (conFirmas && i.origen === "celular" && !i.firmada_en) return "Falta su firma";
  return "Por aprobar";
}

/** La cabecera de un IPERC guardado, como la usa el formulario. */
function datosDelIperc(i: {
  lugar?: string | null;
  clasificacion?: Clasificacion | null;
  pets?: string | null;
  requiere_petar?: boolean | null;
  orden_trabajo?: string | null;
  equipos_usados?: string | null;
  herramientas_usadas?: string | null;
  materiales_usados?: string | null;
}): DatosDelTrabajo {
  return {
    lugar: i.lugar ?? "",
    clasificacion: i.clasificacion ?? "",
    pets: i.pets ?? "",
    requierePetar: i.requiere_petar ?? null,
    ordenTrabajo: i.orden_trabajo ?? "",
    equipos: i.equipos_usados ?? "",
    herramientas: i.herramientas_usadas ?? "",
    materiales: i.materiales_usados ?? "",
  };
}

// ── Como la última vez (#836) ───────────────────────────────────────────────────────────────────────────────────────

/** Lo que la persona registró la última vez en una tarea. Los peligros NO vienen: se confirman cada día. */
export interface UltimoRegistro {
  lineaBaseId: number;
  fecha: string;
  /** false = el último fue rechazado: no se copia. */
  sirve: boolean;
  datos: DatosDelTrabajo;
  verificacion: Verificacion;
  otros: OtrosTextos;
  /** Guardado sin señal, todavía en la cola del teléfono. */
  pendiente?: boolean;
}

/** null = no se pudo leer (sin señal). */
export async function leerUltimos(): Promise<UltimoRegistro[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc/ultimos");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    if (!Array.isArray(cuerpo.data)) return null;
    return cuerpo.data.map(
      (
        i: Parameters<typeof datosDelIperc>[0] & {
          linea_base_id: number;
          creado_en: string;
          sirve: boolean;
          verificacion?: Verificacion | null;
          verificacion_otros?: OtrosTextos | null;
        }
      ) => ({
        lineaBaseId: i.linea_base_id,
        fecha: i.creado_en,
        sirve: i.sirve,
        datos: datosDelIperc(i),
        verificacion: i.verificacion ?? {},
        otros: i.verificacion_otros ?? {},
      })
    );
  } catch {
    return null;
  }
}

/** Lo del servidor manda, salvo lo que este teléfono guardó después sin señal y todavía no llegó. */
export function juntarUltimos(
  delServidor: UltimoRegistro[],
  delTelefono: UltimoRegistro[]
): UltimoRegistro[] {
  const porTarea = new Map(delServidor.map((u) => [u.lineaBaseId, u]));
  for (const u of delTelefono.filter((x) => x.pendiente)) {
    const enServidor = porTarea.get(u.lineaBaseId);
    if (!enServidor || Date.parse(enServidor.fecha) < Date.parse(u.fecha)) {
      porTarea.set(u.lineaBaseId, u);
    }
  }
  return [...porTarea.values()];
}

/**
 * ¿Se ofrece «Como la última vez»? Solo si SSOMA lo permite en la tarea, fue rutinaria, sirve y está completo. Si SSOMA
 * cambió después lo que se muestra (#837), esa vez se llena completo: puede haber algo que la persona no vio.
 */
export function sePuedeCopiar(u: UltimoRegistro, tarea: TareaParaLlenar): boolean {
  return (
    tarea.usar_ultima === true &&
    u.lineaBaseId === tarea.id &&
    u.sirve &&
    !(tarea.ocultos_en && Date.parse(tarea.ocultos_en) > Date.parse(u.fecha)) &&
    u.datos.clasificacion === "rutinaria" &&
    faltanPorVerificar(u.verificacion, u.datos.requierePetar, u.otros) === 0
  );
}

// ── Corregir un IPERC rechazado o que no deja salir (#803) ───────────────────────────────────────────────────────────

/** Lo que se trae del IPERC anterior para corregirlo. Los peligros NO vienen: se marcan otra vez, y se firma de nuevo. */
export interface Correccion {
  deId: number;
  tareaId: number;
  datos: DatosDelTrabajo;
  verificacion: Verificacion;
  otros: OtrosTextos;
  /** Qué tiene que corregir: el motivo de quien lo rechazó o lo que no lo deja salir. */
  motivos: string[];
}

/** Lee el IPERC anterior de la persona para corregirlo. Devuelve el mensaje si no se pudo. */
export async function leerParaCorregir(
  id: number,
  tareas: readonly TareaParaLlenar[]
): Promise<{ ok: true; correccion: Correccion } | { ok: false; mensaje: string }> {
  try {
    const res = await apiFetch(`/api/erp/iperc/${id}`);
    if (!res.ok) return { ok: false, mensaje: "No se pudo abrir el IPERC. Revisa tu conexión." };
    const i = await res.json();
    if (!tareas.some((t) => t.id === i.linea_base_id)) {
      return {
        ok: false,
        mensaje: "Esa tarea ya no está disponible. Llena uno nuevo con «Llenar IPERC».",
      };
    }
    return {
      ok: true,
      correccion: {
        deId: i.id,
        tareaId: i.linea_base_id,
        datos: datosDelIperc(i),
        verificacion: i.verificacion ?? {},
        otros: i.verificacion_otros ?? {},
        motivos: i.motivo_rechazo ? [i.motivo_rechazo] : (i.salida_motivos ?? []),
      },
    };
  } catch {
    return { ok: false, mensaje: "No se pudo abrir el IPERC. Revisa tu conexión." };
  }
}

/** Un IPERC de un conductor que espera la respuesta de su líder o de SSOMA. */
export interface IpercQueEspera {
  id: number;
  area_frente: string;
  lugar: string | null;
  creado_en: string;
  /** Cuándo llegó, si se llenó sin señal. */
  recibido_en?: string | null;
  usuario_nombre: string;
  salida: "espera" | "no_sale";
  salida_motivos: string[] | null;
}

/** Un IPERC firmado de la gente del líder que sigue sin aprobar, tenga o no a alguien esperando (#778). */
export type IpercPorConfirmar = Omit<IpercQueEspera, "salida"> & { salida: Salida | null };

/** Los que esperan la respuesta de quien consulta. null = no se pudo leer. */
export async function leerPorResponder(): Promise<IpercQueEspera[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc/por-responder");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

// ── Firma de los compañeros (#771, PR 3b) ────────────────────────────────────────────────────────────────────────
// Quien llenó el IPERC elige de la lista a los compañeros que deben firmarlo (hasta 19: los renglones 2 a 20 del
// formato). Cada uno lo ve en «Por firmar» y firma con SU cuenta desde su celular.

/** El máximo de compañeros que se pueden pedir: el formato trae 20 renglones y el 1 es de quien lo llenó. */
export const MAX_FIRMANTES = 19;

/** Un IPERC donde piden la firma de la persona y todavía no firmó. */
export interface IpercPorFirmar {
  id: number;
  area_frente: string;
  creado_en: string;
  autor_nombre: string;
}

/** Un compañero al que se le puede pedir la firma. */
export interface Companero {
  id: string;
  nombre: string;
  rol: string;
}

/** A quién se le pidió la firma de un IPERC y si ya firmó. */
export interface FirmanteDelIperc {
  usuario_id: string;
  nombre: string;
  firmada_en: string | null;
}

const ROTULO_DE_ROL: Record<string, string> = {
  conductor_mina: "Conductor",
  leader_mina: "Líder de mina",
  leader_mina2: "Líder de mina",
};
export const rotuloDeRol = (rol: string) => ROTULO_DE_ROL[rol] ?? rol;

/** Los IPERC que esperan la firma de la persona. null = no se pudo leer. */
export async function leerPorFirmar(): Promise<IpercPorFirmar[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc/por-firmar");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** Los compañeros entre los que se elige. null = no se pudo leer. */
export async function leerCompaneros(): Promise<Companero[] | null> {
  try {
    const res = await apiFetch("/api/erp/iperc/firmantes-posibles");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** A quiénes se les pidió ya la firma de este IPERC. null = no se pudo leer. */
export async function leerFirmantesDe(ipercId: number): Promise<FirmanteDelIperc[] | null> {
  try {
    const res = await apiFetch(`/api/erp/iperc/${ipercId}`);
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.firmantes) ? cuerpo.firmantes : [];
  } catch {
    return null;
  }
}

/** Deja la lista de quiénes firman. Devuelve el mensaje del servidor si no se pudo. */
export async function guardarFirmantes(
  ipercId: number,
  usuarioIds: string[]
): Promise<{ ok: true; firmantes: FirmanteDelIperc[] } | { ok: false; mensaje: string }> {
  try {
    const res = await apiFetch(`/api/erp/iperc/${ipercId}/firmantes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuario_ids: usuarioIds }),
    });
    const cuerpo = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, firmantes: cuerpo.data ?? [] };
    return { ok: false, mensaje: cuerpo.message || "No se pudo guardar quiénes firman." };
  } catch {
    return { ok: false, mensaje: "No se pudo guardar. Revisa tu conexión." };
  }
}
