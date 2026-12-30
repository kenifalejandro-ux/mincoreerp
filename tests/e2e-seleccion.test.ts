/** tests/e2e-seleccion.test.ts
 *
 * Qué e2e corre el CI en un PR (scripts/e2eSeleccion.ts). Un error acá deja pasar
 * un PR sin probar lo que toca, o vuelve a correr todo por nada.
 */
import { describe, it, expect } from "vitest";
import {
  BASICOS,
  areaDeArchivo,
  partesNocturnas,
  repartir,
  seleccionarE2e,
  tablasDeMigracion,
  type EntradaE2e,
} from "../scripts/e2eSeleccion";

const SPECS: Record<string, string> = {
  "login.spec.ts": "",
  "acceso-por-dni.spec.ts": "@celular",
  "aislamiento-tenants.spec.ts": "",
  "sesion-sin-conexion.spec.ts": "",
  "iperc-matriz-5x5.spec.ts": "",
  "celular-mina-iperc.spec.ts": "@celular",
  "mantenimiento-ordenes.spec.ts": 'await page.request.post("/api/erp/iperc")',
  "mantenimiento-turnos.spec.ts": "// igual que en el IPERC\n/* iperc */ test()",
  "combustible-precios.spec.ts": "",
  "urea-vale-renglones.spec.ts": "@inestable",
  "proveedores-ficha.spec.ts": "",
  "control-tv.spec.ts": "",
};
const sel = (cambiados: string[], extra: Partial<EntradaE2e> = {}) =>
  seleccionarE2e({ cambiados, specs: SPECS, sql: {}, importadores: {}, ...extra });
const sinBasicos = (specs: string[]) => specs.filter((s) => !BASICOS.includes(s));

const DE_IPERC = [
  "celular-mina-iperc.spec.ts",
  "iperc-matriz-5x5.spec.ts",
  "mantenimiento-ordenes.spec.ts",
];

describe("e2e del PR: solo lo que toca", () => {
  it("un cambio de IPERC no corre combustible, proveedores ni Control TV", () => {
    const r = sel([
      "client/src/components/iperc/IpercView.tsx",
      "src/modules/iperc/iperc.service.ts",
      "src/server/schemas/iperc.schema.ts",
      "tests/iperc-usar-ultima-api.test.ts",
      "docs/iperc.md",
    ]);
    expect(r.todo).toBe(false);
    // Entra el de Mantenimiento que usa IPERC, y no el que solo lo nombra en un comentario.
    expect(sinBasicos(r.specs)).toEqual(DE_IPERC);
  });

  it("los básicos corren siempre, aunque el PR no toque el ERP", () => {
    expect(sel(["docs/x.md", ".github/workflows/cd.yml"]).specs).toEqual([...BASICOS].sort());
  });

  it("los viajes son flota, aunque vivan en la carpeta de combustible", () => {
    expect(areaDeArchivo("src/modules/combustible/viajes.service.ts")).toBe("flota");
    expect(areaDeArchivo("client/src/components/combustible/MiViaje.tsx")).toBe("flota");
    expect(areaDeArchivo("src/modules/combustible/precios.service.ts")).toBe("combustible");
  });

  it("los specs creados o modificados corren y se repiten; los borrados no", () => {
    const r = sel(["e2e/control-tv.spec.ts", "e2e/ya-no-existe.spec.ts"]);
    expect(sinBasicos(r.specs)).toEqual(["control-tv.spec.ts"]);
    expect(r.tocados).toEqual(["control-tv.spec.ts"]);
  });
});

describe("e2e del PR: lo compartido o dudoso corre todo", () => {
  it.each([
    "src/server/app.ts",
    "src/modules/registry.ts",
    "client/src/components/layout/Menu.tsx",
    "client/src/offline/cola.ts",
    "client/package-lock.json",
    "playwright.config.ts",
    ".github/workflows/ci.yml",
    "scripts/e2eSeleccion.ts",
    "carpeta/nueva.ts",
  ])("%s", (archivo) => {
    const r = sel(["client/src/components/iperc/IpercView.tsx", archivo]);
    expect(r.todo).toBe(true);
    expect(r.specs).toHaveLength(Object.keys(SPECS).length);
  });

  it("un archivo de un área que importan otras 3 ya es compartido; con una, no", () => {
    const f = "src/modules/iperc/util.ts";
    const de = (...areas: string[]) => ({
      importadores: { [f]: areas.map((a) => `src/modules/${a}/x.ts`) },
    });
    expect(sel([f], de("iperc", "mantenimiento")).todo).toBe(false);
    expect(sel([f], de("mantenimiento", "checklists", "proveedores")).todo).toBe(true);
  });

  it("un área que ningún spec nombra corre todo", () => {
    expect(sel(["src/modules/fatiga/fatiga.service.ts"]).todo).toBe(true);
  });

  it("un fixture corre los specs que lo usan; si lo usa otro fixture, todo", () => {
    const f = "e2e/fixtures/grifos.ts";
    const con = (...quien: string[]) => sel([f], { importadores: { [f]: quien } });
    expect(sinBasicos(con("e2e/combustible-precios.spec.ts").specs)).toEqual([
      "combustible-precios.spec.ts",
    ]);
    expect(con("e2e/combustible-precios.spec.ts", "e2e/fixtures/otro.ts").todo).toBe(true);
    expect(con().todo).toBe(true);
  });
});

describe("e2e del PR: migraciones", () => {
  const f = "migrations/0999_x.sql";
  const con = (sql: string) => sel([f], { sql: { [f]: sql } });

  it("lee las tablas que cambia, no las que consulta, referencia o comenta", () => {
    expect(
      tablasDeMigracion(`
        -- ALTER TABLE usuarios ADD x
        CREATE TABLE IF NOT EXISTS iperc_firmantes (u INT REFERENCES usuarios(id) ON DELETE CASCADE);
        ALTER TABLE public.ipercs ADD COLUMN y TEXT;
        INSERT INTO iperc_items SELECT * FROM equipos ON CONFLICT DO UPDATE SET z = 1;
        UPDATE iperc_lineas_base l SET z = 1;`)
    ).toEqual(["iperc_firmantes", "ipercs", "iperc_items", "iperc_lineas_base"]);
  });

  it("de un área corre esa área; de permisos, usuarios o algo que no se entiende, todo", () => {
    expect(
      sinBasicos(con("ALTER TABLE iperc_lineas_base ADD COLUMN usar_ultima BOOLEAN;").specs)
    ).toEqual(DE_IPERC);
    expect(con("ALTER TABLE ipercs ADD a INT; INSERT INTO usuario_modulos VALUES (1);").todo).toBe(
      true
    );
    expect(con("ALTER TYPE rol_enum ADD VALUE 'x';").todo).toBe(true);
  });
});

describe("e2e: reparto en máquinas", () => {
  const TODO = { todo: true, specs: Object.keys(SPECS), tocados: [], motivos: [] };

  it("la suite entera no lista specs: ninguno puede quedar fuera", () => {
    for (const p of repartir(TODO, SPECS)) expect(p.args).not.toContain(".spec.ts");
  });

  it("con muchos specs usa 3 máquinas de chromium, y la cuarentena va en una sola", () => {
    const muchos = Object.fromEntries(
      Array.from({ length: 142 }, (_, i) => [`a${i}.spec.ts`, i < 2 ? "@inestable" : ""])
    );
    const partes = repartir({ ...TODO, specs: Object.keys(muchos) }, muchos);
    expect(partes.map((p) => p.nombre)).toEqual(["chromium 1/3", "chromium 2/3", "chromium 3/3"]);
    expect(partes.filter((p) => p.cuarentena !== "")).toHaveLength(1);
    expect(partes.map((p) => p.args.match(/--shard=\S+/)?.[0])).toEqual([
      "--shard=1/3",
      "--shard=2/3",
      "--shard=3/3",
    ]);
  });

  it("un PR chico usa una máquina, más la de celular y la que repite sus specs", () => {
    const partes = repartir(sel(["e2e/celular-mina-iperc.spec.ts"]), SPECS);
    expect(partes.map((p) => p.nombre)).toEqual(["chromium", "celular", "specs del PR ×5"]);
    expect(partes[1].args).toContain("e2e/celular-mina-iperc.spec.ts");
    expect(partes[2].args).toMatch(/--repeat-each=5 --retries=0 .*e2e\/celular-mina-iperc\.spec/);
    expect(new Set(partes.map((p) => p.id)).size).toBe(partes.length);
  });

  it("de noche corre todo en los 3 navegadores", () => {
    expect(partesNocturnas().map((p) => p.id)).toEqual(["chromium", "firefox", "webkit"]);
  });
});
