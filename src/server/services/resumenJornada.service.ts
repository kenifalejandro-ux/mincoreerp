/** src/server/services/resumenJornada.service.ts
 *
 * El resumen de la jornada (#774): junta, por persona y por día, lo que llenó en fatiga, checklist e IPERC. No tiene
 * SQL propio sobre esos módulos: usa la misma consulta por rango de cada resumen en PDF, así que respeta «solo lo
 * suyo» (soloLoSuyo.service.ts). Cada parte es opcional: sin el módulo no se lee ni se muestra.
 */
import type { PoolClient } from "pg";

import { ChecklistsService } from "../../modules/checklists/checklists.service";
import type { ChecklistParaPdf } from "../../modules/checklists/checklists.pdf";
import { FatigaService } from "../../modules/fatiga/fatiga.service";
import type { FilaParaPdf as FatigaDelDia } from "../../modules/fatiga/fatiga.pdf";
import { IpercService } from "../../modules/iperc/iperc.service";
import { leerTurnos } from "./jornadaTurnos.service";
import type { Visibilidad } from "./soloLoSuyo.service";
import { agruparEnJornadas, diaDeLima } from "../shared/utils/jornadaTurnos";

export interface ChecklistDelDia extends ChecklistParaPdf {
  usuario_id: string;
  fallas?: string | null;
}

export interface IpercDelDia {
  id: number;
  usuario_id: string;
  usuario_nombre: string;
  area_frente: string;
  tarea_especifica: string | null;
  estado: "borrador" | "aprobado" | "rechazado";
  salida: "sale" | "espera" | "no_sale" | null;
  motivo_rechazo: string | null;
  firmado: boolean;
  aprobado_por_nombre: string | null;
  creado_en: Date | string;
}

/** La jornada de una persona. Una parte ausente (undefined) = quien consulta no tiene ese módulo. */
export interface Jornada {
  usuario_id: string;
  usuario_nombre: string;
  fatiga?: (FatigaDelDia & { usuario_id: string })[];
  checklists?: ChecklistDelDia[];
  ipercs?: IpercDelDia[];
}

export interface PartesDeLaJornada {
  fatiga: boolean;
  checklists: boolean;
  iperc: boolean;
  /** Si se puede mostrar la placa de las unidades. */
  unidades: boolean;
}

type Registro =
  | ({ parte: "fatiga" } & FatigaDelDia & { usuario_id: string; usuario_nombre: string })
  | ({ parte: "checklists" } & ChecklistDelDia & { usuario_id: string; usuario_nombre: string })
  | ({ parte: "ipercs" } & IpercDelDia & { usuario_id: string; usuario_nombre: string });

const DIA = 24 * 60 * 60_000;
const otroDia = (fecha: string, dias: number) =>
  new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * DIA).toISOString().slice(0, 10);

/** Los registros de esos días (de Lima), de todas las partes que se pueden ver. Día por día: el tope de filas de
 *  cada consulta es por día. */
async function registrosDe(
  client: PoolClient,
  tenantId: string,
  dias: readonly string[],
  visibilidad: Visibilidad | null,
  partes: PartesDeLaJornada
): Promise<Registro[]> {
  const registros: Registro[] = [];
  const agregar = <P extends Registro["parte"]>(parte: P, filas: unknown[]) => {
    for (const fila of filas) registros.push({ ...(fila as Registro), parte } as Registro);
  };
  for (const dia of dias) {
    if (partes.fatiga) {
      agregar(
        "fatiga",
        await FatigaService.rango(client, tenantId, dia, dia, partes.unidades, visibilidad)
      );
    }
    if (partes.checklists) {
      agregar(
        "checklists",
        await ChecklistsService.rango(client, tenantId, dia, dia, partes.unidades, visibilidad)
      );
    }
    if (partes.iperc) {
      agregar("ipercs", await IpercService.rango(client, tenantId, dia, dia, visibilidad));
    }
  }
  return registros;
}

const porPersona = (registros: readonly Registro[]) => {
  const grupos = new Map<string, Registro[]>();
  for (const r of registros) {
    const grupo = grupos.get(r.usuario_id);
    if (grupo) grupo.push(r);
    else grupos.set(r.usuario_id, [r]);
  }
  return grupos;
};

function armar(registros: readonly Registro[], partes: PartesDeLaJornada): Jornada {
  const de = <P extends Registro["parte"]>(parte: P) =>
    registros
      .filter((r): r is Extract<Registro, { parte: P }> => r.parte === parte)
      .map(({ parte: _parte, ...fila }) => fila);
  return {
    usuario_id: registros[0].usuario_id,
    usuario_nombre: registros[0].usuario_nombre,
    ...(partes.fatiga && { fatiga: de("fatiga") as unknown as Jornada["fatiga"] }),
    ...(partes.checklists && { checklists: de("checklists") as unknown as Jornada["checklists"] }),
    ...(partes.iperc && { ipercs: de("ipercs") as unknown as Jornada["ipercs"] }),
  };
}

/** Las jornadas que EMPEZARON ese día y esta persona puede ver, por nombre (#813): las de un turno noche traen
 *  también lo llenado pasada la medianoche. Solo salen quienes tienen algún registro. */
export async function jornadasDelDia(
  client: PoolClient,
  tenantId: string,
  fecha: string,
  visibilidad: Visibilidad | null,
  partes: PartesDeLaJornada
): Promise<Jornada[]> {
  const turnos = await leerTurnos(client, tenantId);
  // Dos días antes, para saber si lo primero de «fecha» viene de una jornada ya empezada; uno después, para el resto.
  const dias = [-2, -1, 0, 1].map((n) => otroDia(fecha, n));
  const registros = await registrosDe(client, tenantId, dias, visibilidad, partes);
  const jornadas: Jornada[] = [];
  for (const propios of porPersona(registros).values()) {
    const delDia = agruparEnJornadas(propios, (r) => r.creado_en, turnos)
      .filter((j) => diaDeLima(j.inicio) === fecha)
      .flatMap((j) => j.registros);
    if (delDia.length > 0) jornadas.push(armar(delDia, partes));
  }
  return jornadas.sort((a, b) => a.usuario_nombre.localeCompare(b.usuario_nombre, "es"));
}

export interface JornadaAbierta {
  /** El día en que empezó; sin jornada abierta, hoy. */
  fecha: string;
  /** Cuándo se cierra (ISO); null sin jornada abierta. */
  hasta: string | null;
  jornada: Jornada | null;
}

/** La jornada que esta persona tiene abierta ahora (la suya, no la de su equipo). */
export async function jornadaAbiertaDe(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  partes: PartesDeLaJornada,
  ahora: Date = new Date()
): Promise<JornadaAbierta> {
  const turnos = await leerTurnos(client, tenantId);
  const hoy = diaDeLima(ahora);
  const registros = await registrosDe(
    client,
    tenantId,
    [-2, -1, 0].map((n) => otroDia(hoy, n)),
    { usuarioIds: [usuarioId], equipoIds: [] },
    partes
  );
  const propios = registros.filter((r) => r.usuario_id === usuarioId);
  const ultima = agruparEnJornadas(propios, (r) => r.creado_en, turnos).pop();
  if (!ultima || ahora.getTime() >= ultima.fin) return { fecha: hoy, hasta: null, jornada: null };
  return {
    fecha: diaDeLima(ultima.inicio),
    hasta: new Date(ultima.fin).toISOString(),
    jornada: armar(ultima.registros, partes),
  };
}
