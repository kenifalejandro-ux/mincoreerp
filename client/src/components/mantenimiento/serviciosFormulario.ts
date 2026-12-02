// client/src/components/mantenimiento/serviciosFormulario.ts
//
// El formulario de «Registrar servicio», sin React: con qué abre, qué le falta y qué se envía. Los límites son
// espejo de mantenimientoServicios.schema.ts; el servidor sigue siendo la barrera real.
import type { EquipoConPlan, Nivel } from "./planesPreventivo";

/** Con qué momento abrió un formulario. El campo solo llega al minuto: si nadie lo toca vale el instante exacto
 *  en que se abrió, que es lo que se ve (recortado, quedaría antes de una lectura de ese mismo minuto). */
interface Apertura {
  /** La hora con la que abrió, como la muestra el campo. */
  horaPropuesta: string;
  /** El instante exacto. */
  abierto: string;
}

export interface FormularioDeServicio extends Apertura {
  nivel: Nivel;
  /** Posición en el ciclo (empieza en 0); null = la que toca, la decide el servidor. */
  paso: number | null;
  /** Número escrito; vacío no se acepta (la lectura es obligatoria). */
  lectura: string;
  /** Fecha y hora local, como la entrega el campo `datetime-local`. */
  hechoEn: string;
  observacion: string;
}

const ahoraLocal = (ahora: Date) => {
  const d = new Date(ahora.getTime() - ahora.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};
const apertura = (ahora: Date): Apertura => ({
  horaPropuesta: ahoraLocal(ahora),
  abierto: ahora.toISOString(),
});
const instante = (escrito: string, a: Apertura) =>
  escrito === a.horaPropuesta ? a.abierto : new Date(escrito).toISOString();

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
    ...apertura(ahora),
    observacion: "",
  };
}

/** Lo que una orden de preventivo completada le da al formulario de «Registrar servicio». */
export interface ServicioInicial {
  nivel: Nivel;
  /** Posición en el ciclo con la que se programó. */
  paso: number;
  /** Cuándo se cerró la orden (ISO). */
  hechoEn: string;
}

/** El formulario de un servicio que viene de una orden completada: su nivel y su posición del ciclo, y en la
 *  observación cuándo se cerró. La hora es la de AHORA, no la del cierre: la lectura que se propone es la actual del
 *  equipo, y con una hora pasada se rechaza si después de cerrar la orden se anotaron lecturas mayores. Quien sepa la
 *  hora exacta la cambia. `desdeOrden` es false si el plan ya no usa ese nivel: entonces abre como siempre y no
 *  debe decir que viene de la orden. */
export function formularioDeOrden(
  equipo: EquipoConPlan,
  inicial: ServicioInicial,
  ciclo: number[],
  textoDelCierre: string,
  ahora = new Date()
): { form: FormularioDeServicio; desdeOrden: boolean } {
  if (!ciclo.includes(inicial.nivel)) {
    return { form: formularioDelServicio(equipo, ahora), desdeOrden: false };
  }
  return {
    form: {
      ...formularioDelServicio(equipo, ahora),
      nivel: inicial.nivel,
      // Si el plan cambió, esa posición puede ya no ser de ese nivel: la decide el servidor.
      paso: ciclo[inicial.paso] === inicial.nivel ? inicial.paso : null,
      observacion: `Orden de trabajo cerrada el ${textoDelCierre}`,
    },
    desdeOrden: true,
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

/** El problema de una lectura del medidor y su momento, o null. */
export function problemaDeLectura(
  texto: string,
  momento: string,
  sinMomento: string,
  ahora = new Date()
): string | null {
  if (texto.trim() === "") return "Escribe la lectura del medidor.";
  if (texto.trim().startsWith("-")) return "La lectura no puede ser negativa.";
  const lectura = lecturaEscrita(texto);
  if (lectura === null) {
    return "Escribe la lectura del medidor así: 5150 o 5,150.5 (los decimales van con punto).";
  }
  if (lectura > LECTURA_MAXIMA) return "La lectura es demasiado grande.";
  if (momento === "") return sinMomento;
  const cuando = new Date(momento).getTime();
  if (Number.isNaN(cuando)) return "La fecha no es válida.";
  if (cuando > ahora.getTime() + MARGEN_MS) return "La fecha es futura.";
  return null;
}

/** El primer problema que impide guardar, o null. */
export function problemaDelServicio(f: FormularioDeServicio, ahora = new Date()): string | null {
  const sinFecha = "Indica cuándo se hizo el servicio.";
  const problema = problemaDeLectura(f.lectura, f.hechoEn, sinFecha, ahora);
  if (problema) return problema;
  if (f.observacion.length > 300) return "La observación pasa de 300 caracteres.";
  return null;
}

/** Lo que se envía. `cliente_uuid` lo fija quien abre el formulario, para que un reenvío no duplique. */
export function cuerpoDelServicio(equipoId: number, clienteUuid: string, f: FormularioDeServicio) {
  const observacion = f.observacion.trim();
  return {
    cliente_uuid: clienteUuid,
    equipo_id: equipoId,
    nivel: f.nivel,
    ...(f.paso === null ? {} : { paso: f.paso }),
    // Ya validado por problemaDelServicio.
    lectura: lecturaEscrita(f.lectura)!,
    hecho_en: instante(f.hechoEn, f),
    ...(observacion ? { observacion } : {}),
  };
}

export interface FormularioDeLectura extends Apertura {
  lectura: string;
  leidoEn: string;
}

export const formularioDeLectura = (ahora = new Date()): FormularioDeLectura => ({
  lectura: "",
  leidoEn: ahoraLocal(ahora),
  ...apertura(ahora),
});

/** Lo que se envía al anotar una lectura (ya validada). */
export const cuerpoDeLectura = (clienteUuid: string, f: FormularioDeLectura) => ({
  cliente_uuid: clienteUuid,
  valor: lecturaEscrita(f.lectura)!,
  leido_en: instante(f.leidoEn, f),
});
