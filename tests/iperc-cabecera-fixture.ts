/** Lo que un IPERC del celular trae además de los peligros (#771, PR 2b): la cabecera del formato y las verificaciones. */
import { gruposAResponder } from "../src/modules/iperc/formatoSic013";

/** Todas las verificaciones que corresponden, respondidas con `respuesta`. Las líneas «Otros:» son opcionales: no van. */
export const verificacionCompleta = (requierePetar = false, respuesta = true) =>
  Object.fromEntries(
    gruposAResponder(requierePetar).map((g) => [
      g.id,
      Object.fromEntries(g.conceptos.filter((c) => !c.abierto).map((c) => [c.id, respuesta])),
    ])
  );

/** La cabecera y las verificaciones de un IPERC de celular completo. */
export const cabeceraDelCelular = (extra: object = {}) => ({
  lugar: "Cantera Norte",
  clasificacion: "rutinaria",
  requiere_petar: false,
  verificacion: verificacionCompleta(false),
  ...extra,
});
