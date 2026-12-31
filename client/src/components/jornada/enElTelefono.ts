// client/src/components/jornada/enElTelefono.ts
//
// Lo de esta jornada que se llenó sin señal y sigue en la cola del teléfono, sin React. «Mi jornada» y el IPERC lo leen
// de la cola y no de la pantalla: al salir y volver, o al cerrar y abrir la app, un «Hoy no conduces» sigue mandando y
// un checklist ya llenado no se ofrece otra vez.
import {
  resultadoDeFatiga,
  type FatigaDeLaJornada,
  type RespuestaEscrita,
} from "./fatigaDeLaJornada";
import type { ChecklistDeLaJornada } from "./jornadaAcceso";
import type { JornadaDelDia } from "./resumenDeJornada";

/** Una entrada de la cola, con lo que aquí se usa (ver offline/offlineQueue.ts). */
export interface EntradaEnCola {
  clienteUuid: string;
  url: string;
  metodo: string;
  body?: string;
  creadoEn: number;
}

/** Un IPERC por enviar: el cuerpo tal como se va a mandar. */
export interface IpercEnElTelefono {
  id: number;
  creado_en: string;
  cuerpo: Record<string, unknown>;
}

export interface EnElTelefono {
  fatigas: FatigaDeLaJornada[];
  checklists: ChecklistDeLaJornada[];
  ipercs: IpercEnElTelefono[];
}

export const NADA_EN_EL_TELEFONO: EnElTelefono = { fatigas: [], checklists: [], ipercs: [] };

/** Lo que el envío no dice y la pantalla necesita: cómo sale la unidad (el envío no lleva qué pregunta es crítica) y su
 *  placa. Se guarda al enviar, por el código del registro. */
export interface NotaDeChecklist {
  resultado: "bien" | "observado" | "no_apta";
  placa: string | null;
  creadoEn: number;
}
type Notas = Record<string, NotaDeChecklist>;

const claveDeNotas = (usuarioId: string) => `mincore.checklistsPorEnviar.${usuarioId}`;
const TRES_DIAS = 3 * 24 * 3_600_000;

export function leerNotas(usuarioId: string): Notas {
  try {
    const leido = JSON.parse(localStorage.getItem(claveDeNotas(usuarioId)) ?? "{}");
    return leido && typeof leido === "object" ? leido : {};
  } catch {
    return {};
  }
}

export function anotarChecklist(usuarioId: string, clienteUuid: string, nota: NotaDeChecklist) {
  try {
    const vivas = Object.entries(leerNotas(usuarioId)).filter(
      ([, n]) => nota.creadoEn - n.creadoEn < TRES_DIAS
    );
    localStorage.setItem(
      claveDeNotas(usuarioId),
      JSON.stringify({ ...Object.fromEntries(vivas), [clienteUuid]: nota })
    );
  } catch {
    // Sin espacio o en modo privado: se deduce de las respuestas (ver `leerEnElTelefono`).
  }
}

function cuerpoDe(e: EntradaEnCola): Record<string, unknown> {
  try {
    const cuerpo = JSON.parse(e.body ?? "{}");
    return cuerpo && typeof cuerpo === "object" ? cuerpo : {};
  } catch {
    return {};
  }
}

const SALIDA = { bien: "libre", observado: "por_autorizar", no_apta: "no_sale" } as const;

/** Los registros que están en la cola, con la forma de los del servidor. El `id` es la hora en que se guardó: no choca
 *  con uno del servidor y queda como el más nuevo. */
export function leerEnElTelefono(cola: readonly EntradaEnCola[], notas: Notas = {}): EnElTelefono {
  const altas = (ruta: string) =>
    cola
      .filter((e) => e.metodo.toUpperCase() === "POST" && e.url.split("?")[0].endsWith(ruta))
      .map((e) => ({
        e,
        cuerpo: cuerpoDe(e),
        id: e.creadoEn,
        creado_en: new Date(e.creadoEn).toISOString(),
      }));
  return {
    fatigas: altas("/api/erp/fatiga").map(({ cuerpo, id, creado_en }) => ({
      id,
      creado_en,
      sin_enviar: true,
      resultado: resultadoDeFatiga(
        Array.isArray(cuerpo.respuestas) ? (cuerpo.respuestas as RespuestaEscrita[]) : []
      ),
    })),
    checklists: altas("/api/erp/checklists").map(({ e, cuerpo, id, creado_en }) => {
      const items = Array.isArray(cuerpo.items) ? (cuerpo.items as { estado?: string }[]) : [];
      // Sin la nota no se sabe si lo malo era crítico: por lo menos espera autorización.
      const resultado =
        notas[e.clienteUuid]?.resultado ??
        (items.some((i) => i.estado === "malo") ? "observado" : "bien");
      return {
        id,
        creado_en,
        sin_enviar: true,
        equipo_id: typeof cuerpo.equipo_id === "number" ? cuerpo.equipo_id : null,
        placa_codigo: notas[e.clienteUuid]?.placa ?? null,
        activo_texto: typeof cuerpo.activo_texto === "string" ? cuerpo.activo_texto : null,
        resultado,
        salida: SALIDA[resultado],
      };
    }),
    ipercs: altas("/api/erp/iperc").map(({ cuerpo, id, creado_en }) => ({ id, creado_en, cuerpo })),
  };
}

/** Lo que se sabe de mi jornada: lo que se leyó del servidor (o su copia en el teléfono) y lo que falta enviar. */
export function conLoDelTelefono(
  jornada: JornadaDelDia | null,
  telefono: EnElTelefono
): { fatigas: FatigaDeLaJornada[]; checklists: ChecklistDeLaJornada[] } {
  return {
    fatigas: [...(jornada?.fatiga ?? []), ...telefono.fatigas],
    checklists: [...(jornada?.checklists ?? []), ...telefono.checklists],
  };
}

/** Las dos listas sin repetir; si un registro está en ambas, vale el de la primera. */
export function sinRepetir<T extends { id?: number; creado_en: string }>(
  primera: readonly T[],
  segunda: readonly T[]
): T[] {
  const clave = (x: T) => x.id ?? x.creado_en;
  const vistas = new Set(primera.map(clave));
  return [...primera, ...segunda.filter((x) => !vistas.has(clave(x)))];
}
