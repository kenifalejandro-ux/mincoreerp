/** src/server/shared/utils/jornadaTurnos.ts
 *
 * Qué es «una jornada» (#813). No es el día calendario: el turno noche pasa la medianoche. Cada persona abre su
 * jornada con su primer registro (fatiga, checklist o IPERC) y todo lo que llena mientras siga abierta es de esa
 * jornada, con la fecha (de Lima) en que empezó.
 *
 * Hasta cuándo sigue abierta:
 *   · con turnos puestos por la empresa: hasta 3 horas después de que acaba su turno. Su turno es el que está en
 *     curso cuando empieza, salvo que falten 2 horas o menos para que entre otro (llegó antes a ese);
 *   · sin turnos, o si ninguno calza: 16 horas desde que empezó.
 *
 * Espejo en client/src/components/jornada/jornadaTurnos.ts (el celular decide sin señal); un test compara los dos.
 */

/** Un turno de la empresa, en hora de Lima («HH:MM»). Si `fin` es menor que `inicio`, termina al día siguiente. */
export interface Turno {
  nombre: string;
  inicio: string;
  fin: string;
}

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
/** Lima es UTC-5 todo el año (no tiene horario de verano). */
const DESFASE_DE_LIMA = 5 * HORA;

export const DURACION_SIN_HORARIOS = 16 * HORA;
export const MARGEN_DE_SALIDA = 3 * HORA;
/** Cuánto antes de la hora de entrada se considera que ya llegó a ese turno. */
export const LLEGADA_ANTICIPADA = 2 * HORA;

export type Momento = number | string | Date;
const ms = (m: Momento) => (typeof m === "number" ? m : new Date(m).getTime());

const enMilisegundos = (hora: string) => {
  const [h, m] = hora.split(":").map(Number);
  return h * HORA + m * MINUTO;
};

/** El día en Lima, como «2026-12-28». */
export const diaDeLima = (momento: Momento) =>
  new Date(ms(momento) - DESFASE_DE_LIMA).toISOString().slice(0, 10);

/** La medianoche de Lima del día en que cae `momento`. */
const medianocheDeLima = (momento: number) =>
  Math.floor((momento - DESFASE_DE_LIMA) / DIA) * DIA + DESFASE_DE_LIMA;

/** Cada vez que un turno ocurre alrededor de `momento` (ayer, hoy y mañana). */
function ocurrencias(momento: number, turnos: readonly Turno[]) {
  return turnos.flatMap((turno) => {
    const entra = enMilisegundos(turno.inicio);
    const dura = (enMilisegundos(turno.fin) - entra + DIA) % DIA;
    return [-DIA, 0, DIA].map((dia) => {
      const empieza = medianocheDeLima(momento) + dia + entra;
      return { empieza, acaba: empieza + dura };
    });
  });
}

/** Cuándo se cierra la jornada que empezó en `inicio`. */
export function finDeJornada(inicio: Momento, turnos: readonly Turno[]): number {
  const desde = ms(inicio);
  const posibles = ocurrencias(desde, turnos);
  const porEntrar = posibles
    .filter((o) => o.empieza >= desde && o.empieza - desde <= LLEGADA_ANTICIPADA)
    .sort((a, b) => a.empieza - b.empieza)[0];
  const enCurso = posibles
    .filter((o) => o.empieza <= desde && desde < o.acaba)
    .sort((a, b) => b.empieza - a.empieza)[0];
  const suyo = porEntrar ?? enCurso;
  return suyo ? suyo.acaba + MARGEN_DE_SALIDA : desde + DURACION_SIN_HORARIOS;
}

export interface JornadaAgrupada<T> {
  inicio: number;
  fin: number;
  registros: T[];
}

/** Parte los registros de UNA persona en sus jornadas, de la más vieja a la más nueva. */
export function agruparEnJornadas<T>(
  registros: readonly T[],
  momento: (registro: T) => Momento,
  turnos: readonly Turno[]
): JornadaAgrupada<T>[] {
  const jornadas: JornadaAgrupada<T>[] = [];
  for (const registro of [...registros].sort((a, b) => ms(momento(a)) - ms(momento(b)))) {
    const cuando = ms(momento(registro));
    const ultima = jornadas[jornadas.length - 1];
    if (ultima && cuando < ultima.fin) ultima.registros.push(registro);
    else {
      jornadas.push({ inicio: cuando, fin: finDeJornada(cuando, turnos), registros: [registro] });
    }
  }
  return jornadas;
}

/** Para quien vigila (Centro, alertas): desde cuándo cuenta un registro. Desde las 00:00 de hoy, salvo mientras siga
 *  abierto un turno que empezó ayer y pasa la medianoche. Sin turnos puestos, antes de las 06:00 se mira además
 *  desde las 15:00 de ayer. */
export function vigenteDesde(ahora: Momento, turnos: readonly Turno[]): number {
  const t = ms(ahora);
  const hoy = medianocheDeLima(t);
  if (turnos.length === 0) return t - hoy < 6 * HORA ? hoy - 9 * HORA : hoy;
  const abiertos = ocurrencias(t, turnos).filter(
    (o) => o.empieza < hoy && o.acaba > hoy && t < o.acaba + MARGEN_DE_SALIDA
  );
  return Math.min(hoy, ...abiertos.map((o) => o.empieza - LLEGADA_ANTICIPADA));
}
