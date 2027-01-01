// client/src/components/jornada/porConfirmar.ts
//
// «Por confirmar» del líder de mina (#778), sin React: qué le falta confirmar de su gente (salidas, fatiga, IPERC, checklists y órdenes de trabajo), cómo
// se cuenta y en qué orden se muestra. Son las mismas listas de la laptop; aquí, las de la última semana.
import type { FatigaDeLaJornada } from "./fatigaDeLaJornada";
import { diaEnLima, type ChecklistDeLaJornada } from "./jornadaAcceso";
import { EVENTOS_DE_ORDENES, leTocaAlLider, type OrdenPorConfirmar } from "./ordenesDeMina";
import { apiFetch } from "../../services/apiClient";
import type { IpercPorConfirmar } from "../iperc/ipercCelular";

export const DIAS_POR_CONFIRMAR = 7;
/** Cuántos trae cada lista como máximo: más que eso se confirma por partes. */
const MAXIMO = 50;

export type SalidaPorConfirmar = ChecklistDeLaJornada & {
  usuario_nombre: string;
  /** Las preguntas que marcó en «Malo», en una línea. */
  fallas: string | null;
};
/** Un checklist de su conductor de mina que espera su firma, con o sin fallas. */
export type ChecklistPorFirmar = SalidaPorConfirmar;
export type FatigaPorConfirmar = FatigaDeLaJornada & {
  id: number;
  usuario_nombre: string;
  equipo_id: number | null;
  placa_codigo: string | null;
  activo_texto: string | null;
};

export interface PorConfirmar {
  salidas: SalidaPorConfirmar[];
  fatigas: FatigaPorConfirmar[];
  ipercs: IpercPorConfirmar[];
  checklists: ChecklistPorFirmar[];
  ordenes: OrdenPorConfirmar[];
}
export const NADA_POR_CONFIRMAR: PorConfirmar = {
  salidas: [],
  fatigas: [],
  ipercs: [],
  checklists: [],
  ordenes: [],
};

/** Qué puede confirmar esta persona: según sus permisos y los módulos de su empresa. */
export type QueConfirma = Record<keyof PorConfirmar, boolean>;

/** Lo que cambia esta pantalla y se escucha en vivo (ver useEnVivo). */
export const EVENTOS_POR_CONFIRMAR = [
  "checklists.creado",
  "checklists.eliminado",
  "checklists.salida_decidida",
  "checklists.firmado",
  "fatiga.registrada",
  "fatiga.firmada",
  "iperc.creado",
  "iperc.firmado",
  "iperc.estado_cambiado",
  "iperc.eliminado",
  "jornada.equipo_cambiado",
  ...EVENTOS_DE_ORDENES,
] as const;

const haceDias = (ahora: Date, dias: number) =>
  diaEnLima(new Date(ahora.getTime() - dias * 86_400_000));

/** Lo llenado sin señal puede llegar hasta una semana después (DIAS_SIN_SENAL del servidor). */
const DIAS_SIN_SENAL = 7;

/** Las salidas de la última semana, contada desde que LLEGARON: la que llegó tarde tiene el mismo plazo que las demás. */
export const salidasVigentes = <T extends Pick<SalidaPorConfirmar, "creado_en" | "recibido_en">>(
  lista: readonly T[],
  ahora: Date
): T[] => {
  const desde = haceDias(ahora, DIAS_POR_CONFIRMAR);
  return lista.filter((c) => diaEnLima(new Date(c.recibido_en ?? c.creado_en)) >= desde);
};

const rutas = (ahora: Date, decideSalidas: boolean): Record<keyof PorConfirmar, string> => {
  const desde = haceDias(ahora, DIAS_POR_CONFIRMAR + DIAS_SIN_SENAL);
  return {
    salidas: `/api/erp/checklists?salida=por_autorizar&desde=${desde}&pageSize=${MAXIMO}`,
    fatigas: `/api/erp/fatiga?revision=mia&pageSize=${MAXIMO}`,
    ipercs: "/api/erp/iperc/por-responder?todos=1",
    // El que espera su decisión de salida se firma ahí mismo, al decidir: no se cuenta dos veces.
    checklists: `/api/erp/checklists?firma_lider=pendiente${decideSalidas ? "&salida=resuelta" : ""}&pageSize=${MAXIMO}`,
    ordenes: "/api/erp/ordenes_trabajo/por-confirmar",
  };
};

async function leerLista<T>(ruta: string): Promise<T[] | null> {
  try {
    const res = await apiFetch(ruta);
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** ¿El administrador ya le asignó a quién liderar? null = no se pudo saber: la pantalla queda como estaba. */
export async function leerSiTieneEquipo(): Promise<boolean | null> {
  try {
    const res = await apiFetch("/api/erp/jornada/mi-equipo");
    if (!res.ok) return null;
    const { con_equipo } = await res.json();
    return typeof con_equipo === "boolean" ? con_equipo : null;
  } catch {
    return null;
  }
}

/** Sin equipo no le llega nada de nadie: decirle «Tu equipo está al día» sería mentira. */
export const SIN_EQUIPO = {
  titulo: "Todavía no tienes equipo asignado",
  detalle: "Pide al administrador que te asigne tus conductores o unidades.",
} as const;

/** Las listas a la vez. null = alguna no se pudo leer: no se muestra una cuenta a medias. */
export async function leerPorConfirmar(
  que: QueConfirma,
  miId: string | undefined,
  ahora = new Date()
): Promise<PorConfirmar | null> {
  const r = rutas(ahora, que.salidas);
  const [salidas, fatigas, ipercs, checklists, ordenes] = await Promise.all([
    que.salidas ? leerLista<SalidaPorConfirmar>(r.salidas) : [],
    que.fatigas ? leerLista<FatigaPorConfirmar>(r.fatigas) : [],
    que.ipercs ? leerLista<IpercPorConfirmar>(r.ipercs) : [],
    que.checklists ? leerLista<ChecklistPorFirmar>(r.checklists) : [],
    que.ordenes ? leerLista<OrdenPorConfirmar>(r.ordenes) : [],
  ]);
  if (!salidas || !fatigas || !ipercs || !checklists || !ordenes) return null;
  return {
    // Su propio checklist lo decide otra persona.
    salidas: salidasVigentes(salidas, ahora)
      .filter((c) => c.usuario_id !== miId)
      .reverse(),
    fatigas: ordenarFatigas(fatigas),
    ipercs,
    checklists: ordenarChecklists(checklists),
    ordenes,
  };
}

/** Primero quien no está apto; dentro de cada grupo, lo que lleva más tiempo esperando. */
export function ordenarFatigas<T extends Pick<FatigaDeLaJornada, "resultado" | "creado_en">>(
  lista: readonly T[]
): T[] {
  const peso = { no_conduce: 0, evaluacion_medica: 1, apto: 2 };
  return [...lista].sort(
    (a, b) =>
      peso[a.resultado] - peso[b.resultado] ||
      new Date(a.creado_en).getTime() - new Date(b.creado_en).getTime()
  );
}

/** Primero la unidad que no es apta, luego las que tienen fallas; en cada grupo, lo que lleva más tiempo esperando. */
export function ordenarChecklists<T extends Pick<ChecklistPorFirmar, "resultado" | "creado_en">>(
  lista: readonly T[]
): T[] {
  const peso = (r: string) => (r === "no_apta" ? 0 : r === "observado" ? 1 : 2);
  return [...lista].sort(
    (a, b) =>
      peso(a.resultado) - peso(b.resultado) ||
      new Date(a.creado_en).getTime() - new Date(b.creado_en).getTime()
  );
}

/** Cuántos faltan (la orden que solo espera a su conductor no es pendiente del líder); si una lista vino llena puede haber más («50 o más»). */
export function contarPorConfirmar(p: PorConfirmar): { total: number; puedeHaberMas: boolean } {
  const listas = [p.salidas, p.fatigas, p.ipercs, p.checklists, p.ordenes.filter(leTocaAlLider)];
  return {
    total: listas.reduce((n, l) => n + l.length, 0),
    puedeHaberMas: listas.some((l) => l.length >= MAXIMO),
  };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** «3 registros por confirmar». */
export function tituloPorConfirmar(p: PorConfirmar): string {
  const { total, puedeHaberMas } = contarPorConfirmar(p);
  if (total === 0) return "Nada por confirmar";
  if (puedeHaberMas) return `${total} o más registros por confirmar`;
  return plural(total, "registro por confirmar", "registros por confirmar");
}

/** «1 salida · 2 fatigas · 1 IPERC · 3 checklists · 1 orden»: solo lo que hay. */
export function detallePorConfirmar(p: PorConfirmar): string {
  const ordenes = p.ordenes.filter(leTocaAlLider).length;
  return [
    p.salidas.length && plural(p.salidas.length, "salida", "salidas"),
    p.fatigas.length && plural(p.fatigas.length, "fatiga", "fatigas"),
    p.ipercs.length && `${p.ipercs.length} IPERC`,
    p.checklists.length && plural(p.checklists.length, "checklist", "checklists"),
    ordenes && plural(ordenes, "orden", "órdenes"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Quién de su gente no puede conducir hoy, dicho en una línea; null si todos están aptos. */
export function avisoDeAlertas(alertas: readonly FatigaDeLaJornada[]): string | null {
  if (alertas.length === 0) return null;
  if (alertas.length > 1) return `${alertas.length} personas de tu equipo no pueden conducir hoy`;
  const [f] = alertas;
  return f.resultado === "no_conduce"
    ? `${f.usuario_nombre} no conduce hoy`
    : `${f.usuario_nombre} necesita evaluación médica`;
}
