// client/src/components/iperc/itemsDeIperc.ts
//
// Un peligro mientras se escribe en «Nuevo IPERC» o en «Nueva línea base».
import { EVALUACION_VACIA, type EvaluacionMarcada } from "./evaluacionMarcada";

export interface ItemForm extends EvaluacionMarcada {
  etapa_actividad: string;
  peligro: string;
  riesgo: string;
  medidas_control: string;
}

export const ITEM_VACIO: ItemForm = {
  etapa_actividad: "",
  peligro: "",
  riesgo: "",
  ...EVALUACION_VACIA,
  medidas_control: "",
};
