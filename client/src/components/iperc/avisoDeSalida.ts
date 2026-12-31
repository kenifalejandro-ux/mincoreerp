// client/src/components/iperc/avisoDeSalida.ts
//
// Lo que el conductor de mina lee en su IPERC (#803): si puede empezar la tarea, si espera a su líder o si no sale, y por
// qué. Sin React, para probarlo. Solo habla del IPERC VIGENTE: el último que llenó de esa tarea en su turno; uno de ayer no
// puede decirle hoy «Puedes empezar».
import type { Salida } from "./salida";
import type { Impedimento } from "../jornada/impedimento";

export interface IpercConSalida {
  id: number;
  estado: "borrador" | "aprobado" | "rechazado";
  creado_en: string;
  firmada_en: string | null;
  linea_base_id: number | null;
  /** null = no es de un conductor de mina, o es anterior a esta regla: no hay aviso. */
  salida?: Salida | null;
  salida_motivos?: string[] | null;
  motivo_rechazo?: string | null;
  aprobado_por_nombre?: string | null;
  aprobado_en?: string | null;
}

export interface AvisoDeSalida {
  tono: "g" | "a" | "r";
  titulo: string;
  detalle?: string;
  motivos: string[];
  /** ¿Se le ofrece «Corregir y volver a llenar»? */
  corregir: boolean;
}

/** Un turno largo con holgura: pasado este tiempo, el IPERC ya no habla de la tarea de hoy. */
export const HORAS_VIGENTE = 16;

/** Los IPERC vigentes: el más reciente de cada tarea, si es de este turno. */
export function idsVigentes(
  lista: readonly Pick<IpercConSalida, "id" | "creado_en" | "linea_base_id">[],
  ahora: number
): Set<number> {
  const ultimo = new Map<number | null, { id: number; creado_en: string }>();
  for (const i of lista) {
    const previo = ultimo.get(i.linea_base_id);
    if (!previo || i.id > previo.id) ultimo.set(i.linea_base_id, i);
  }
  return new Set(
    [...ultimo.values()]
      .filter((i) => ahora - new Date(i.creado_en).getTime() < HORAS_VIGENTE * 3_600_000)
      .map((i) => i.id)
  );
}

/** El aviso de un IPERC vigente. null = no corresponde (no es de un conductor de mina). `impedimento` es lo que no
 *  depende del IPERC: su fatiga o su unidad no lo dejan salir. Con uno, nunca dice «Puedes empezar la tarea». */
export function avisoDeSalida(
  i: Omit<IpercConSalida, "id" | "creado_en" | "linea_base_id">,
  puedeFirmar: boolean,
  hora: (iso: string) => string,
  impedimento: Impedimento | null = null
): AvisoDeSalida | null {
  const aviso = avisoDelIperc(i, puedeFirmar, hora);
  if (!aviso || !impedimento || aviso.tono === "r") return aviso;
  if (impedimento.tono === "r") {
    return {
      tono: "r",
      titulo: "No empieces la tarea",
      detalle: "Tu IPERC quedó registrado, pero algo te lo impide:",
      motivos: impedimento.motivos,
      corregir: false,
    };
  }
  if (aviso.tono === "a") {
    return { ...aviso, motivos: [...aviso.motivos, ...impedimento.motivos] };
  }
  return {
    tono: "a",
    titulo: "Todavía no empieces la tarea",
    detalle: "Tu IPERC está listo.",
    motivos: impedimento.motivos,
    corregir: false,
  };
}

function avisoDelIperc(
  i: Omit<IpercConSalida, "id" | "creado_en" | "linea_base_id">,
  puedeFirmar: boolean,
  hora: (iso: string) => string
): AvisoDeSalida | null {
  if (!i.salida) return null;
  const motivos = i.salida_motivos ?? [];
  const quien = [i.aprobado_por_nombre, i.aprobado_en ? hora(i.aprobado_en) : null]
    .filter(Boolean)
    .join(" · ");

  if (i.estado === "rechazado") {
    return {
      tono: "r",
      // Si ya podía salir, el rechazo le puede llegar trabajando.
      titulo: i.salida === "sale" ? "Detén la tarea" : "No empieces la tarea",
      detalle: quien ? `Lo rechazó ${quien}` : "Rechazaron tu IPERC",
      motivos: i.motivo_rechazo ? [i.motivo_rechazo] : [],
      corregir: true,
    };
  }
  if (i.estado === "aprobado") {
    return {
      tono: "g",
      titulo: "Puedes empezar la tarea",
      detalle: quien ? `Lo confirmó ${quien}` : undefined,
      motivos: [],
      corregir: false,
    };
  }
  if (i.salida === "no_sale") {
    return {
      tono: "r",
      titulo: "No empieces la tarea",
      detalle: "Avisa a tu líder. Cuando esté resuelto, corrige tu IPERC.",
      motivos,
      corregir: true,
    };
  }
  if (puedeFirmar && !i.firmada_en) {
    return {
      tono: "a",
      titulo: "Falta tu firma para empezar",
      detalle: i.salida === "espera" ? "Después, tu líder lo confirma por:" : undefined,
      motivos,
      corregir: false,
    };
  }
  if (i.salida === "espera") {
    return {
      tono: "a",
      titulo: "Espera la confirmación de tu líder",
      detalle: "Todavía no empieces. Lo tiene que confirmar por:",
      motivos,
      corregir: false,
    };
  }
  return { tono: "g", titulo: "Puedes empezar la tarea", motivos: [], corregir: false };
}
