// client/src/components/iperc/evaluacionMarcada.ts
//
// Lo que la persona marca por peligro en la matriz 5×5 (inicial y residual), sin React para probarlo.
import type { Probabilidad, Severidad } from "./matrizRiesgo";

/** Lo que se marca por peligro; vacío hasta que la persona lo elige (el formato no admite casillas sin marcar). */
export interface EvaluacionMarcada {
  prob_inicial: Probabilidad | "";
  sev_inicial: Severidad | 0;
  prob_residual: Probabilidad | "";
  sev_residual: Severidad | 0;
}

export const EVALUACION_VACIA: EvaluacionMarcada = {
  prob_inicial: "",
  sev_inicial: 0,
  prob_residual: "",
  sev_residual: 0,
};

/** ¿Están las cuatro casillas marcadas? Solo entonces se puede guardar. */
export function evaluacionCompleta(e: EvaluacionMarcada): boolean {
  return (
    e.prob_inicial !== "" && e.sev_inicial !== 0 && e.prob_residual !== "" && e.sev_residual !== 0
  );
}
