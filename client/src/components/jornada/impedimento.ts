// client/src/components/jornada/impedimento.ts
//
// Lo que impide empezar la tarea aunque el IPERC esté bien: la fatiga de hoy no salió apta, o la unidad no puede salir.
// El IPERC se llena igual, pero no dice «Puedes empezar la tarea» (ver iperc/avisoDeSalida.ts). Sin React.
import { estadoDeLaFatiga, type FatigaDeLaJornada } from "./fatigaDeLaJornada";
import { deHoy, unidadDe, type ChecklistDeLaJornada } from "./jornadaAcceso";
import type { Turno } from "./jornadaTurnos";

export interface Impedimento {
  /** «r» no sale; «a» espera a que autoricen. */
  tono: "a" | "r";
  motivos: string[];
}

export function impedimentoDeHoy(
  { fatigas, checklists }: { fatigas: FatigaDeLaJornada[]; checklists: ChecklistDeLaJornada[] },
  ahora: Date,
  turnos: readonly Turno[]
): Impedimento | null {
  const momentos = [...fatigas, ...checklists].map((x) => x.creado_en);
  const noSale: string[] = [];
  const espera: string[] = [];

  const { resultado } = estadoDeLaFatiga(fatigas, ahora, turnos, momentos);
  if (resultado === "no_conduce") noSale.push("Tu test de fatiga: hoy no conduces");
  if (resultado === "evaluacion_medica") {
    noSale.push("Tu test de fatiga: necesitas evaluación médica");
  }

  const ultimo = deHoy(checklists, ahora, turnos, momentos)[0];
  if (ultimo) {
    const unidad = unidadDe(ultimo);
    if (ultimo.resultado === "no_apta" || ultimo.salida === "no_sale") {
      noSale.push(`${unidad} está detenida por una falla crítica`);
    } else if (ultimo.salida === "rechazada") {
      noSale.push(`No autorizaron la salida de ${unidad}`);
    } else if (ultimo.salida === "por_autorizar") {
      espera.push(`Falta que autoricen la salida de ${unidad}`);
    }
  }

  if (noSale.length > 0) return { tono: "r", motivos: noSale };
  return espera.length > 0 ? { tono: "a", motivos: espera } : null;
}
