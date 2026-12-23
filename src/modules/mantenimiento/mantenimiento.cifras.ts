import { esLider } from "../../server/shared/utils/rolesDeLider";

export const AREAS_CENTRO = ["mecanica", "ssoma"] as const;
export type AreaCentro = (typeof AREAS_CENTRO)[number];

export const CLAVES_CIFRA_CENTRO = [
  "estado_unidades",
  "ordenes_abiertas",
  "ordenes_sin_mecanico",
  "ordenes_por_conformar",
  "ordenes_del_mes",
  "carga_por_mecanico",
  "disponibilidad",
  "mttr",
  "mtbf",
  "horas_perdidas",
  "unidades_con_mas_fallas",
  "correctivo_vs_preventivo",
  "cumplimiento_mp",
  "checklists_hechos_hoy",
  "checklists_sin_hoy",
  "unidad_no_apta_estado",
  "unidad_no_apta_motivo",
  "salidas_por_autorizar",
  "ordenes_de_checklist",
  "checklists_sin_visto_bueno",
  "fatiga_no_conducen",
  "fatiga_sin_revision",
] as const;
export type CifraCentro = (typeof CLAVES_CIFRA_CENTRO)[number];

export const CIFRAS_CENTRO = {
  estado_unidades: { nombre: "Estado de unidades", area: "mecanica" },
  ordenes_abiertas: { nombre: "Órdenes abiertas y urgentes", area: "mecanica" },
  ordenes_sin_mecanico: { nombre: "Órdenes sin mecánico", area: "mecanica" },
  ordenes_por_conformar: { nombre: "Órdenes por conformar", area: "mecanica" },
  ordenes_del_mes: { nombre: "Órdenes del mes", area: "mecanica" },
  carga_por_mecanico: { nombre: "Carga por mecánico", area: "mecanica" },
  disponibilidad: { nombre: "Disponibilidad", area: "mecanica" },
  mttr: { nombre: "MTTR", area: "mecanica" },
  mtbf: { nombre: "MTBF", area: "mecanica" },
  horas_perdidas: { nombre: "Horas perdidas", area: "mecanica" },
  unidades_con_mas_fallas: { nombre: "Unidades con más fallas", area: "mecanica" },
  correctivo_vs_preventivo: { nombre: "Correctivo vs. preventivo", area: "mecanica" },
  cumplimiento_mp: { nombre: "Cumplimiento MP1-MP3", area: "mecanica" },
  checklists_hechos_hoy: { nombre: "Checklists hechos hoy", area: "ssoma" },
  checklists_sin_hoy: { nombre: "Unidades sin checklist hoy", area: "ssoma" },
  unidad_no_apta_estado: { nombre: "Estado de unidad no apta", area: "mecanica" },
  unidad_no_apta_motivo: { nombre: "Motivo de unidad no apta", area: "ssoma" },
  salidas_por_autorizar: { nombre: "Salidas por autorizar", area: "ssoma" },
  ordenes_de_checklist: { nombre: "Órdenes originadas en checklist", area: "mecanica" },
  checklists_sin_visto_bueno: { nombre: "Checklists de líderes sin visto bueno", area: "ssoma" },
  fatiga_no_conducen: { nombre: "Quién no conduce hoy por fatiga", area: "ssoma" },
  fatiga_sin_revision: { nombre: "Fatigas sin revisar", area: "ssoma" },
} as const satisfies Record<CifraCentro, { nombre: string; area: AreaCentro }>;

export type AreasPorCifraCentro = Record<CifraCentro, AreaCentro>;

export const AREAS_POR_CIFRA_POR_DEFECTO = Object.fromEntries(
  Object.entries(CIFRAS_CENTRO).map(([cifra, datos]) => [cifra, datos.area])
) as AreasPorCifraCentro;

export function normalizarAreasPorCifra(valor: unknown): AreasPorCifraCentro {
  const resultado = { ...AREAS_POR_CIFRA_POR_DEFECTO };
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return resultado;

  for (const [cifra, area] of Object.entries(valor)) {
    const clave = CLAVES_CIFRA_CENTRO.find((c) => c === cifra);
    const areaValida = AREAS_CENTRO.find((a) => a === area);
    if (clave && areaValida) {
      resultado[clave] = areaValida;
    }
  }
  return resultado;
}

export function areasDePerfil(rol: string | undefined): readonly AreaCentro[] | null {
  if (rol === "admin" || rol === "operador") return null;
  if (rol === "jefe_mantenimiento" || esLider(rol)) return ["mecanica"];
  if (rol === "supervisor_ssoma") return ["ssoma"];
  return null;
}

export function cifraVisible(
  cifra: CifraCentro,
  areasPorCifra: AreasPorCifraCentro,
  areasPermitidas: readonly AreaCentro[] | null
) {
  return areasPermitidas === null || areasPermitidas.includes(areasPorCifra[cifra]);
}
