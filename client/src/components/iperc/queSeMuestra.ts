// client/src/components/iperc/queSeMuestra.ts
//
// Qué riesgos críticos y qué EPP ve quien llena el IPERC de una tarea (#837). Lo elige SSOMA y se guarda lo que se
// OCULTA: sin nada guardado se muestra todo. Lo oculto se registra como No, igual que lo que no se toca.
import { GRUPOS_SIEMPRE, type Concepto, type GrupoDeVerificacion } from "./formatoSic013";
import { eppQueFrena, type ReglasDeSalida } from "./salida";

export type GrupoQueSeElige = "riesgos_criticos" | "epp";
export type Ocultos = Partial<Record<GrupoQueSeElige, string[]>>;

/** Los dos bloques en los que SSOMA elige; los demás del formato se llenan siempre completos. */
export const GRUPOS_QUE_SE_ELIGEN = GRUPOS_SIEMPRE.filter(
  (g) => g.id === "riesgos_criticos" || g.id === "epp"
) as (GrupoDeVerificacion & { id: GrupoQueSeElige })[];

/** Un EPP que frena la salida del conductor va siempre, aunque la regla se haya puesto después de ocultarlo. */
export const vaSiempre = (grupoId: string, conceptoId: string, reglas: ReglasDeSalida = {}) =>
  grupoId === "epp" && eppQueFrena(conceptoId, reglas);

export const seMuestra = (
  grupoId: string,
  conceptoId: string,
  ocultos: Ocultos | undefined,
  reglas?: ReglasDeSalida
) =>
  !(ocultos?.[grupoId as GrupoQueSeElige] ?? []).includes(conceptoId) ||
  vaSiempre(grupoId, conceptoId, reglas);

/** Los conceptos del bloque que se le muestran a quien llena, en el orden del formato. */
export const conceptosQueSeMuestran = (
  g: GrupoDeVerificacion,
  ocultos: Ocultos | undefined,
  reglas?: ReglasDeSalida
): readonly Concepto[] => g.conceptos.filter((c) => seMuestra(g.id, c.id, ocultos, reglas));

/** «Todo», o cuántos riesgos y cuántos EPP ve quien llena. */
export function resumenDeLoQueSeMuestra(ocultos: Ocultos | undefined, reglas?: ReglasDeSalida) {
  const [riesgos, epp] = GRUPOS_QUE_SE_ELIGEN.map((g) => ({
    van: conceptosQueSeMuestran(g, ocultos, reglas).length,
    total: g.conceptos.length,
  }));
  if (riesgos.van === riesgos.total && epp.van === epp.total) return "Todo";
  return `${riesgos.van} ${riesgos.van === 1 ? "riesgo" : "riesgos"} · ${epp.van} EPP`;
}
