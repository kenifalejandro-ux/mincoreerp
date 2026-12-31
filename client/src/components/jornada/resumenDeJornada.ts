// client/src/components/jornada/resumenDeJornada.ts
//
// El resumen de la jornada (#774), sin React: cómo está cada registro del día (fatiga, checklist, IPERC y la salida)
// y si la jornada ya está cerrada para bajar el PDF. Sin señal se arma con la última copia guardada en el teléfono
// y con lo que está en la cola por enviar.
import type { EnElTelefono } from "./enElTelefono";
import type { ResultadoDeFatiga } from "./fatigaDeLaJornada";
import { estadoDelChecklist, type ChecklistDeLaJornada, type ColorDeEstado } from "./jornadaAcceso";
import { finDeJornada, type Turno } from "./jornadaTurnos";
import { apiFetch } from "../../services/apiClient";

export interface JornadaDelDia {
  usuario_id: string;
  usuario_nombre: string;
  /** Una parte ausente = quien consulta no tiene ese módulo. */
  fatiga?: {
    id?: number;
    resultado: ResultadoDeFatiga;
    creado_en: string;
    firmada_en?: string | null;
  }[];
  checklists?: ChecklistDeLaJornada[];
  ipercs?: {
    id: number;
    estado: "borrador" | "aprobado" | "rechazado";
    salida: "sale" | "espera" | "no_sale" | null;
    firmado: boolean;
    creado_en: string;
  }[];
}

/** Lo que cambia el resumen y se escucha en vivo (ver useEnVivo). */
export const EVENTOS_DE_JORNADA = [
  "fatiga.registrada",
  "checklists.creado",
  "checklists.eliminado",
  "checklists.salida_decidida",
  "checklists.firmado",
  "iperc.creado",
  "iperc.firmado",
  "iperc.estado_cambiado",
] as const;

/** Las jornadas del día que puede ver quien consulta. null = no se pudo leer (sin señal). */
export async function leerJornadas(fecha: string): Promise<JornadaDelDia[] | null> {
  try {
    const res = await apiFetch(`/api/erp/jornada?fecha=${fecha}`);
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** La jornada que tengo abierta, con el día en que empezó y hasta cuándo dura (#813). null = sin señal. */
export interface JornadaAbierta {
  fecha: string;
  hasta: string | null;
  jornada: JornadaDelDia | null;
}

export async function leerJornadaAbierta(): Promise<JornadaAbierta | null> {
  try {
    const res = await apiFetch("/api/erp/jornada/actual");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return typeof cuerpo.fecha === "string" ? cuerpo : null;
  } catch {
    return null;
  }
}

const claveDeCopia = (usuarioId: string) => `mincore.jornada.${usuarioId}`;

export function guardarCopia(usuarioId: string, abierta: JornadaAbierta) {
  try {
    localStorage.setItem(claveDeCopia(usuarioId), JSON.stringify(abierta));
  } catch {
    // Sin espacio o en modo privado: solo se pierde la copia para ver sin señal.
  }
}

/** La copia mientras esa jornada siga abierta; la de una ya cerrada no sirve. */
export function leerCopia(usuarioId: string, ahora: Date = new Date()): JornadaAbierta | null {
  try {
    const copia = JSON.parse(localStorage.getItem(claveDeCopia(usuarioId)) ?? "null");
    return copia?.hasta && ahora.getTime() < Date.parse(copia.hasta) ? copia : null;
  } catch {
    return null;
  }
}

export interface PorEnviar {
  fatiga: boolean;
  checklist: boolean;
  iperc: boolean;
}

export const NADA_POR_ENVIAR: PorEnviar = { fatiga: false, checklist: false, iperc: false };

/** Qué registros de hoy siguen en la cola del teléfono. */
export function porEnviarDeHoy(
  cola: { url: string; metodo: string; creadoEn: number }[],
  ahora: Date = new Date(),
  turnos: readonly Turno[] = []
): PorEnviar {
  const hay = (ruta: string) =>
    cola.some(
      (e) =>
        e.metodo.toUpperCase() === "POST" &&
        e.url.split("?")[0].endsWith(ruta) &&
        // Su jornada sigue abierta (#813): lo de anoche no desaparece a las 00:00.
        finDeJornada(e.creadoEn, turnos) > ahora.getTime()
    );
  return {
    fatiga: hay("/api/erp/fatiga"),
    checklist: hay("/api/erp/checklists"),
    iperc: hay("/api/erp/iperc"),
  };
}

export interface LineaDeResumen {
  clave: "fatiga" | "checklist" | "iperc" | "salida";
  titulo: string;
  texto: string;
  color: ColorDeEstado;
  /** Ya no le falta nada por llenar en este punto. */
  listo: boolean;
}

export interface DatosDelResumen {
  jornada: JornadaDelDia | null;
  porEnviar: PorEnviar;
  /** Lo de esta jornada que sigue en el teléfono: un «no conduce» o una unidad detenida se dicen sin esperar señal. */
  telefono?: Pick<EnElTelefono, "fatigas" | "checklists">;
  con: { fatiga: boolean; checklists: boolean; iperc: boolean };
  /** El resumen es de quien lo mira (cambia «tu firma» por «su firma»). */
  propio: boolean;
}

const RESULTADO_DE_FATIGA: Record<ResultadoDeFatiga, [string, ColorDeEstado]> = {
  apto: ["Apto", "g"],
  no_conduce: ["No conduce hoy", "r"],
  evaluacion_medica: ["Evaluación médica", "a"],
};

const EN_EL_TELEFONO: [string, ColorDeEstado, boolean] = ["Guardado, falta enviar", "a", true];

export function lineasDelResumen(d: DatosDelResumen): LineaDeResumen[] {
  const lineas: LineaDeResumen[] = [];
  const linea = (
    clave: LineaDeResumen["clave"],
    titulo: string,
    [texto, color, listo]: [string, ColorDeEstado, boolean]
  ) => lineas.push({ clave, titulo, texto, color, listo });

  const enTelefono = d.porEnviar.fatiga ? d.telefono?.fatigas.at(-1) : undefined;
  const fatiga = enTelefono ?? d.jornada?.fatiga?.at(-1);
  // Con una fatiga que no sale «apto» la jornada termina ahí: lo demás ya no se le pide.
  const detenido = d.con.fatiga && !!fatiga && fatiga.resultado !== "apto";
  const sinRegistro: [string, ColorDeEstado, boolean] = detenido
    ? ["No aplica", "m", true]
    : ["Pendiente", "m", false];

  if (d.con.fatiga) {
    linea(
      "fatiga",
      "Fatiga y somnolencia",
      d.porEnviar.fatiga && !(enTelefono && detenido)
        ? EN_EL_TELEFONO
        : fatiga
          ? [...RESULTADO_DE_FATIGA[fatiga.resultado], true]
          : ["Pendiente", "m", false]
    );
  }

  const checklists = d.jornada?.checklists ?? [];
  const sinEnviar = d.porEnviar.checklist ? d.telefono?.checklists.at(-1) : undefined;
  const noAptaSinEnviar = sinEnviar?.resultado === "no_apta" ? sinEnviar : undefined;
  if (d.con.checklists) {
    const ultimo = noAptaSinEnviar ?? checklists.at(-1);
    linea(
      "checklist",
      "Checklist pre-uso",
      d.porEnviar.checklist && !noAptaSinEnviar
        ? EN_EL_TELEFONO
        : ultimo
          ? ultimo.resultado === "no_apta"
            ? ["Unidad no apta", "r", true]
            : ultimo.resultado === "observado"
              ? ["Con fallas menores", "a", true]
              : ["Sin fallas", "g", true]
          : sinRegistro
    );
  }

  if (d.con.iperc) {
    const ultimo = d.jornada?.ipercs?.at(-1);
    let estado = sinRegistro;
    if (d.porEnviar.iperc) estado = EN_EL_TELEFONO;
    else if (ultimo) {
      if (ultimo.estado === "aprobado") estado = ["Aprobado", "g", true];
      // Rechazado no cierra la jornada: lo tiene que corregir.
      else if (ultimo.estado === "rechazado") estado = ["Rechazado", "r", false];
      else if (ultimo.salida === "no_sale") estado = ["No sale", "r", true];
      else if (!ultimo.firmado) {
        estado = [d.propio ? "Falta tu firma" : "Falta su firma", "a", true];
      } else if (ultimo.salida === "sale") estado = ["Firmado", "g", true];
      else estado = ["Esperando aprobación", "a", true];
    }
    linea("iperc", "IPERC", estado);
  }

  if (d.con.checklists) {
    // Los checklists que llegan ya son los de esa jornada.
    const salida = estadoDelChecklist(noAptaSinEnviar ?? checklists.at(-1));
    linea(
      "salida",
      "Autorización de la salida",
      d.porEnviar.checklist && !noAptaSinEnviar
        ? ["Se sabe al enviar", "m", true]
        : [salida.texto, salida.color, true]
    );
  }
  return lineas;
}

/** Ya llenó todo lo del día: se puede abrir el resumen. */
export const jornadaCerrada = (lineas: LineaDeResumen[]) =>
  lineas.length > 0 && lineas.every((l) => l.listo);

/** El color de la etiqueta de cada punto. */
export const CHIP_DE_RESUMEN = {
  g: "bg-emerald-100 text-emerald-700",
  a: "bg-amber-100 text-amber-700",
  r: "bg-red-100 text-red-700",
  m: "bg-slate-100 text-slate-600",
} as const;

/** Abre el módulo IPERC desde «Mi jornada». */
export const irAlIperc = () =>
  window.dispatchEvent(new CustomEvent("mincore:ir-a-pestana", { detail: "iperc" }));
