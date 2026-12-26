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
 * «Cinta de inspección» es el tercer concepto de «Herramientas y equipos» (confirmado con el papel impreso: los EPP son 15).
 *
 * Los conceptos «abiertos» son las líneas «Otros:» del papel: la persona escribe cuál es y responde Sí/No. Son
 * OPCIONALES: sin texto no cuentan; con texto necesitan su Sí/No. El texto viaja aparte (`verificacion_otros`) porque
 * `verificacion` solo guarda true/false.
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
  /** La línea «Otros:» del papel: la persona escribe cuál es; sin texto no se responde. */
  abierto?: boolean;
}

export interface GrupoDeVerificacion {
  id: "riesgos_criticos" | "epp" | "orden_limpieza" | "herramientas_equipos" | "petar";
  titulo: string;
  conceptos: readonly Concepto[];
}

/** Los grupos que siempre se responden. */
export const GRUPOS_SIEMPRE: readonly GrupoDeVerificacion[] = [
  {
    id: "riesgos_criticos",
    titulo: "Riesgos críticos",
    conceptos: [
      { id: "equipos_moviles_pesados", texto: "Operación de equipos móviles pesados" },
      { id: "equipos_moviles_livianos", texto: "Operación de equipos móviles livianos" },
      { id: "gruas_izaje", texto: "Grúas y dispositivos de izaje" },
      { id: "riesgos_electricos", texto: "Riesgos eléctricos" },
      { id: "trabajos_altura", texto: "Trabajos en altura" },
      { id: "incendios", texto: "Incendios (fijos y móviles)" },
      { id: "materiales_peligrosos", texto: "Materiales peligrosos y agentes biológicos" },
      { id: "energia_almacenada", texto: "Energía almacenada" },
      { id: "guardas_barras", texto: "Guardas y barras" },
      { id: "caida_terreno", texto: "Caída / desprendimiento de terreno" },
      { id: "espacios_confinados", texto: "Espacios confinados" },
      { id: "aviacion", texto: "Aviación" },
      { id: "rayos", texto: "Rayos (tormentas eléctricas)" },
      { id: "excavaciones_zanjas", texto: "Excavaciones y zanjas" },
      { id: "explosivos", texto: "Manejo de explosivos" },
      { id: "colapso_infraestructura", texto: "Falla o colapso de infraestructura" },
    ],
  },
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
      { id: "pisos_sin_charcos", texto: "Pisos sin charcos de agua" },
      { id: "herramientas_en_su_lugar", texto: "Herramientas en su lugar" },
      { id: "equipos_bien_ubicados", texto: "Equipos bien ubicados" },
      { id: "otros", texto: "Otros", abierto: true },
    ],
  },
  {
    id: "herramientas_equipos",
    titulo: "Herramientas y equipos",
    conceptos: [
      { id: "estandarizados", texto: "Estandarizados" },
      { id: "en_perfecto_estado", texto: "En perfecto estado" },
      { id: "cinta_inspeccion", texto: "Cinta de inspección" },
      { id: "otros", texto: "Otros", abierto: true },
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
    { id: "otros", texto: "Otros", abierto: true },
  ],
};

/** Lo respondido: grupo → concepto → Sí (true) o No (false). */
export type Verificacion = Record<string, Record<string, boolean>>;

/** Lo que la persona escribió en cada línea «Otros:»: grupo → texto. */
export type OtrosTextos = Record<string, string>;

/** Lo más que cabe en una línea «Otros:». */
export const MAX_TEXTO_OTROS = 80;

/** Los grupos que se responden según lleve o no PETAR. */
export function gruposAResponder(requierePetar: boolean | null | undefined): GrupoDeVerificacion[] {
  return requierePetar ? [...GRUPOS_SIEMPRE, GRUPO_PETAR] : [...GRUPOS_SIEMPRE];
}

const TODOS_LOS_GRUPOS = [...GRUPOS_SIEMPRE, GRUPO_PETAR];

const textoDeOtros = (otros: OtrosTextos | null | undefined, grupoId: string) =>
  (otros?.[grupoId] ?? "").trim();

/** ¿Este concepto hay que responderlo? Los abiertos («Otros:») solo si la persona escribió cuál. */
function seResponde(c: Concepto, grupoId: string, otros: OtrosTextos | null | undefined): boolean {
  return !c.abierto || textoDeOtros(otros, grupoId) !== "";
}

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

/**
 * ¿Los textos de «Otros:» son coherentes con las respuestas? Solo grupos que tienen una línea «Otros:», con texto corto, y
 * una respuesta a «Otros» exige que se haya escrito cuál (si no, no habría qué leer en el papel).
 */
export function otrosValidos(
  otros: OtrosTextos | null | undefined,
  v: Verificacion | null | undefined
): boolean {
  for (const [grupoId, texto] of Object.entries(otros ?? {})) {
    const grupo = TODOS_LOS_GRUPOS.find((g) => g.id === grupoId);
    if (!grupo?.conceptos.some((c) => c.abierto)) return false;
    if (typeof texto !== "string" || texto.trim().length > MAX_TEXTO_OTROS) return false;
  }
  for (const grupo of TODOS_LOS_GRUPOS) {
    for (const c of grupo.conceptos) {
      if (
        c.abierto &&
        typeof v?.[grupo.id]?.[c.id] === "boolean" &&
        textoDeOtros(otros, grupo.id) === ""
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Cuántos conceptos hay que responder (según lleve o no PETAR y qué «Otros» se escribieron). */
export function totalPorVerificar(
  requierePetar: boolean | null | undefined,
  otros?: OtrosTextos | null
): number {
  let total = 0;
  for (const grupo of gruposAResponder(requierePetar)) {
    for (const c of grupo.conceptos) if (seResponde(c, grupo.id, otros)) total++;
  }
  return total;
}

/** Cuántos conceptos faltan por responder. Sin huecos: tiene que ser 0 para enviar. */
export function faltanPorVerificar(
  v: Verificacion | null | undefined,
  requierePetar: boolean | null | undefined,
  otros?: OtrosTextos | null
): number {
  let faltan = 0;
  for (const grupo of gruposAResponder(requierePetar)) {
    for (const c of grupo.conceptos) {
      if (seResponde(c, grupo.id, otros) && typeof v?.[grupo.id]?.[c.id] !== "boolean") faltan++;
    }
  }
  return faltan;
}
