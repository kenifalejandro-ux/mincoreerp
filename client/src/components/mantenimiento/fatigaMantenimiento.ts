// client/src/components/mantenimiento/fatigaMantenimiento.ts
//
// Fatiga en el escritorio (#749), sin React: lo que se le pide al servidor y cómo se dice cada resultado y cada
// firma. SSOMA y el administrador ven aquí la lista de todos; SSOMA además da la revisión de la fatiga de un líder.
import type { ResultadoDeFatiga } from "../jornada/fatigaDeLaJornada";

export interface RegistroDeFatiga {
  id: number;
  usuario_id: string;
  usuario_nombre: string;
  equipo_id: number | null;
  placa_codigo: string | null;
  activo_texto: string | null;
  licencia: string;
  /** «Unidad distinta a la asignada» o «unidad sin registrar» (#764); null = la unidad es la suya. */
  aviso_registro?: string | null;
  respuestas: { respuesta: "si" | "no"; detalle?: string | null }[];
  resultado: ResultadoDeFatiga;
  creado_en: string;
  /** Quién la revisa: un líder (si es de un conductor) o SSOMA (si es de un líder). */
  revisa: "lider" | "ssoma";
  /** Cuándo la firmó quien la llenó; null si falta. */
  firmada_en: string | null;
  revision: { firmado_en: string; por_nombre: string } | null;
}

export interface FiltrosDeFatiga {
  resultado: ResultadoDeFatiga | "alerta" | "";
  /** Solo la última semana que todavía no tiene su revisión. */
  sinRevision: boolean;
}
export const SIN_FILTROS_DE_FATIGA: FiltrosDeFatiga = { resultado: "", sinRevision: false };

export const FATIGAS_POR_PAGINA = 25;

/** La consulta de una página: solo viaja lo que se filtró. */
export function consultaDeFatiga(filtros: FiltrosDeFatiga, cursor: number | null): string {
  const p = new URLSearchParams({ pageSize: String(FATIGAS_POR_PAGINA) });
  if (filtros.resultado) p.set("resultado", filtros.resultado);
  if (filtros.sinRevision) p.set("revision", "pendiente");
  if (cursor !== null) p.set("cursor", String(cursor));
  return `?${p}`;
}

export const RESULTADO_DE_FATIGA: Record<ResultadoDeFatiga, { texto: string; clase: string }> = {
  apto: { texto: "Apto", clase: "bg-emerald-100 text-emerald-700" },
  no_conduce: { texto: "No conduce", clase: "bg-red-100 text-red-700" },
  evaluacion_medica: { texto: "Evaluación médica", clase: "bg-amber-100 text-amber-700" },
};

export const unidadDeFatiga = (
  f: Pick<RegistroDeFatiga, "placa_codigo" | "activo_texto" | "equipo_id">
) => f.placa_codigo ?? f.activo_texto ?? (f.equipo_id ? `Unidad ${f.equipo_id}` : "Sin unidad");

/** La firma de revisión de una fatiga, dicha en una línea. */
export function estadoDeRevision(f: Pick<RegistroDeFatiga, "revisa" | "revision">): {
  dada: boolean;
  texto: string;
} {
  if (f.revision) return { dada: true, texto: `Revisó ${f.revision.por_nombre}` };
  return {
    dada: false,
    texto: f.revisa === "ssoma" ? "Pendiente de SSOMA" : "Pendiente del líder",
  };
}
