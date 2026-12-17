import { randomBytes } from "node:crypto";

import { test, expect } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { alEcosistema, entradaDelMenu, equipo, menu } from "./fixtures/preventivo";

test("el líder ve solo las cifras de su alcance y no carga catálogos generales", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "ordenes_trabajo"], "f7-lider");
  await alEcosistema(page, empresa);

  const marca = randomBytes(3).toString("hex").toUpperCase();
  const equipoDelLider = await equipo(page, { placa_codigo: `F7-${marca}-A`, tipo: "Volquete" });
  const equipoAjeno = await equipo(page, { placa_codigo: `F7-${marca}-B`, tipo: "Cargador" });
  for (const [equipo_id, titulo] of [
    [equipoDelLider, "Orden del equipo"],
    [equipoAjeno, "Orden ajena"],
  ] as const) {
    const orden = await page.request.post("/api/erp/ordenes_trabajo", {
      data: { equipo_id, titulo, tipo: "correctivo" },
    });
    expect(orden.status(), await orden.text()).toBe(201);
  }

  const dni = `93${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const password = `Lider-${marca}-9x`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `Líder ${marca}`, dni, password, rol: "leader_mina" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  const alcance = await page.request.put(
    `/api/erp/mantenimiento/lideres/${(await alta.json()).id}/alcance`,
    { data: { reglas: [{ tipo: "unidad", id: equipoDelLider }] } }
  );
  expect(alcance.status(), await alcance.text()).toBe(200);

  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { tenantSlug: empresa.tenantSlug, identificador: dni, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/");
  const cambio = page.locator("#passwordActual");
  const entrada = page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first();
  // Se espera a que haya cargado una de las dos pantallas antes de preguntar cuál es.
  await cambio.or(entrada).first().waitFor({ timeout: 40_000 });
  if (await cambio.isVisible()) {
    await cambio.fill(password);
    await page.locator("#passwordNueva").fill(`Lider-${marca}-Nueva9x`);
    await page.locator("#confirmacion").fill(`Lider-${marca}-Nueva9x`);
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
  }
  await expect(entrada).toBeVisible({ timeout: 20_000 });

  const peticiones: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/erp\/mantenimiento\/(equipos|areas)(?:\?|$)/.test(r.url())) {
      peticiones.push(r.url());
    }
  });
  const respuestaResumen = page.waitForResponse((r) =>
    r.url().endsWith("/api/erp/mantenimiento/resumen")
  );
  await entrada.click();
  await page.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
  const resumen = await respuestaResumen;
  expect(resumen.status()).toBe(200);
  expect(await resumen.json()).toMatchObject({ total: 1, ordenes: { abiertas: 1 } });
  await expect(page.getByRole("region", { name: "Resumen del mantenimiento" })).toContainText(
    "Unidades operativas"
  );
  await expect(
    menu(page).getByRole("button", { name: /Centro de mantenimiento|Indicadores/ })
  ).toHaveCount(2);
  await expect(menu(page).getByRole("button", { name: /Equipos|Órdenes|Preventivo/ })).toHaveCount(
    0
  );

  const respuestaIndicadores = page.waitForResponse((r) =>
    r.url().includes("/api/erp/mantenimiento/indicadores?")
  );
  await entradaDelMenu(page, "Indicadores").click();
  const indicadores = await respuestaIndicadores;
  expect(indicadores.status()).toBe(200);
  expect(await indicadores.json()).toMatchObject({ unidades: 1, costos: null });
  await expect(page.getByRole("heading", { name: "Indicadores de tu equipo" })).toBeVisible();
  for (const filtro of ["Tipo de unidad", "Área", "Propiedad"]) {
    await expect(page.getByRole("combobox", { name: filtro })).toHaveCount(0);
  }
  await expect(page.getByText("Costos del periodo")).toHaveCount(0);
  expect(peticiones).toEqual([]);

  for (const [width, height] of [
    [393, 851],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    const desborde = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(desborde, `desborde horizontal a ${width}px`).toBeLessThanOrEqual(0);
  }
});
