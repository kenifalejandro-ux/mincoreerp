/** e2e/operaciones-ecosistema.spec.ts
 *
 * El ecosistema «Gestión de operaciones» (#841, #842), por navegador, con una empresa que tiene SOLO
 * `combustible`:
 *
 * 1. El administrador ve la entrada, entra, y la dirección es /operaciones.
 * 2. «Volver al ERP» lo devuelve, y Combustible sigue en el menú: la base no quita nada.
 * 3. Abrir /operaciones directamente (F5 o un enlace guardado) se queda ahí.
 *
 * 4. Histórico vive dentro de Operaciones: sale del submenú de Combustible y abre la misma pantalla, con su
 *    dirección propia.
 *
 * Una empresa sin Flota, Viajes ni Combustible no ve la entrada ni entra escribiendo la dirección. Quién la ve por
 * perfil se prueba en tests/ecosistemas.test.ts.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

test("con solo Combustible, Operaciones abre y no quita nada del menú", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const empresa = await crearEmpresaSola(request, "combustible", "oper");
  const entrada = page.getByRole("button", { name: /Gestión de operaciones/ });
  const menu = page.getByRole("complementary", { name: "Menú de Gestión de operaciones" });
  await entrarPorPrimeraVez(page, empresa, entrada);

  await entrada.click();
  await page.getByRole("button", { name: "Centro de operaciones" }).click();
  await expect(menu).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole("heading", { name: "Centro de operaciones", level: 1 })
  ).toBeVisible();
  await expect(page).toHaveURL(/\/operaciones$/);

  await menu.getByRole("button", { name: /Volver al ERP/ }).click();
  await expect(entrada).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /^Combustible/ })).toBeVisible();
  await expect(page).not.toHaveURL(/\/operaciones/);

  // Entrar de nuevo (recargar justo después del cambio de clave vuelve a pedirlo) y abrir la dirección.
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/operaciones");
  await expect(menu).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/operaciones$/);
});

test("Histórico se abre en Operaciones y ya no está en el menú de Combustible", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const empresa = await crearEmpresaSola(request, "combustible", "operhist");
  const entrada = page.getByRole("button", { name: /Gestión de operaciones/ });
  const menu = page.getByRole("complementary", { name: "Menú de Gestión de operaciones" });
  await entrarPorPrimeraVez(page, empresa, entrada);

  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  await expect(page.getByRole("button", { name: "Tanques", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Histórico" })).toHaveCount(0);

  await entrada.click();
  await page.getByRole("button", { name: "Centro de operaciones" }).click();
  await menu.getByRole("button", { name: /^Histórico/ }).click();
  await expect(page.getByRole("heading", { name: "Histórico", level: 1 })).toBeVisible();
  await expect(page.getByRole("option", { name: /Ranking de consumo por conductor/ })).toHaveCount(
    1
  );
  await expect(page).toHaveURL(/\/operaciones\/historico$/);

  // Abrir la dirección directamente (F5 o un enlace guardado).
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/operaciones/historico");
  await expect(page.getByRole("heading", { name: "Histórico", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
});

test("sin Flota, Viajes ni Combustible no hay Operaciones", async ({ page, request }) => {
  test.setTimeout(120_000);
  const empresa = await crearEmpresaSola(request, "proveedores", "sinoper");
  const menuProveedores = page.getByRole("complementary", {
    name: "Menú de Gestión de proveedores",
  });
  await entrarPorPrimeraVez(page, empresa, menuProveedores);
  await expect(page.getByRole("button", { name: /Gestión de operaciones/ })).toHaveCount(0);

  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/operaciones");
  await expect(menuProveedores).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole("complementary", { name: "Menú de Gestión de operaciones" })
  ).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/operaciones/);
});
