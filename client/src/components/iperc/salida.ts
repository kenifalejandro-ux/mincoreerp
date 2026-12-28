// client/src/components/iperc/salida.ts
//
// ¿El conductor de mina puede empezar la tarea? (#803). Lo decide lo que él registró en su IPERC, con reglas fijas: ante lo
// mismo, siempre la misma respuesta. La lista de qué pide confirmación y qué impide salir es la inicial: la valida SSOMA.
// Espejo de src/modules/iperc/salida.ts (una prueba compara los dos): sin señal, el celular lo dice igual.
import type { Verificacion } from "./formatoSic013";

/** sale = empieza al firmar · espera = el líder o SSOMA lo confirma antes · no_sale = algo impide la tarea. */
export type Salida = "sale" | "espera" | "no_sale";

export interface ResultadoDeSalida {
  salida: Salida;
  /** Qué lo hizo esperar o no salir, con las palabras del formato. Vacío cuando sale. */
  motivos: string[];
}

/** Los riesgos críticos que, si están en la tarea, piden la confirmación del líder. «Operación de equipos móviles» NO
 *  está: el conductor de volquete lo marca todos los días y esperaría siempre. */
export const PIDEN_CONFIRMACION: Readonly<Record<string, string>> = {
  trabajos_altura: "Trabajos en altura",
  espacios_confinados: "Espacios confinados",
  gruas_izaje: "Grúas y dispositivos de izaje",
  riesgos_electricos: "Riesgos eléctricos",
  explosivos: "Manejo de explosivos",
  excavaciones_zanjas: "Excavaciones y zanjas",
  caida_terreno: "Caída / desprendimiento de terreno",
  rayos: "Rayos (tormentas eléctricas)",
};

export function calcularSalida(
  verificacion: Verificacion | null | undefined,
  requierePetar: boolean | null | undefined,
  peligros: readonly { peligro: string; banda_residual: string | null }[]
): ResultadoDeSalida {
  const impide = peligros
    .filter((p) => p.banda_residual === "A")
    .map((p) => `Riesgo residual ALTO: ${p.peligro}`);
  if (verificacion?.herramientas_equipos?.en_perfecto_estado === false) {
    impide.push("Herramientas y equipos: no están en perfecto estado");
  }
  if (impide.length > 0) return { salida: "no_sale", motivos: impide };

  const espera = Object.entries(PIDEN_CONFIRMACION)
    .filter(([id]) => verificacion?.riesgos_criticos?.[id] === true)
    .map(([, texto]) => texto);
  if (requierePetar === true) espera.push("La tarea requiere PETAR");
  return espera.length > 0
    ? { salida: "espera", motivos: espera }
    : { salida: "sale", motivos: [] };
}
