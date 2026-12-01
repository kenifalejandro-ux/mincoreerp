// client/src/components/mantenimiento/serviciosFormulario.ts
//
// El formulario de «Registrar servicio», sin React: con qué abre, qué le falta y qué se envía. Los límites son
// espejo de mantenimientoServicios.schema.ts; el servidor sigue siendo la barrera real.
import type { EquipoConPlan, Nivel } from "./planesPreventivo";

export interface FormularioDeServicio {
  nivel: Nivel;
  /** Posición en el ciclo (empieza en 0); null = la que toca, la decide el servidor. */
  paso: number | null;
  /** Número escrito; vacío no se acepta (la lectura es obligatoria). */
  lectura: string;
  /** Fecha y hora local, como la entrega el campo `datetime-local`. */
  hechoEn: string;
  /** La hora con la que abrió el formulario: si no se toca, significa «ahora». */
  horaPropuesta: string;
  observacion: string;
}

const ahoraLocal = (ahora: Date) => {
  const d = new Date(ahora.getTime() - ahora.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

/** Abre con el nivel que toca (o el MP1), la lectura actual de la unidad y la hora de ahora. */
export function formularioDelServicio(
  equipo: EquipoConPlan,
  ahora = new Date()
): FormularioDeServicio {
  return {
    nivel: equipo.proximo?.nivel ?? 1,
    paso: null,
    lectura: String(equipo.lectura),
    hechoEn: ahoraLocal(ahora),
    horaPropuesta: ahoraLocal(ahora),
    observacion: "",
  };
}

const LECTURA_MAXIMA = 9_999_999;
/** Como la pantalla muestra los números: miles con coma (opcional) y decimales con punto. */
const NUMERO_ESCRITO = /^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/;

/** El número escrito («5150», «5,150.5»), o null si no se entiende. Una coma que no separa miles («1200,5») se
 *  rechaza en vez de adivinar: guardar otro número sin avisar sería peor. */
export function lecturaEscrita(texto: string): number | null {
  const limpio = texto.trim();
  return NUMERO_ESCRITO.test(limpio) ? Number(limpio.replaceAll(",", "")) : null;
}

const MARGEN_MS = 5 * 60 * 1000;

/** El primer problema que impide guardar, o null. */
export function problemaDelServicio(f: FormularioDeServicio, ahora = new Date()): string | null {
  if (f.lectura.trim() === "") return "Escribe la lectura del medidor.";
  if (f.lectura.trim().startsWith("-")) return "La lectura no puede ser negativa.";
  const lectura = lecturaEscrita(f.lectura);
  if (lectura === null) {
    return "Escribe la lectura del medidor así: 5150 o 5,150.5 (los decimales van con punto).";
  }
  if (lectura > LECTURA_MAXIMA) return "La lectura es demasiado grande.";
  if (f.hechoEn === "") return "Indica cuándo se hizo el servicio.";
  const cuando = new Date(f.hechoEn).getTime();
  if (Number.isNaN(cuando)) return "La fecha no es válida.";
  if (cuando > ahora.getTime() + MARGEN_MS) return "La fecha es futura.";
  if (f.observacion.length > 300) return "La observación pasa de 300 caracteres.";
  return null;
}

/** Lo que se envía. `cliente_uuid` lo fija quien abre el formulario, para que un reenvío no duplique. */
export function cuerpoDelServicio(
  equipoId: number,
  clienteUuid: string,
  f: FormularioDeServicio,
  ahora = new Date()
) {
  // El campo solo llega al minuto. Si nadie tocó la fecha se envía el instante real: recortado, quedaría antes de
  // una lectura anotada en ese mismo minuto y el servidor lo rechazaría.
  const cuando = f.hechoEn === f.horaPropuesta ? ahora : new Date(f.hechoEn);
  const observacion = f.observacion.trim();
  return {
    cliente_uuid: clienteUuid,
    equipo_id: equipoId,
    nivel: f.nivel,
    ...(f.paso === null ? {} : { paso: f.paso }),
    // Ya validado por problemaDelServicio.
    lectura: lecturaEscrita(f.lectura)!,
    hecho_en: cuando.toISOString(),
    ...(observacion ? { observacion } : {}),
  };
}
