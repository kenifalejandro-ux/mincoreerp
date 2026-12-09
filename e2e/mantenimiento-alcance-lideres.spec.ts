/** e2e/mantenimiento-alcance-lideres.spec.ts
 *
 * F2b-1b-2: el panel «Líderes y su alcance» de Configuración, con una empresa que tiene SOLO el módulo
 * `mantenimiento`. El administrador le da a un líder un turno y un conductor, guarda, y el servidor lo resuelve a
 * las personas que alcanza; al volver a entrar las reglas siguen ahí y se pueden quitar.
 */
import { randomBytes } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

test.use({ serviceWorkers: "block" });

const menuDe = (page: Page) =>
  page.getByRole("complementary", { name: "Menú de Gestión de mantenimiento" });

test("el administrador define el alcance de un líder y queda guardado", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "alcance-lideres");
  await entrarPorPrimeraVez(page, empresa, menuDe(page));

  const marca = randomBytes(3).toString("hex").toUpperCase();
  const dniDe = (p: string) =>
    `${p}${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const crear = async (nombre: string, rol: string, prefijo: string) => {
    const r = await page.request.post("/api/erp/usuarios", {
      data: { nombre, dni: dniDe(prefijo), password: `Clave-${marca}-9x`, rol },
    });
    expect(r.status(), await r.text()).toBe(201);
  };
  const lider = `Líder Alcance ${marca}`;
  const conductor = `Conductor Alcance ${marca}`;
  await crear(lider, "leader_mina", "93");
  await crear(conductor, "conductor_mina", "92");
  const t = await page.request.post("/api/erp/mantenimiento/turnos", {
    data: { nombre: "Turno A" },
  });
  expect(t.status(), await t.text()).toBe(201);

  await menuDe(page)
    .getByRole("button", { name: /^Configuración/ })
    .click();
  const panel = page.getByRole("region", { name: "Líderes y su alcance" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: new RegExp(lider) }).click();
  await expect(panel.getByText("Todavía no lidera a nadie")).toBeVisible();

  // Una regla de turno y una de persona; el líder no se ofrece a sí mismo.
  await panel.getByRole("combobox", { name: "Tipo de regla" }).selectOption("turno");
  await panel.getByRole("combobox", { name: "Qué lidera" }).selectOption({ label: "Turno A" });
  await panel.getByRole("button", { name: "Agregar regla" }).click();
  await panel.getByRole("combobox", { name: "Tipo de regla" }).selectOption("persona");
  await expect(
    panel.getByRole("combobox", { name: "Qué lidera" }).locator("option", { hasText: lider })
  ).toHaveCount(0);
  await panel.getByRole("combobox", { name: "Qué lidera" }).selectOption({ label: conductor });
  await panel.getByRole("button", { name: "Agregar regla" }).click();
  await expect(panel.getByRole("listitem")).toHaveCount(2);

  await panel.getByRole("button", { name: "Guardar alcance" }).click();
  await expect(panel.getByText("Hoy lidera: 1 persona y 0 unidades")).toBeVisible();
  await expect(panel.getByRole("button", { name: new RegExp(`${lider}.*2 reglas`) })).toBeVisible();

  // Está en el servidor.
  const lista = await page.request.get("/api/erp/mantenimiento/lideres");
  const lideres = (await lista.json()) as { nombre: string; reglas: number }[];
  expect(lideres.find((l) => l.nombre === lider)?.reglas).toBe(2);

  // Quitar una regla y guardar.
  await panel.getByRole("button", { name: `Quitar Turno A del alcance de ${lider}` }).click();
  await panel.getByRole("button", { name: "Guardar alcance" }).click();
  await expect(panel.getByRole("button", { name: new RegExp(`${lider}.*1 regla`) })).toBeVisible();
});
