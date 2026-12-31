/** e2e/operaciones-tanquetas.spec.ts
 *
 * Tanquetas dentro de «Gestión de operaciones» (#849), por navegador: ya no está en el submenú de Combustible y en
 * Operaciones son tarjetas claras, una por tanqueta. Desde ahí se da de alta, se edita y se abre el historial. Las
 * reglas de cargar, asignar y retornar se prueban en las specs de tanquetas de Combustible.
 *
 * El tenant e2e sobrevive entre corridas: todo se busca por las marcas de ESTA corrida, nunca por conteos.
 */
import { randomBytes } from "node:crypto";

import { test, expect } from "@playwright/test";

import { loginPorUI } from "./fixtures/auth";
import { adminA } from "./fixtures/entorno";
import { primerGrifoActivo } from "./fixtures/grifos";

test("Tanquetas se usa desde Operaciones y ya no está en el menú de Combustible", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const codigo = `TQO-${marca}`;
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  const sede = await primerGrifoActivo(page);

  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  await expect(page.getByRole("button", { name: "Urea", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tanquetas", exact: true })).toHaveCount(0);

  await page.goto("/operaciones/tanquetas");
  await expect(page.getByRole("heading", { name: "Tanquetas", level: 1 })).toBeVisible({
    timeout: 20_000,
  });

  // ── Alta ────────────────────────────────────────────────────────────────
  await page.getByRole("button", { name: "Nueva tanqueta" }).click();
  await page.locator("#tanqueta-grifo").selectOption(String(sede));
  await page.locator("#tanqueta-codigo").fill(codigo);
  await page.getByRole("button", { name: "Guardar" }).click();

  const tarjeta = page.getByRole("article", { name: `Tanqueta ${codigo}` });
  await expect(tarjeta).toContainText("0 gal", { timeout: 20_000 });
  await expect(tarjeta).toContainText("En planta");
  await expect(tarjeta).toContainText("Sin unidad asignada");
  // Vacía: no hay nada que retornar.
  await expect(tarjeta.getByRole("button", { name: `Retornar ${codigo} al tanque` })).toHaveCount(
    0
  );
  await expect(
    tarjeta.getByRole("button", { name: `Asignar ${codigo} a una unidad` })
  ).toBeVisible();

  // ── Historial: la ventana se abre a la derecha del menú ─────────────────
  await tarjeta.getByRole("button", { name: `Historial de ${codigo}` }).click();
  const ventana = page.getByRole("dialog").filter({ hasText: `Historial de ${codigo}` });
  await expect(ventana.getByText("Sin movimientos todavía.")).toBeVisible();
  const menu = page.getByRole("complementary", { name: "Menú de Gestión de operaciones" });
  const [v, m] = [await ventana.boundingBox(), await menu.boundingBox()];
  expect(v!.x).toBeGreaterThanOrEqual(m!.x + m!.width);
  await ventana.getByRole("button", { name: "Cerrar" }).click();

  // ── Edición: darla de baja pide motivo y la tarjeta lo muestra ──────────
  await tarjeta.getByRole("button", { name: `Editar ${codigo}` }).click();
  await page.getByLabel("Activa").uncheck();
  await page.locator("#tanqueta-motivo").fill(`Prueba ${marca}`);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(tarjeta).toContainText("De baja", { timeout: 20_000 });
  await expect(tarjeta).toContainText(`Prueba ${marca}`);
  await expect(tarjeta.getByRole("button", { name: `Asignar ${codigo} a una unidad` })).toHaveCount(
    0
  );
});
