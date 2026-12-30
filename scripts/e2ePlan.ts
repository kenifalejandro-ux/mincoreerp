/** scripts/e2ePlan.ts
 *
 * Decide qué e2e corre el CI y en cuántas máquinas, y se lo pasa a ci.yml como
 * la matriz del job `e2e`. La regla está en e2eSeleccion.ts; acá solo se junta lo
 * que necesita (git y disco).
 *
 *   PR                  lo que el PR toca, contra su rama base
 *   push a main         todo: es lo que habilita el despliegue
 *   noche y a pedido    todo, en los 3 navegadores
 *
 * Para ver en local qué correría tu rama:
 *
 *   npx tsx scripts/e2ePlan.ts origin/main
 *
 * Si git falla, este script falla y el CI se pone rojo. Es a propósito: el paso
 * anterior («specs tocados») se tragaba ese error y salía en verde sin correr nada.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  partesNocturnas,
  repartir,
  seleccionarE2e,
  type Parte,
  type SeleccionE2e,
} from "./e2eSeleccion";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: raiz, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n")
    .filter(Boolean);
const leer = (archivo: string) => {
  const ruta = path.join(raiz, archivo);
  return fs.existsSync(ruta) ? fs.readFileSync(ruta, "utf8") : "";
};

/** Archivo cambiado → los que lo importan directamente. */
function importadoresDe(cambiados: string[]): Record<string, string[]> {
  const sinExtension = (f: string) => f.replace(/\.(tsx?|js)$/, "").replace(/\/index$/, "");
  const buscados = new Map(
    cambiados.filter((f) => /\.tsx?$/.test(f)).map((f) => [sinExtension(f), f])
  );
  const res: Record<string, string[]> = {};
  if (buscados.size === 0) return res;
  for (const quien of git("ls-files", "src", "client/src", "e2e").filter((f) =>
    /\.tsx?$/.test(f)
  )) {
    for (const [, destino] of leer(quien).matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)) {
      const de = buscados.get(
        sinExtension(path.posix.normalize(path.posix.join(path.posix.dirname(quien), destino)))
      );
      if (de) (res[de] ??= []).push(quien);
    }
  }
  return res;
}

const specs: Record<string, string> = Object.fromEntries(
  fs
    .readdirSync(path.join(raiz, "e2e"))
    // El nombre termina en una línea de comandos: solo letras, números, punto y guiones.
    .filter((f) => /^[\w.-]+\.spec\.ts$/.test(f))
    .map((f) => [f, leer(`e2e/${f}`)])
);

function planear(evento: string, base: string): { partes: Parte[]; motivos: string[] } {
  if (evento === "schedule" || evento === "workflow_dispatch") {
    return { partes: partesNocturnas(), motivos: ["corrida completa: los 3 navegadores"] };
  }
  let s: SeleccionE2e;
  if (evento === "push") {
    s = { todo: true, specs: Object.keys(specs), tocados: [], motivos: ["main: toda la suite"] };
  } else {
    // --no-renames: un archivo movido cuenta en el área de la que salió y en la que entró.
    const cambiados = git("diff", "--name-only", "--no-renames", `${base}...HEAD`);
    s = seleccionarE2e({
      cambiados,
      specs,
      sql: Object.fromEntries(
        cambiados.filter((f) => f.startsWith("migrations/")).map((f) => [f, leer(f)])
      ),
      importadores: importadoresDe(cambiados),
    });
  }
  return {
    partes: repartir(s, specs),
    motivos: [...s.motivos, `${s.specs.length} de ${Object.keys(specs).length} specs`],
  };
}

const evento = process.env.GITHUB_EVENT_NAME ?? "pull_request";
const base = process.argv[2] ?? "origin/main";
const { partes, motivos } = planear(evento, base);

console.log(motivos.map((m) => `- ${m}`).join("\n"));
for (const p of partes) console.log(`\n[${p.nombre}] playwright test ${p.args}`);

if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `partes=${JSON.stringify(partes)}\n`);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  const maquinas = partes.map((p) => `\`${p.nombre}\``).join(", ");
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Qué e2e corren y por qué\n\n${motivos.map((m) => `- ${m}`).join("\n")}\n- máquinas: ${maquinas}\n`
  );
}
