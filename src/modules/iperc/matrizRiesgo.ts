/** src/modules/iperc/matrizRiesgo.ts
 *
 * La matriz de riesgo del formato FOR-SIG-SIC-013 v2.0 de la mina (hoja «Hoja1» del Excel). Es 5×5 y NO es un producto:
 * el cruce de probabilidad y severidad da un ranking de 1 a 25 que sale de una TABLA de consulta.
 *
 * Tres trampas que el código respeta:
 *  1. La severidad está invertida: 1 es Catastrófico y 5 es Menor.
 *  2. El ranking también: 1 es lo más grave y 25 lo más leve.
 *  3. La letra A significa dos cosas: en la probabilidad es «Común»; en la banda es «Alto». Por eso son tipos distintos
 *     (`Probabilidad` y `Banda`) y viven en columnas distintas.
 *
 * Esta tabla pertenece a la versión del formato (`VERSION_DE_LA_MATRIZ`): si la mina publica otra, se agrega una tabla
 * nueva con su versión y lo ya firmado se reimprime con lo que se firmó (la evaluación se guarda en cada IPERC; no se
 * recalcula). La misma tabla está copiada en `client/src/components/iperc/matrizRiesgo.ts`; un test las compara.
 */

export const VERSION_DE_LA_MATRIZ = "FOR-SIG-SIC-013 v2.0";

export const PROBABILIDADES = ["A", "B", "C", "D", "E"] as const;
export type Probabilidad = (typeof PROBABILIDADES)[number];

export const SEVERIDADES = [1, 2, 3, 4, 5] as const;
export type Severidad = (typeof SEVERIDADES)[number];

export type Banda = "A" | "M" | "B";

export const NOMBRE_DE_PROBABILIDAD: Record<Probabilidad, string> = {
  A: "Común",
  B: "Ha sucedido",
  C: "Podría suceder",
  D: "Raro que suceda",
  E: "Prácticamente imposible",
};

export const NOMBRE_DE_SEVERIDAD: Record<Severidad, string> = {
  1: "Catastrófico",
  2: "Fatalidad",
  3: "Permanente",
  4: "Temporal",
  5: "Menor",
};

/** Filas = severidad 1..5; columnas = probabilidad A..E. */
const RANKING: readonly (readonly number[])[] = [
  [1, 2, 4, 7, 11],
  [3, 5, 8, 12, 16],
  [6, 9, 13, 17, 20],
  [10, 14, 18, 21, 23],
  [15, 19, 22, 24, 25],
];

/** El ranking de 1 (lo más grave) a 25 (lo más leve) para ese cruce. */
export function rankingDe(probabilidad: Probabilidad, severidad: Severidad): number {
  return RANKING[severidad - 1][PROBABILIDADES.indexOf(probabilidad)];
}

/** La banda del ranking: 1-8 ALTO, 9-15 MEDIO, 16-25 BAJO. */
export function bandaDe(ranking: number): Banda {
  if (ranking <= 8) return "A";
  if (ranking <= 15) return "M";
  return "B";
}

export const BANDAS: Record<Banda, { nombre: string; plazo: string; descripcion: string }> = {
  A: {
    nombre: "Alto",
    plazo: "0 a 24 horas",
    descripcion:
      "Riesgo intolerable, requiere controles inmediatos. Si no se puede controlar el peligro, se paralizan los trabajos.",
  },
  M: {
    nombre: "Medio",
    plazo: "0 a 72 horas",
    descripcion:
      "Riesgo tolerable; iniciar medidas para eliminar o reducir el riesgo y evaluar si la acción se puede ejecutar de manera inmediata.",
  },
  B: { nombre: "Bajo", plazo: "1 mes", descripcion: "Riesgo tolerable." },
};

/** Lo que marca la persona por peligro: el cruce inicial (sin controles) y el residual (con las medidas de control). */
export interface Evaluacion5x5 {
  prob_inicial: Probabilidad;
  sev_inicial: Severidad;
  prob_residual: Probabilidad;
  sev_residual: Severidad;
}

export interface EvaluacionCalculada extends Evaluacion5x5 {
  ranking_inicial: number;
  banda_inicial: Banda;
  ranking_residual: number;
  banda_residual: Banda;
}

/** Arma lo que se guarda: el ranking y la banda de cada cruce, inicial y residual. */
export function calcularEvaluacion(e: Evaluacion5x5): EvaluacionCalculada {
  const ranking_inicial = rankingDe(e.prob_inicial, e.sev_inicial);
  const ranking_residual = rankingDe(e.prob_residual, e.sev_residual);
  return {
    ...e,
    ranking_inicial,
    banda_inicial: bandaDe(ranking_inicial),
    ranking_residual,
    banda_residual: bandaDe(ranking_residual),
  };
}

/** Las columnas de evaluación que se escriben/leen en `iperc_items` y `iperc_linea_base_items`. */
export const COLUMNAS_DE_EVALUACION = [
  "prob_inicial",
  "sev_inicial",
  "ranking_inicial",
  "banda_inicial",
  "prob_residual",
  "sev_residual",
  "ranking_residual",
  "banda_residual",
] as const;
