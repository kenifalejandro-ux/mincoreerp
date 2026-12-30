// src/modules/iperc/salida.ts
//
// ¿El conductor de mina puede empezar la tarea? (#803). Lo decide lo que él registró en su IPERC: ante lo mismo, con las
// mismas reglas, siempre la misma respuesta. Cada empresa elige qué ítem va en cada resultado (#817); lo que no cambia
// queda como viene de fábrica. Tres ítems son iguales para todas y no se cambian (`fijo`).
// Espejo de client/src/components/iperc/salida.ts (una prueba compara los dos): el celular la necesita sin señal.
import { GRUPOS_SIEMPRE, type Verificacion } from "./formatoSic013";

/** sale = empieza al firmar · espera = el líder o SSOMA lo confirma antes · no_sale = algo impide la tarea. */
export const SALIDAS = ["sale", "espera", "no_sale"] as const;
export type Salida = (typeof SALIDAS)[number];

export interface ResultadoDeSalida {
  salida: Salida;
  /** Qué lo hizo esperar o no salir, con las palabras del formato. Vacío cuando sale. */
  motivos: string[];
}

/** Lo que la empresa cambió respecto de lo de fábrica: clave del ítem → resultado. */
export type ReglasDeSalida = Readonly<Record<string, Salida>>;

/** Los riesgos críticos que, de fábrica, piden la confirmación del líder. */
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

export interface ItemDeSalida {
  /** «residual.M», «petar» o «grupo.concepto» del formato. */
  clave: string;
  texto: string;
  /** Lo que se le dice a quien llenó (y a quien confirma) cuando este ítem lo frena. */
  motivo: string;
  deFabrica: Salida;
  /** Igual para todas las empresas: no se puede cambiar. */
  fijo: boolean;
}

export interface GrupoDeSalida {
  id: string;
  titulo: string;
  /** Cuándo cuenta un ítem de este grupo. */
  cuando: string;
  items: readonly ItemDeSalida[];
}

/** Los conceptos de un grupo del formato; las líneas «Otros:» no, porque cada quien escribe lo suyo. */
function delFormato(
  id: string,
  motivo: (texto: string) => string,
  deFabrica: (conceptoId: string) => { salida: Salida; fijo?: boolean }
): ItemDeSalida[] {
  const grupo = GRUPOS_SIEMPRE.find((g) => g.id === id)!;
  return grupo.conceptos
    .filter((c) => !c.abierto)
    .map((c) => {
      const { salida, fijo = false } = deFabrica(c.id);
      return {
        clave: `${id}.${c.id}`,
        texto: c.texto,
        motivo: motivo(c.texto),
        deFabrica: salida,
        fijo,
      };
    });
}

const suelto = (clave: string, texto: string, deFabrica: Salida, fijo = false): ItemDeSalida => ({
  clave,
  texto,
  motivo: texto,
  deFabrica,
  fijo,
});

/** Todo lo que puede frenar la salida, en el orden en que se dicen los motivos. */
export const CATALOGO_DE_SALIDA: readonly GrupoDeSalida[] = [
  {
    id: "residual",
    titulo: "Riesgo residual de la tarea",
    cuando: "Cuando algún peligro queda en ese nivel.",
    items: [
      suelto("residual.A", "Riesgo residual ALTO", "no_sale", true),
      suelto("residual.M", "Riesgo residual MEDIO", "sale"),
    ],
  },
  {
    id: "herramientas_equipos",
    titulo: "Herramientas y equipos",
    cuando: "Cuando responde No.",
    items: delFormato(
      "herramientas_equipos",
      (t) => `Herramientas y equipos: ${t} (No)`,
      (id) => (id === "en_perfecto_estado" ? { salida: "no_sale", fijo: true } : { salida: "sale" })
    ).map((i) =>
      i.clave === "herramientas_equipos.en_perfecto_estado"
        ? { ...i, motivo: "Herramientas y equipos: no están en perfecto estado" }
        : i
    ),
  },
  {
    id: "riesgos_criticos",
    titulo: "Riesgos críticos",
    cuando: "Cuando lo marca en su tarea.",
    // «Equipos móviles pesados» nunca hace esperar: el conductor de volquete lo marca todos los días.
    items: delFormato(
      "riesgos_criticos",
      (t) => t,
      (id) => ({
        salida: id in PIDEN_CONFIRMACION ? "espera" : "sale",
        fijo: id === "equipos_moviles_pesados",
      })
    ),
  },
  {
    id: "petar",
    titulo: "PETAR",
    cuando: "Cuando la tarea lo requiere.",
    items: [suelto("petar", "La tarea requiere PETAR", "espera")],
  },
  {
    id: "epp",
    titulo: "Equipo de protección (EPP)",
    cuando: "Cuando NO lo marca como el que va a usar.",
    items: delFormato(
      "epp",
      (t) => `Sin EPP: ${t}`,
      () => ({ salida: "sale" })
    ),
  },
  {
    id: "orden_limpieza",
    titulo: "Orden y limpieza",
    cuando: "Cuando responde No.",
    items: delFormato(
      "orden_limpieza",
      (t) => `Orden y limpieza: ${t} (No)`,
      () => ({ salida: "sale" })
    ),
  },
];

const ITEMS = CATALOGO_DE_SALIDA.flatMap((g) => g.items);

export const CLAVES_EDITABLES: ReadonlySet<string> = new Set(
  ITEMS.filter((i) => !i.fijo).map((i) => i.clave)
);

/** El resultado de un ítem para una empresa: el suyo si lo cambió, si no el de fábrica. */
export function resultadoDelItem(item: ItemDeSalida, reglas: ReglasDeSalida): Salida {
  const propio = reglas[item.clave];
  return !item.fijo && propio && SALIDAS.includes(propio) ? propio : item.deFabrica;
}

/** ¿Sin este EPP el conductor no sale o espera? Entonces no se puede ocultar al llenar (#837). */
export function eppQueFrena(conceptoId: string, reglas: ReglasDeSalida): boolean {
  const item = ITEMS.find((i) => i.clave === `epp.${conceptoId}`);
  return item !== undefined && resultadoDelItem(item, reglas) !== "sale";
}

/** Solo lo que de verdad cambia algo: ítems que se pueden cambiar y distintos de lo de fábrica. */
export function soloLoCambiado(reglas: ReglasDeSalida): Record<string, Salida> {
  return Object.fromEntries(
    ITEMS.filter((i) => resultadoDelItem(i, reglas) !== i.deFabrica).map((i) => [
      i.clave,
      reglas[i.clave],
    ])
  );
}

type Peligro = { peligro: string; banda_residual: string | null };

/** Los motivos con los que un ítem aparece en este IPERC; vacío si no aplica. */
function motivosDe(
  item: ItemDeSalida,
  verificacion: Verificacion | null | undefined,
  requierePetar: boolean | null | undefined,
  peligros: readonly Peligro[]
): string[] {
  const [grupo, concepto] = item.clave.split(".");
  if (grupo === "residual") {
    return peligros
      .filter((p) => p.banda_residual === concepto)
      .map((p) => `${item.motivo}: ${p.peligro}`);
  }
  if (grupo === "petar") return requierePetar === true ? [item.motivo] : [];
  // En «Riesgos críticos» frena lo que la tarea SÍ tiene; en lo demás, lo que NO está en regla.
  const frenaCon = grupo === "riesgos_criticos";
  return verificacion?.[grupo]?.[concepto] === frenaCon ? [item.motivo] : [];
}

/** Manda lo más estricto: con un solo «No sale» no sale; si no, con un solo «Espera» espera. */
export function calcularSalida(
  verificacion: Verificacion | null | undefined,
  requierePetar: boolean | null | undefined,
  peligros: readonly Peligro[],
  reglas: ReglasDeSalida = {}
): ResultadoDeSalida {
  const motivos: Record<Salida, string[]> = { sale: [], espera: [], no_sale: [] };
  for (const item of ITEMS) {
    const resultado = resultadoDelItem(item, reglas);
    if (resultado === "sale") continue;
    motivos[resultado].push(...motivosDe(item, verificacion, requierePetar, peligros));
  }
  if (motivos.no_sale.length > 0) return { salida: "no_sale", motivos: motivos.no_sale };
  if (motivos.espera.length > 0) return { salida: "espera", motivos: motivos.espera };
  return { salida: "sale", motivos: [] };
}
