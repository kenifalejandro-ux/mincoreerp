// client/src/components/mantenimiento/programacionFormulario.ts
//
// El formulario de «Programar MP», sin React: con qué abre, qué le falta y qué se envía. Los límites son espejo de
// mantenimientoProgramacion.schema.ts; el servidor sigue siendo la barrera real.
import { sumarDias, type PorProgramar } from "./calendarioPreventivo";

/** Lo más lejos que el servidor deja programar. */
export const MAX_DIAS_ADELANTE = 400;

export interface FormularioDeProgramacion {
  /** El equipo elegido (id como texto, para el selector); vacío = ninguno. */
  equipoId: string;
  /** «AAAA-MM-DD». */
  fecha: string;
  /** «HH:MM». */
  hora: string;
  lugar: string;
  /** Horas, como se escribe. */
  duracion: string;
  /** El mecánico; vacío = sin asignar. */
  mecanico: string;
}

/** Abre con el equipo y el día que se tocó (si se tocó alguno). Sin día, el estimado del equipo, y nunca uno que
 *  ya pasó. */
export function formularioDeProgramacion(
  inicial: { equipoId?: number; fecha?: string },
  opciones: PorProgramar[],
  hoy: string
): FormularioDeProgramacion {
  const equipo = opciones.find((o) => o.equipo_id === inicial.equipoId);
  const sugerida = equipo && equipo.fecha_estimada > hoy ? equipo.fecha_estimada : hoy;
  return {
    equipoId: equipo ? String(equipo.equipo_id) : "",
    fecha: inicial.fecha ?? sugerida,
    hora: "07:00",
    lugar: "Taller",
    duracion: "4",
    mecanico: "",
  };
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** El primer problema que impide guardar, o null. */
export function problemaDeProgramacion(f: FormularioDeProgramacion, hoy: string): string | null {
  if (f.equipoId === "") return "Elige el equipo.";
  const fecha = FECHA.test(f.fecha) ? Date.parse(`${f.fecha}T00:00:00Z`) : NaN;
  if (Number.isNaN(fecha) || new Date(fecha).toISOString().slice(0, 10) !== f.fecha) {
    return "Indica la fecha del servicio.";
  }
  if (f.fecha < hoy) return "La fecha ya pasó.";
  if (f.fecha > sumarDias(hoy, MAX_DIAS_ADELANTE)) return "La fecha está demasiado lejos.";
  if (!HORA.test(f.hora)) return "Escribe la hora, por ejemplo 07:30.";
  const lugar = f.lugar.trim();
  if (lugar === "") return "Escribe el lugar.";
  if (lugar.length > 100) return "El lugar pasa de 100 caracteres.";
  const horas = /^\d{1,3}$/.test(f.duracion.trim()) ? Number(f.duracion) : NaN;
  if (!(horas >= 1 && horas <= 72)) return "La duración es de 1 a 72 horas, en números enteros.";
  return null;
}

/** Lo que se envía. `cliente_uuid` lo fija quien abre el formulario, para que un reenvío no programe dos veces. */
export function cuerpoDeProgramacion(clienteUuid: string, f: FormularioDeProgramacion) {
  return {
    cliente_uuid: clienteUuid,
    equipo_id: Number(f.equipoId),
    fecha: f.fecha,
    hora: f.hora,
    lugar: f.lugar.trim(),
    duracion_horas: Number(f.duracion),
    ...(f.mecanico === "" ? {} : { asignado_a: f.mecanico }),
  };
}
