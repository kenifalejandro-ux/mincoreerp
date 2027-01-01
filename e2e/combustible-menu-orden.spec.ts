/** e2e/combustible-menu-orden.spec.ts
 *
 * El menú de Combustible de la oficina sigue el flujo de la operación: primero los precios, luego la cisterna que
 * recibe, el tanque y la tanqueta que reparten, la urea y la compra en ruta; al final lo que se consulta. Todo eso
 * vive en «Gestión de operaciones»; al administrador ya no le queda el grupo «Combustible» en el menú del ERP.
 * Se lee el orden real del menú en el navegador.
 */
import { test, expect } from "@playwright/test";

import { loginPorUI } from "./fixtures/auth";
import { adminA } from "./fixtures/entorno";

const ORDEN = [
  "Precios",
  "Cisternas",
  "Tanques",
  "Tanquetas",
  "Urea",
  "Compra en ruta",
  "Histórico",
  "Auditoría",
  "Bitácora",
];

test("Combustible vive en Operaciones y su menú sigue el flujo: alta, reparto y consulta", async ({
  page,
}) => {
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  await expect(page.getByRole("button", { name: /^Combustible/ })).toHaveCount(0);

  await page.goto("/operaciones");
  const menu = page.getByRole("complementary", { name: "Menú de Gestión de operaciones" });
  await expect(menu).toBeVisible({ timeout: 20_000 });
  await expect(menu.getByRole("button", { name: /^Bitácora/ })).toBeVisible();
  // Cada entrada puede llevar detrás la etiqueta «Nuevo».
  const textos = (await menu.getByRole("button").allTextContents()).map((t) =>
    t.replace(/Nuevo$/, "").trim()
  );
  expect(textos.filter((t) => ORDEN.includes(t))).toEqual(ORDEN);
});
