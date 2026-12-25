/** client/src/components/iperc/formatoSic013.ts
 *
 * El contenido fijo del formato FOR-SIG-SIC-013 v2.0 de la mina que la persona responde (#771, PR 2b): la clasificación de
 * la tarea y las verificaciones Sí/No de la cara 2. Cada concepto tiene un id ESTABLE (es lo que se guarda en
 * `ipercs.verificacion`) y su texto impreso; si la mina publica otra versión, se agrega otro catálogo y lo ya firmado se
 * reimprime con el suyo.
 *
 * Esta es la COPIA del cliente de `src/modules/iperc/formatoSic013.ts` (el cliente no importa del servidor); un test
 * (`tests/iperc-formato-cabecera.test.ts`) compara las dos, así que se cambian juntas.
 *
 * Nota de lectura del Excel: «Cinta de inspección» aparece entre los textos sueltos junto a los del EPP, pero con ella los
 * EPP serían 16 y el formato dice 15; se tomó como tercer concepto de «Herramientas y equipos» (la cinta de color con que
 * se marca la herramienta inspeccionada). Se confirma al ver el papel (PR 2c).
 */

export const CLASIFICACIONES = ["rutinaria", "no_rutinaria", "critica"] as const;
export type Clasificacion = (typeof CLASIFICACIONES)[number];

export const NOMBRE_DE_CLASIFICACION: Record<Clasificacion, string> = {
  rutinaria: "Rutinaria",
  no_rutinaria: "No rutinaria",
  critica: "Crítica",
};

export interface Concepto {
  id: string;
  texto: string;
}

export interface GrupoDeVerificacion {
  id: "epp" | "orden_limpieza" | "herramientas_equipos" | "petar";
  titulo: string;
  conceptos: readonly Concepto[];
}

/** Los grupos que siempre se responden. */
export const GRUPOS_SIEMPRE: readonly GrupoDeVerificacion[] = [
  {
    id: "epp",
    titulo: "Verificación del EPP",
    conceptos: [
      { id: "casco", texto: "Casco" },
      { id: "respirador", texto: "Respirador" },
      { id: "lentes", texto: "Lentes de seguridad" },
      { id: "ropa_trabajo", texto: "Ropa de trabajo" },
      { id: "guantes", texto: "Guantes" },
      { id: "zapato_seguridad", texto: "Zapato de seguridad" },
      { id: "tapon_oidos", texto: "Tapón de oídos" },
      { id: "arnes", texto: "Arnés" },
      { id: "tyvek", texto: "Tyvek" },
      { id: "careta_facial", texto: "Careta facial" },
      { id: "careta_soldar", texto: "Careta de soldar" },
      { id: "botas_pvc", texto: "Botas PVC" },
      { id: "filtros_cartuchos", texto: "Filtros o cartuchos" },
      { id: "barbiquejo", texto: "Barbiquejo" },
      { id: "linea_vida", texto: "Línea de vida" },
    ],
  },
  {
    id: "orden_limpieza",
    titulo: "Orden y limpieza",
    conceptos: [
      { id: "pasadizos_libres", texto: "Pasadizos libres" },
      { id: "tachos_basura", texto: "Tachos de basura" },
      { id: "herramientas_en_su_lugar", texto: "Herramientas en su lugar" },
      { id: "equipos_bien_ubicados", texto: "Equipos bien ubicados" },
    ],
  },
  {
    id: "herramientas_equipos",
    titulo: "Herramientas y equipos",
    conceptos: [
      { id: "estandarizados", texto: "Estandarizados" },
      { id: "en_perfecto_estado", texto: "En perfecto estado" },
      { id: "cinta_inspeccion", texto: "Cinta de inspección" },
    ],
  },
];

/** Solo si «además del PETS requiere PETAR» es Sí: cuáles. */
export const GRUPO_PETAR: GrupoDeVerificacion = {
  id: "petar",
  titulo: "PETAR requerido",
  conceptos: [
    { id: "caliente", texto: "Trabajo en caliente" },
    { id: "altura", texto: "Altura" },
    { id: "espacio_confinado", texto: "Espacio confinado" },
    { id: "bloqueo_senalizacion", texto: "Bloqueo y señalización" },
    { id: "excavaciones_zanjas", texto: "Excavaciones / zanjas" },
    { id: "izaje", texto: "Izaje" },
    { id: "espejo_de_agua", texto: "Ingreso a espejo de agua" },
    { id: "tarea_critica_area", texto: "Tarea crítica del área" },
    { id: "otros", texto: "Otros" },
  ],
};

/** Lo respondido: grupo → concepto → Sí (true) o No (false). */
export type Verificacion = Record<string, Record<string, boolean>>;

/** Los grupos que se responden según lleve o no PETAR. */
export function gruposAResponder(requierePetar: boolean | null | undefined): GrupoDeVerificacion[] {
  return requierePetar ? [...GRUPOS_SIEMPRE, GRUPO_PETAR] : [...GRUPOS_SIEMPRE];
}

const TODOS_LOS_GRUPOS = [...GRUPOS_SIEMPRE, GRUPO_PETAR];

/** ¿Solo trae grupos y conceptos del catálogo, cada uno con true o false? (No exige que esté completa.) */
export function verificacionValida(v: Verificacion): boolean {
  return Object.entries(v).every(([grupoId, respuestas]) => {
    const grupo = TODOS_LOS_GRUPOS.find((g) => g.id === grupoId);
    if (!grupo) return false;
    return Object.entries(respuestas).every(
      ([conceptoId, r]) =>
        typeof r === "boolean" && grupo.conceptos.some((c) => c.id === conceptoId)
    );
  });
}

/** Cuántos conceptos faltan por responder (según lleve o no PETAR). Sin huecos: tiene que ser 0 para enviar. */
export function faltanPorVerificar(
  v: Verificacion | null | undefined,
  requierePetar: boolean | null | undefined
): number {
  let faltan = 0;
  for (const grupo of gruposAResponder(requierePetar)) {
    for (const c of grupo.conceptos) {
      if (typeof v?.[grupo.id]?.[c.id] !== "boolean") faltan++;
    }
  }
  return faltan;
}
