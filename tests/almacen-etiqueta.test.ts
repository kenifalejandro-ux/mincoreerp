/** tests/almacen-etiqueta.test.ts
 *
 * El módulo «Repuestos» se muestra como «Almacén» (E5-11, PR 4), pero su id interno NO cambia: renombrarlo exige una
 * migración (como pasó con `equipos` → `flota`). Servidor y cliente dicen lo mismo.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { MODULOS } from "../src/modules/registry";

describe("El módulo Repuestos se muestra como Almacén", () => {
  it("en el servidor: la etiqueta es «Almacén» y el id sigue siendo «repuestos»", () => {
    const m = MODULOS.find((x) => x.id === "repuestos");
    expect(m?.label).toBe("Almacén");
    expect(MODULOS.filter((x) => x.label === "Almacén")).toHaveLength(1);
    expect(MODULOS.some((x) => x.label === "Repuestos")).toBe(false);
  });

  it("en el cliente: la entrada con id «repuestos» dice «Almacén» (se lee el archivo: importarlo trae React)", () => {
    const fuente = readFileSync(resolve(__dirname, "../client/src/modules/registry.tsx"), "utf8");
    const entrada = /id: "repuestos",[\s\S]*?label: "([^"]+)"/.exec(fuente);
    expect(entrada?.[1]).toBe("Almacén");
    expect(fuente).not.toMatch(/label: "Repuestos"/);
  });
});
