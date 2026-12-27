// client/src/components/iperc/llenadoConductor.ts
//
// El llenado corto del conductor de mina (#771): cada perfil llena solo lo que le corresponde. En «Riesgos críticos» y
// «Verificación del EPP» no responde Sí o No uno por uno (31 respuestas): toca los que aplican y CONFIRMA que los demás no.
// Hasta que confirma, lo que no tocó queda sin respuesta y no se puede enviar: el sistema no responde por él. Lo que se
// guarda es lo mismo de siempre, un Sí o un No en cada concepto del formato.
import { GRUPOS_SIEMPRE, type GrupoDeVerificacion, type Verificacion } from "./formatoSic013";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "iperc-llenado-conductor-2026-12";
export const llenadoCortoEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarLlenadoCortoVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

/** Los grupos en los que el conductor toca solo los que aplican, con lo que se le pide en cada uno. */
const INDICACION: Partial<Record<GrupoDeVerificacion["id"], string>> = {
  riesgos_criticos: "Toca solo los que hay en tu tarea.",
  epp: "Toca solo los que vas a usar.",
};

export const indicacionDelGrupo = (grupoId: GrupoDeVerificacion["id"]) => INDICACION[grupoId];

/** ¿Ya confirmó los demás? Lo está cuando cada concepto del grupo tiene su Sí o su No. */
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

/** «Los demás no aplican»: lo que no tocó queda en No. */
export function confirmarLosDemas(v: Verificacion, g: GrupoDeVerificacion): Verificacion {
  return {
    ...v,
    [g.id]: Object.fromEntries(g.conceptos.map((c) => [c.id, v[g.id]?.[c.id] === true])),
  };
}

/** El primer grupo que le falta confirmar, o undefined. */
export const grupoSinConfirmar = (v: Verificacion) =>
  GRUPOS_SIEMPRE.find((g) => indicacionDelGrupo(g.id) && !grupoConfirmado(v, g));
