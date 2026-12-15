// client/src/components/mantenimiento/configMantenimiento.ts
//
// La pantalla de Configuración sin React: qué reglas y metas hay (los textos de la maqueta aprobada), cómo se
// lee lo que se escribe en una meta y qué se avisa de cada regla.
//
// Las reglas se guardan siempre, pero cada una ACTÚA solo cuando el módulo dueño de su flujo la aplica: hoy, la de
// «OT desde un hallazgo crítico» (Checklists) y la de conformidad (Órdenes de trabajo). Las demás lo dicen (`llegaCon`); la pantalla no puede prometer algo
// que no ocurre, ni negar algo que sí.
import { tieneModulo } from "../../modules/tieneModulo";

export type ClaveDeRegla =
  | "ot_de_hallazgo"
  | "bloquea_sin_iperc"
  | "alerta_repuestos"
  | "exige_conformidad"
  | "exige_liberacion";
export type ClaveDeMeta =
  "meta_disponibilidad" | "meta_preventivo" | "meta_mttr_horas" | "meta_mtbf_horas";

export interface Regla {
  clave: ClaveDeRegla;
  titulo: string;
  descripcion: string;
  /** Lleva la etiqueta «Nuevo» en Configuración. */
  nuevo?: boolean;
  /** Cuándo empezará a actuar. Sin este dato, la regla ya actúa. */
  llegaCon?: string;
  /** Los módulos sin los que la regla no tendría sobre qué actuar. */
  necesita: { id: string; nombre: string }[];
}

const OT = { id: "ordenes_trabajo", nombre: "Órdenes de Trabajo" };

export const REGLAS: Regla[] = [
  {
    clave: "ot_de_hallazgo",
    titulo: "Crear OT desde un hallazgo crítico",
    descripcion:
      "Cuando un checklist sea «NO APTA», se crea sola una OT urgente ligada a la unidad. Aplica a los checklists nuevos.",
    necesita: [{ id: "checklists", nombre: "Checklists" }, OT],
  },
  {
    clave: "bloquea_sin_iperc",
    titulo: "Bloquear el inicio sin IPERC autorizado",
    descripcion:
      "Impide iniciar una OT mientras no exista la autorización de seguridad. Si se apaga, el IPERC queda como recomendado.",
    llegaCon: "el perfil de Supervisor de SSOMA",
    necesita: [OT, { id: "iperc", nombre: "IPERC" }],
  },
  {
    clave: "alerta_repuestos",
    titulo: "Alertar cuando falten repuestos para un MP",
    descripcion:
      "Avisa en el calendario si un servicio próximo no tiene en stock todos los repuestos de su kit. Necesita el módulo Almacén. Si el almacén no cargó su stock, todo kit saldrá como faltante.",
    necesita: [{ id: "repuestos", nombre: "Almacén" }],
  },
  {
    clave: "exige_conformidad",
    titulo: "Exigir conformidad antes de liberar la unidad",
    descripcion:
      "Después de que el mecánico cierra la OT, alguien prueba el equipo y da la conformidad. Apagado: la unidad vuelve a operar al cerrar.",
    necesita: [OT],
  },
  {
    clave: "exige_liberacion",
    titulo: "Exigir que el líder libere la unidad",
    nuevo: true,
    descripcion:
      "Al cerrar la OT (y con la conformidad del jefe, si también se exige) el líder pulsa «Liberar unidad»; hasta entonces la unidad sigue parada y sus horas perdidas siguen corriendo. Solo libera el líder que ve esa orden en su equipo o sus unidades (y el administrador). Vale para las órdenes nuevas. Apagado: la unidad queda libre al cerrar.",
    necesita: [OT],
  },
];

export interface Meta {
  clave: ClaveDeMeta;
  titulo: string;
  unidad: "%" | "horas";
  /** Espejo de los límites del servidor (mantenimiento.schema.ts). */
  maximo: number;
}

export const METAS: Meta[] = [
  { clave: "meta_disponibilidad", titulo: "Disponibilidad mínima", unidad: "%", maximo: 100 },
  { clave: "meta_preventivo", titulo: "Cumplimiento del preventivo", unidad: "%", maximo: 100 },
  {
    clave: "meta_mttr_horas",
    titulo: "Tiempo de reparación máximo (MTTR)",
    unidad: "horas",
    maximo: 10_000,
  },
  {
    clave: "meta_mtbf_horas",
    titulo: "Tiempo entre fallas mínimo (MTBF)",
    unidad: "horas",
    maximo: 100_000,
  },
];

/** Lo que se escribió en una meta: un entero entre 1 y su máximo, o por qué no sirve. */
export function leerMeta(texto: string, meta: Meta): { valor: number } | { error: string } {
  const limpio = texto.trim();
  const valor = Number(limpio);
  if (!/^\d+$/.test(limpio) || valor < 1 || valor > meta.maximo) {
    return {
      error: `${meta.titulo}: escribe un número entero entre 1 y ${meta.maximo.toLocaleString("en-US")}.`,
    };
  }
  return { valor };
}

/** Lo que se avisa bajo una regla: que aún no actúa y, si a la persona le faltan módulos, cuáles. Vacío si
 *  ya actúa y no falta nada. */
export function avisoDeRegla(
  regla: Regla,
  usuario: { modulosPermitidos: string[] } | null | undefined
): string {
  const faltan = regla.necesita.filter((m) => !tieneModulo(usuario, m.id)).map((m) => m.nombre);
  const partes = regla.llegaCon ? [`Aún no actúa: llega con ${regla.llegaCon}.`] : [];
  if (faltan.length > 0) {
    partes.push(
      `Necesita ${faltan.length === 1 ? "el módulo" : "los módulos"} ${faltan.join(" y ")}.`
    );
  }
  return partes.join(" ");
}

export type ClaveDeCosto = "tarifa_hora" | "presupuesto_mensual";

export interface Costo {
  clave: ClaveDeCosto;
  titulo: string;
  ayuda: string;
  /** Espejo de los límites del servidor (mantenimiento.schema.ts). */
  maximo: number;
}

/** Para los costos de mantenimiento (M14). Vacío = sin definir, que no es cero. */
export const COSTOS: Costo[] = [
  {
    clave: "tarifa_hora",
    titulo: "Tarifa por hora de taller",
    ayuda:
      "Valoriza las horas que se anotan en cada orden. Vacía: la mano de obra queda sin valorizar.",
    maximo: 99_999_999.99,
  },
  {
    clave: "presupuesto_mensual",
    titulo: "Presupuesto mensual",
    ayuda: "Indicadores compara el costo real contra este monto. Vacío: no hay meta de costo.",
    maximo: 999_999_999_999.99,
  },
];

/** Lo que se escribió en un monto: vacío = null; si no, soles con hasta 2 decimales (acepta «1,250.50» o
 *  «1250,5»), o por qué no sirve. */
export function leerMonto(
  texto: string,
  costo: Costo
): { valor: number | null } | { error: string } {
  const limpio = texto.trim().replace(/^S\/\s*/i, "");
  if (limpio === "") return { valor: null };
  // Una coma sola con 1 o 2 cifras detrás es decimal; si no, las comas son de miles.
  const normal = /^\d+,\d{1,2}$/.test(limpio) ? limpio.replace(",", ".") : limpio.replace(/,/g, "");
  const valor = Number(normal);
  if (!/^\d+(\.\d{1,2})?$/.test(normal) || valor > costo.maximo) {
    return {
      error: `${costo.titulo}: escribe un monto en soles (hasta 2 decimales), o déjalo vacío.`,
    };
  }
  return { valor };
}

/** Cómo se muestra un monto guardado en su casilla: «1250.5» → «1250.50»; null → vacío. */
export const textoDeMonto = (valor: number | null) => (valor === null ? "" : valor.toFixed(2));
