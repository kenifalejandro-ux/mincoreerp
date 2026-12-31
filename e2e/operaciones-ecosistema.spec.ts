/** e2e/operaciones-ecosistema.spec.ts
 *
 * El ecosistema «Gestión de operaciones» (#841, #842), por navegador, con una empresa que tiene SOLO
 * `combustible`:
 *
 * 1. El administrador ve la entrada, entra, y la dirección es /operaciones.
 * 2. «Volver al ERP» lo devuelve, y Combustible sigue en el menú: la base no quita nada.
 * 3. Abrir /operaciones directamente (F5 o un enlace guardado) se queda ahí.
 *
 * Cisternas se prueba en operaciones-cisternas.spec.ts; aquí, solo lo que ve Lectura.
 *
 * 4. Histórico, Auditoría y Bitácora viven dentro de Operaciones: salen del submenú de Combustible y abren la misma
 *    pantalla, cada una con su dirección propia. Auditoría es solo del administrador y Bitácora, del
 *    administrador y el operador: Lectura no las ve en ningún menú.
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
  await expect(page.getByRole("button", { name: "Tanquetas", exact: true })).toBeVisible();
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

test("Auditoría y Bitácora se abren en Operaciones y ya no están en el menú de Combustible", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const empresa = await crearEmpresaSola(request, "combustible", "operaud");
  const entrada = page.getByRole("button", { name: /Gestión de operaciones/ });
  const menu = page.getByRole("complementary", { name: "Menú de Gestión de operaciones" });
  await entrarPorPrimeraVez(page, empresa, entrada);

  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  await expect(page.getByRole("button", { name: "Tanquetas", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Auditoría", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bitácora", exact: true })).toHaveCount(0);

  await entrada.click();
  await page.getByRole("button", { name: "Centro de operaciones" }).click();
  await menu.getByRole("button", { name: /^Auditoría/ }).click();
  await expect(
    page.getByRole("heading", { name: "Auditoría del período", level: 1 })
  ).toBeVisible();
  // La misma pantalla, con sus datos pedidos al servidor y sin el título del panel de Combustible.
  await expect(page.getByRole("button", { name: "Ver período" })).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByText("Nadie redujo ningún control en este período.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Control de Combustible" })).toBeHidden();
  await expect(page).toHaveURL(/\/operaciones\/auditoria$/);

  await menu.getByRole("button", { name: /^Bitácora/ }).click();
  await expect(page.getByRole("heading", { name: "Bitácora del módulo", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Exportar", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bitácora del módulo" })).toHaveCount(1);
  // Arranca mostrando solo lo que reduce la vigilancia; «Limpiar» trae todo.
  const queHizo = page.getByRole("combobox", { name: "Qué hizo" });
  await expect(queHizo).toHaveValue("solo-aflojan");
  await page.getByRole("button", { name: "Limpiar" }).click();
  await expect(queHizo).toHaveValue("");
  await expect(page).toHaveURL(/\/operaciones\/bitacora$/);

  // Lectura de la misma empresa: ni en el menú de Combustible, ni en Operaciones, ni por la dirección.
  const email = `lectura-${empresa.tenantSlug}@mincoreerp.test`;
  const temporal = `${empresa.password}Lec`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: "Lectura Auditoria", email, password: temporal, rol: "lectura" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  await page.request.post("/api/auth/logout");
  await entrarPorPrimeraVez(page, { ...empresa, email, password: temporal }, entrada);

  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  await expect(page.getByRole("button", { name: "Tanquetas", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Auditoría", exact: true })).toHaveCount(0);
  await entrada.click();
  await page.getByRole("button", { name: "Centro de operaciones" }).click();
  await expect(menu.getByRole("button", { name: /^Histórico/ })).toBeVisible();
  await expect(menu.getByRole("button", { name: /^Auditoría/ })).toHaveCount(0);
  await expect(menu.getByRole("button", { name: /^Bitácora/ })).toHaveCount(0);
  // Cisternas sí la ve, sin botones para registrar y sin las pestañas de quien gestiona.
  await menu.getByRole("button", { name: /^Cisternas/ }).click();
  await expect(page.getByRole("heading", { name: "Cisternas", level: 1 })).toBeVisible();
  const vistas = page.getByRole("group", { name: "Vista de cisternas" });
  await expect(vistas.getByRole("button", { name: /^Historial/ })).toBeVisible();
  await expect(vistas.getByRole("button", { name: /^(Compras|Recepciones)/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Registrar compra" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Recepción sin compra/ })).toHaveCount(0);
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
