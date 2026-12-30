// client/src/components/iperc/llenadoPorBloques.ts
//
// El llenado por bloques del IPERC en el celular, igual para todos los perfiles: un bloque por pantalla. En «Riesgos críticos» y
// «Verificación del EPP» no responde Sí o No uno por uno (31 respuestas): toca los que aplican y, al pasar de pantalla, lo
// que no tocó queda en No (se le dice en la pantalla). Lo que se guarda es lo mismo de siempre, un Sí o un No en cada
// concepto del formato.
import type { GrupoDeVerificacion, OtrosTextos, Verificacion } from "./formatoSic013";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-llenado-conductor-2026-12";
export const llenadoCortoEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarLlenadoCortoVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

/** Los grupos en los que el conductor toca solo los que aplican, con lo que se le pide en cada uno. */
const INDICACION: Partial<Record<GrupoDeVerificacion["id"], string>> = {
  riesgos_criticos: "Toca solo los que hay en tu tarea. Lo que no toques queda como No.",
  epp: "Toca solo los que vas a usar. Lo que no toques queda como No.",
};

export const indicacionDelGrupo = (grupoId: GrupoDeVerificacion["id"]) => INDICACION[grupoId];

/** ¿Ya pasó por este bloque? Sí cuando cada concepto del grupo tiene su Sí o su No. */
export const grupoConfirmado = (v: Verificacion, g: GrupoDeVerificacion) =>
  g.conceptos.every((c) => typeof v[g.id]?.[c.id] === "boolean");

/** Los conceptos del grupo que tocó, en el orden del formato. */
export const losQueAplican = (v: Verificacion, g: GrupoDeVerificacion) =>
  g.conceptos.filter((c) => v[g.id]?.[c.id] === true);

/** Toca un concepto: lo marca o lo desmarca. Si ya había confirmado, desmarcar es un No; si no, vuelve a «sin responder». */
export function tocarConcepto(
  v: Verificacion,
  g: GrupoDeVerificacion,
  conceptoId: string
): Verificacion {
  const { [conceptoId]: antes, ...resto } = v[g.id] ?? {};
  if (antes !== true) return { ...v, [g.id]: { ...resto, [conceptoId]: true } };
  return { ...v, [g.id]: grupoConfirmado(v, g) ? { ...resto, [conceptoId]: false } : resto };
}

/** Al pasar de pantalla: lo que no tocó queda en No. */
export function confirmarLosDemas(v: Verificacion, g: GrupoDeVerificacion): Verificacion {
  return {
    ...v,
    [g.id]: Object.fromEntries(g.conceptos.map((c) => [c.id, v[g.id]?.[c.id] === true])),
  };
}

/** Cuántos Sí o No faltan en un bloque; «Otros:» solo cuenta si escribió cuál. */
export const faltanEnElGrupo = (v: Verificacion, g: GrupoDeVerificacion, otros: OtrosTextos) =>
  g.conceptos.filter(
    (c) => (!c.abierto || (otros[g.id] ?? "").trim() !== "") && typeof v[g.id]?.[c.id] !== "boolean"
  ).length;
