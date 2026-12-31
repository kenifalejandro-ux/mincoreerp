/** e2e/operaciones-tanques.spec.ts
 *
 * Tanques dentro de «Gestión de operaciones» (#848), por navegador: ya no está en el submenú de Combustible y en
 * Operaciones es una tabla con el detalle en un panel (resumen, kardex y lecturas). Desde ahí se registra y se anula
 * una lectura y se abren las ventanas de siempre. Las reglas de cada acción se prueban en las specs de Combustible.
 *
 * El tenant e2e sobrevive entre corridas: todo se busca por las marcas de ESTA corrida, nunca por conteos.
 */
import { randomBytes } from "node:crypto";

import { test, expect } from "@playwright/test";

import { loginPorUI } from "./fixtures/auth";
import { adminA } from "./fixtures/entorno";
import { primerGrifoActivo } from "./fixtures/grifos";

test("Tanques se usa desde Operaciones y ya no está en el menú de Combustible", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  const alta = await page.request.post("/api/erp/combustible", {
    data: {
      codigo: `OT-${marca}`,
      tanque_nombre: `Tanque operaciones ${marca}`,
      tipo_combustible: "diesel_b5",
      unidad: "gal",
      tipo_punto: "fijo",
      capacidad_total: 1100,
      nivel_actual: 805,
      grifo_interno_id: await primerGrifoActivo(page),
    },
  });
  expect(alta.status(), await alta.text()).toBe(201);

  // Ya no está en el submenú, y «Combustible» solo lo despliega: no lleva a una pantalla que salió de él.
  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  await expect(page.getByRole("button", { name: "Tanquetas", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tanques", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Nuevo Tanque" })).toHaveCount(0);

  await page.goto("/operaciones/tanques");
  await expect(page.getByRole("heading", { name: "Control de Combustible", level: 1 })).toBeVisible(
    { timeout: 20_000 }
  );
  const fila = page.getByRole("row", { name: `Tanque OT-${marca}` });
  await expect(fila).toContainText("805 / 1,100 gal", { timeout: 20_000 });

  // ── El detalle del tanque: resumen, lecturas y kardex ───────────────────
  await fila.locator("td").first().click();
  const panel = page.getByRole("dialog", { name: "Detalle del tanque" });
  await expect(panel.getByRole("region", { name: "Datos del tanque" })).toContainText(
    `OT-${marca}`
  );
  await panel.getByRole("tab", { name: "Lecturas" }).click();
  await expect(panel.getByRole("row").filter({ hasText: "805 gal" })).toBeVisible();
  await panel.getByRole("tab", { name: "Kardex" }).click();
  await expect(panel.getByText(/Mediciones/)).toBeVisible({ timeout: 20_000 });

  // ── Registrar una lectura desde el panel y anularla ─────────────────────
  await panel.getByRole("button", { name: "Registrar lectura" }).click();
  await expect(panel).toHaveCount(0);
  await page.getByLabel(/Nivel medido ahora/i).fill("640");
  await page.locator("form").getByRole("button", { name: "Registrar lectura" }).click();
  await expect(fila).toContainText("640 / 1,100 gal", { timeout: 20_000 });

  await fila.getByTitle("Ver historial de lecturas").click();
  await panel
    .getByRole("row")
    .filter({ hasText: "640 gal" })
    .getByRole("button", { name: "Anular" })
    .click();
  const anular = page.getByRole("dialog", { name: "Anular la lectura" });
  await anular.locator("textarea").fill(`Prueba ${marca}`);
  await anular.getByRole("button", { name: /Anular/ }).click();
  await expect(anular).toHaveCount(0);
  await panel.getByRole("button", { name: "Cerrar el panel" }).click();
  await expect(fila).toContainText("805 / 1,100 gal", { timeout: 20_000 });

  // ── Las ventanas grandes se abren a la derecha del menú, no debajo ──────
  await page.getByRole("button", { name: "Talonarios", exact: true }).click();
  const ventana = page.getByRole("dialog").filter({ hasText: "Talonarios de vales" });
  const menu = page.getByRole("complementary", { name: "Menú de Gestión de operaciones" });
  const [v, m] = [await ventana.boundingBox(), await menu.boundingBox()];
  expect(v!.x).toBeGreaterThanOrEqual(m!.x + m!.width);
});
