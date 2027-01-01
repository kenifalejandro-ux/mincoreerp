// client/src/components/jornada/porConfirmar.ts
//
// «Por confirmar» del líder de mina (#778), sin React: qué le falta confirmar de su gente (salidas, fatiga e IPERC), cómo
// se cuenta y en qué orden se muestra. Son las mismas listas de la laptop; aquí, las de la última semana.
import type { FatigaDeLaJornada } from "./fatigaDeLaJornada";
import { diaEnLima, type ChecklistDeLaJornada } from "./jornadaAcceso";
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
}
export const NADA_POR_CONFIRMAR: PorConfirmar = { salidas: [], fatigas: [], ipercs: [] };

/** Qué puede confirmar esta persona: según sus permisos y los módulos de su empresa. */
export type QueConfirma = Record<keyof PorConfirmar, boolean>;

/** Lo que cambia esta pantalla y se escucha en vivo (ver useEnVivo). */
export const EVENTOS_POR_CONFIRMAR = [
  "checklists.creado",
  "checklists.eliminado",
  "checklists.salida_decidida",
  "fatiga.registrada",
  "fatiga.firmada",
  "iperc.creado",
  "iperc.firmado",
  "iperc.estado_cambiado",
  "iperc.eliminado",
] as const;

const rutas = (ahora: Date): Record<keyof PorConfirmar, string> => {
  const desde = diaEnLima(new Date(ahora.getTime() - DIAS_POR_CONFIRMAR * 86_400_000));
  return {
    salidas: `/api/erp/checklists?salida=por_autorizar&desde=${desde}&pageSize=${MAXIMO}`,
    fatigas: `/api/erp/fatiga?revision=mia&pageSize=${MAXIMO}`,
    ipercs: "/api/erp/iperc/por-responder?todos=1",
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

/** Las tres listas a la vez. null = alguna no se pudo leer: no se muestra una cuenta a medias. */
export async function leerPorConfirmar(
  que: QueConfirma,
  miId: string | undefined,
  ahora = new Date()
): Promise<PorConfirmar | null> {
  const r = rutas(ahora);
  const [salidas, fatigas, ipercs] = await Promise.all([
    que.salidas ? leerLista<SalidaPorConfirmar>(r.salidas) : [],
    que.fatigas ? leerLista<FatigaPorConfirmar>(r.fatigas) : [],
    que.ipercs ? leerLista<IpercPorConfirmar>(r.ipercs) : [],
  ]);
  if (!salidas || !fatigas || !ipercs) return null;
  return {
    // Su propio checklist lo decide otra persona.
    salidas: salidas.filter((c) => c.usuario_id !== miId).reverse(),
    fatigas: ordenarFatigas(fatigas),
    ipercs,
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

/** Cuántos faltan; si una lista vino llena puede haber más («50 o más»). */
export function contarPorConfirmar(p: PorConfirmar): { total: number; puedeHaberMas: boolean } {
  const listas = [p.salidas, p.fatigas, p.ipercs];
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

/** «1 salida · 2 fatigas · 1 IPERC»: solo lo que hay. */
export function detallePorConfirmar(p: PorConfirmar): string {
  return [
    p.salidas.length && plural(p.salidas.length, "salida", "salidas"),
    p.fatigas.length && plural(p.fatigas.length, "fatiga", "fatigas"),
    p.ipercs.length && `${p.ipercs.length} IPERC`,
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
