/** scripts/e2eSeleccion.ts
 *
 * Qué pruebas de navegador (e2e) corre el CI en un PR: las de lo que el PR toca.
 * Lógica pura (sin git ni disco): por eso tiene su propio test. Quien la usa es
 * e2ePlan.ts, desde ci.yml.
 *
 * ── Por qué ─────────────────────────────────────────────────────────────
 *
 * Antes cada PR corría los 378 e2e en fila. Un cambio de IPERC esperaba 30 min
 * a que pasaran Combustible y Proveedores, y al llegar al tope se cancelaba con
 * todo en verde (#835 en main y #838).
 *
 * ── Cómo elige ──────────────────────────────────────────────────────────
 *
 *   1. Cada archivo cambiado pertenece a un área (IPERC, Combustible, …) por
 *      su carpeta o su nombre. Una migración, por las tablas que cambia.
 *   2. Corren los specs que NOMBRAN esa área, en su nombre o en su código. Así
 *      entra también el spec de otra área que la usa: el de Mantenimiento que
 *      aprueba un IPERC dice «iperc» en alguna parte.
 *   3. Un archivo que importan 3 áreas más ya es compartido, esté en la carpeta
 *      que esté (la firma, por ejemplo): corre la suite entera.
 *   4. Los básicos (entrar al sistema, no ver datos de otra empresa) y los
 *      specs que el PR crea o modifica corren siempre.
 *
 * Todo lo dudoso corre MÁS, nunca menos: un archivo compartido (sesión,
 * permisos, menú, guardado sin señal, dependencias) o que no se sabe de qué área
 * es, corre la suite entera.
 *
 * Lo que esta selección no vea lo atrapa main: ahí corre todo siempre, y sin ese
 * verde no hay despliegue (cd.yml).
 */
import { SOLO_DOCS } from "./verificarSeleccion";

interface Area {
  nombre: string;
  /** Archivos del área, por ruta. */
  archivo: RegExp;
  /** Tablas del área, para las migraciones. */
  tabla?: RegExp;
  /** Cómo la nombran los specs. */
  spec: RegExp;
}

/** El orden importa: gana la primera que coincide (viajes vive en la carpeta de combustible). */
const AREAS: Area[] = [
  {
    nombre: "iperc",
    archivo: /^client\/src\/components\/iperc\/|^src\/modules\/iperc\/|^src\/server\/.*\/iperc/,
    tabla: /^iperc/,
    spec: /iperc/i,
  },
  {
    nombre: "fatiga",
    archivo:
      /^client\/src\/components\/fatiga\/|^src\/modules\/fatiga\/|^src\/server\/.*\/\w*fatiga/i,
    tabla: /^fatiga_/,
    spec: /fatiga/i,
  },
  {
    nombre: "jornada",
    archivo: /^client\/src\/components\/jornada\/|^src\/server\/.*\/\w*jornada/i,
    spec: /jornada|celular-mina/i,
  },
  {
    nombre: "checklists",
    archivo: /^(client\/src\/components|src\/modules)\/checklists\/|^src\/server\/.*\/checklist/,
    tabla: /^checklist/,
    spec: /checklist/i,
  },
  {
    nombre: "ordenes_trabajo",
    archivo:
      /^(client\/src\/components|src\/modules)\/ordenes_trabajo\/|^src\/server\/.*\/ordenes_trabajo/,
    tabla: /^ordene?s?_trabajo/,
    spec: /ordenes[-_ ]|orden(es)? de trabajo|\bOT\b|^ot-/i,
  },
  {
    nombre: "repuestos",
    archivo: /^(client\/src\/components|src\/modules)\/repuestos\/|^src\/server\/.*\/repuestos/,
    tabla: /^repuestos/,
    spec: /repuesto|almac[eé]n/i,
  },
  {
    nombre: "mantenimiento",
    archivo:
      /^(client\/src\/components|src\/modules)\/mantenimiento\/|^src\/server\/.*\/mantenimiento/,
    tabla: /^mantenimiento_/,
    spec: /mantenimiento/i,
  },
  {
    nombre: "proveedores",
    archivo: /^(client\/src\/components|src\/modules)\/proveedores\/|^src\/server\/.*\/proveedores/,
    tabla: /^proveedores/,
    spec: /proveedor/i,
  },
  {
    nombre: "flota",
    archivo:
      /^src\/modules\/(equipos|viajes)\/|^src\/modules\/combustible\/viajes|^src\/server\/.*\/equipos|^client\/src\/components\/(equipos|flota)\/|^client\/src\/components\/combustible\/.*viaje/i,
    tabla: /^equipos?($|_)|^viaje|^combustible_(viaje|lugares)/,
    spec: /viaje|equipos|flota|unidad/i,
  },
  {
    nombre: "control_tv",
    archivo: /^client\/src\/components\/controlTv\//,
    spec: /control-?tv/i,
  },
  {
    nombre: "combustible",
    archivo: /^(client\/src\/components|src\/modules)\/combustible\/|^src\/server\/.*\/combustible/,
    tabla: /^combustible|^surtidor|^movimientos_grifo/,
    spec: /combustible|urea|tanqueta|cisterna/i,
  },
  {
    nombre: "firmas",
    archivo: /^(client\/src\/components|src\/modules)\/firmas\//,
    tabla: /^firmas_/,
    // «firma» sola aparece en casi todos: se firma en cada área.
    spec: /firmas-digitales|erp\/firmas/i,
  },
  {
    nombre: "dashboard",
    archivo: /^(client\/src\/components|src\/modules)\/dashboard\//,
    spec: /dashboard/i,
  },
];

/** Entrar al sistema, y que una empresa no vea lo de otra. */
export const BASICOS = [
  "login.spec.ts",
  "acceso-por-dni.spec.ts",
  "aislamiento-tenants.spec.ts",
  "sesion-sin-conexion.spec.ts",
];

/** Áreas ajenas que tienen que importar un archivo para tratarlo como compartido. */
const AREAS_PARA_COMPARTIDO = 3;

/** No cambian lo que se ve ni lo que responde el ERP. ci.yml no está: cambia cómo corren los e2e. */
const SIN_EFECTO =
  /^(tests\/|\.husky\/|\.vscode\/|scripts\/(verificar|mapa|e2eLocal)|\.github\/(?!workflows\/ci\.yml))/;

export interface EntradaE2e {
  /** Archivos cambiados, borrados incluidos. */
  cambiados: string[];
  /** Todos los specs: nombre dentro de e2e/ → su código. */
  specs: Record<string, string>;
  /** Archivo cambiado de migrations/ → su SQL. */
  sql: Record<string, string>;
  /** Archivo cambiado → los que lo importan directamente (código del ERP, y specs si es un fixture). */
  importadores: Record<string, string[]>;
}

export interface SeleccionE2e {
  /** La suite entera. */
  todo: boolean;
  /** Los specs a correr (todos, si `todo`). */
  specs: string[];
  /** Los que el PR crea o modifica: además se repiten 5 veces. */
  tocados: string[];
  motivos: string[];
}

export const areaDeArchivo = (archivo: string): string | null =>
  AREAS.find((a) => a.archivo.test(archivo))?.nombre ?? null;

/** Las tablas que una migración crea o cambia (no las que solo consulta o referencia). */
export function tablasDeMigracion(sql: string): string[] {
  const limpio = sql.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const re =
    /\b(?:(?:create|alter|drop)\s+table|insert\s+into|delete\s+from|update(?=\s+(?:only\s+)?[\w."]+(?:\s+(?:as\s+)?\w+)?\s+set\b))\s+(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?(?:public\.)?"?(\w+)/gi;
  return [...new Set([...limpio.matchAll(re)].map((m) => m[1].toLowerCase()))];
}

/** Las áreas de una migración, o null si toca una tabla que no es de ningún área (o no se entiende). */
function areasDeMigracion(sql: string): string[] | null {
  const areas = tablasDeMigracion(sql).map((t) => AREAS.find((a) => a.tabla?.test(t))?.nombre);
  if (areas.length === 0 || areas.includes(undefined)) return null;
  return [...new Set(areas as string[])];
}

/** El código del spec sin sus comentarios: ahí se nombran áreas que el spec no prueba. */
const sinComentarios = (codigo: string) =>
  codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

export function seleccionarE2e(e: EntradaE2e): SeleccionE2e {
  const existentes = Object.keys(e.specs).sort();
  const tocados = e.cambiados
    .map((f) => f.match(/^e2e\/([^/]+\.spec\.ts)$/)?.[1])
    .filter((s): s is string => s !== undefined && existentes.includes(s))
    .sort();
  const todo = (motivo: string): SeleccionE2e => ({
    todo: true,
    specs: existentes,
    tocados,
    motivos: [`toda la suite: ${motivo}`],
  });

  const areas = new Set<string>();
  const porFixture = new Set<string>();
  for (const f of e.cambiados) {
    if (SOLO_DOCS.test(f) || SIN_EFECTO.test(f) || /^e2e\/[^/]+\.spec\.ts$/.test(f)) continue;
    if (f.startsWith("migrations/")) {
      const deSql = areasDeMigracion(e.sql[f] ?? "");
      if (!deSql) return todo(`${f} cambia tablas que usan varias áreas`);
      deSql.forEach((a) => areas.add(a));
      continue;
    }
    const loUsan = e.importadores[f] ?? [];
    if (f.startsWith("e2e/fixtures/")) {
      const suyos = loUsan.map((q) => q.replace(/^e2e\//, ""));
      if (suyos.length === 0 || suyos.some((s) => !existentes.includes(s))) {
        return todo(`${f} lo usan otros fixtures, o no se sabe quién`);
      }
      suyos.forEach((s) => porFixture.add(s));
      continue;
    }
    const area = areaDeArchivo(f);
    if (!area) return todo(`${f} no es de una sola área`);
    const ajenas = new Set(loUsan.map(areaDeArchivo).filter((a) => a !== null && a !== area));
    if (ajenas.size >= AREAS_PARA_COMPARTIDO) {
      return todo(`${f} lo usan también ${[...ajenas].sort().join(", ")}`);
    }
    areas.add(area);
  }

  const elegidos = new Set([
    ...BASICOS.filter((s) => existentes.includes(s)),
    ...tocados,
    ...porFixture,
  ]);
  const motivos = [`siempre: ${BASICOS.join(", ")}`];
  if (tocados.length > 0) motivos.push(`creados o modificados: ${tocados.join(", ")}`);
  if (porFixture.size > 0) motivos.push(`usan un fixture cambiado: ${porFixture.size} specs`);
  for (const nombre of [...areas].sort()) {
    const { spec } = AREAS.find((a) => a.nombre === nombre)!;
    const suyos = existentes.filter((s) => spec.test(s) || spec.test(sinComentarios(e.specs[s])));
    if (suyos.length === 0) return todo(`ningún spec nombra el área ${nombre}`);
    suyos.forEach((s) => elegidos.add(s));
    motivos.push(`${nombre}: ${suyos.length} specs que la usan`);
  }
  return { todo: false, specs: [...elegidos].sort(), tocados, motivos };
}

// ── Reparto en máquinas ──────────────────────────────────────────────────

export interface Parte {
  /** Lo que se ve en GitHub: «e2e (chromium 1/3)». */
  nombre: string;
  /** Sufijo del reporte: dos artefactos no pueden llamarse igual. */
  id: string;
  /** Argumentos de `playwright test`. */
  args: string;
  /** Argumentos de la cuarentena, que corre aparte y no bloquea; "" si no hay. */
  cuarentena: string;
  minutos: number;
}

/** Specs por máquina: con ~45 (la suite en 3) cada una tarda ~10 min, como el job de backend. */
const SPECS_POR_MAQUINA = 45;
const MAX_CHROMIUM = 3;
/** Los specs del PR se repiten 5 veces, de a uno y sin reintentos: el que pasa una vez por
 *  suerte es el que después falla a ratos. Por eso van menos por máquina. */
const TOCADOS_POR_MAQUINA = 8;

const SIN_INESTABLES = "--grep-invert=@inestable";

export function repartir(s: SeleccionE2e, specs: Record<string, string>): Parte[] {
  const con = (tag: string) => s.specs.filter((n) => specs[n].includes(tag));
  // En la corrida entera no se listan: así un spec nunca queda fuera por la lista.
  const lista = (nombres: string[]) => (s.todo ? "" : nombres.map((n) => `e2e/${n}`).join(" "));
  const partes: Parte[] = [];

  const n = Math.min(MAX_CHROMIUM, Math.ceil(s.specs.length / SPECS_POR_MAQUINA));
  const inestables = con("@inestable");
  for (let i = 1; i <= n; i++) {
    partes.push({
      nombre: n === 1 ? "chromium" : `chromium ${i}/${n}`,
      id: `chromium-${i}`,
      args: `--project=chromium ${SIN_INESTABLES} --shard=${i}/${n} --pass-with-no-tests ${lista(s.specs)}`.trim(),
      cuarentena:
        i === 1 && inestables.length > 0
          ? `--project=chromium --grep=@inestable --pass-with-no-tests ${lista(inestables)}`.trim()
          : "",
      minutos: 25,
    });
  }

  const celular = con("@celular");
  if (celular.length > 0) {
    partes.push({
      nombre: "celular",
      id: "celular",
      args: `--project=webkit --grep=@celular ${SIN_INESTABLES} --pass-with-no-tests ${lista(celular)}`.trim(),
      cuarentena: "",
      minutos: 25,
    });
  }

  const m = Math.ceil(s.tocados.length / TOCADOS_POR_MAQUINA);
  for (let i = 1; i <= m; i++) {
    partes.push({
      nombre: m === 1 ? "specs del PR ×5" : `specs del PR ×5 ${i}/${m}`,
      id: `repetidos-${i}`,
      args: `--project=chromium --repeat-each=5 --retries=0 --workers=1 ${SIN_INESTABLES} --shard=${i}/${m} --pass-with-no-tests ${s.tocados.map((t) => `e2e/${t}`).join(" ")}`,
      cuarentena: "",
      minutos: 30,
    });
  }
  return partes;
}

/** De noche y a pedido: la suite entera en los 3 navegadores, cada uno en su máquina. */
export const partesNocturnas = (): Parte[] =>
  ["chromium", "firefox", "webkit"].map((navegador) => ({
    nombre: navegador,
    id: navegador,
    args: `--project=${navegador} ${SIN_INESTABLES}`,
    cuarentena: `--project=${navegador} --grep=@inestable --pass-with-no-tests`,
    minutos: 45,
  }));
