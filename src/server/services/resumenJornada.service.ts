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
import type { Visibilidad } from "./soloLoSuyo.service";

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

/** Las jornadas del día que esta persona puede ver, por nombre. Solo salen quienes tienen algún registro. */
export async function jornadasDelDia(
  client: PoolClient,
  tenantId: string,
  fecha: string,
  visibilidad: Visibilidad | null,
  partes: PartesDeLaJornada
): Promise<Jornada[]> {
  const porPersona = new Map<string, Jornada>();
  const de = (fila: { usuario_id: string; usuario_nombre: string }) => {
    let jornada = porPersona.get(fila.usuario_id);
    if (!jornada) {
      jornada = {
        usuario_id: fila.usuario_id,
        usuario_nombre: fila.usuario_nombre,
        ...(partes.fatiga && { fatiga: [] }),
        ...(partes.checklists && { checklists: [] }),
        ...(partes.iperc && { ipercs: [] }),
      };
      porPersona.set(fila.usuario_id, jornada);
    }
    return jornada;
  };

  if (partes.fatiga) {
    const filas = await FatigaService.rango(
      client,
      tenantId,
      fecha,
      fecha,
      partes.unidades,
      visibilidad
    );
    for (const f of filas as (FatigaDelDia & { usuario_id: string })[]) de(f).fatiga!.push(f);
  }
  if (partes.checklists) {
    const filas = await ChecklistsService.rango(
      client,
      tenantId,
      fecha,
      fecha,
      partes.unidades,
      visibilidad
    );
    for (const c of filas as ChecklistDelDia[]) de(c).checklists!.push(c);
  }
  if (partes.iperc) {
    const filas = await IpercService.rango(client, tenantId, fecha, fecha, visibilidad);
    for (const i of filas as IpercDelDia[]) de(i).ipercs!.push(i);
  }

  return [...porPersona.values()].sort((a, b) =>
    a.usuario_nombre.localeCompare(b.usuario_nombre, "es")
  );
}
