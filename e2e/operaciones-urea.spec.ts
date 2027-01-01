/** e2e/operaciones-urea.spec.ts
 *
 * Urea dentro de «Gestión de operaciones» (#850), por navegador: ya no está en el submenú de Combustible y en
 * Operaciones las acciones van en el encabezado y el historial se elige con una lista. Desde ahí se registra un
 * vale del almacén y se abre el kardex. Las reglas de stock, envases y compras se prueban en las specs de urea.
 *
 * Empresa propia: los movimientos y el historial son solo los de esta prueba, y no hay nada que limpiar.
 */
import { randomBytes } from "node:crypto";

import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { primerGrifoActivo } from "./fixtures/grifos";

test("Urea se usa desde Operaciones y ya no está en el menú de Combustible", async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const empresa = await crearEmpresaSola(request, ["combustible", "flota"], "operurea");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /Gestión de operaciones/ })
  );

  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  await expect(page.getByRole("button", { name: "Compra en ruta" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Urea", exact: true })).toHaveCount(0);

  // ── Datos: una unidad, un proveedor y una entrada al almacén ────────────
  const placa = `UR-${marca}`;
  const equipo = await page.request.post("/api/erp/equipos", {
    data: {
      placa_codigo: placa,
      tipo: "VOLQUETE",
      grifo_interno_id: await primerGrifoActivo(page),
    },
  });
  expect(equipo.status(), await equipo.text()).toBe(201);
  const proveedorNombre = `UREA OPER ${marca}`;
  const proveedor = await page.request.post("/api/erp/combustible/grifos", {
    data: {
      nombre: proveedorNombre,
      abastece_ruta: false,
      abastece_tanque: false,
      abastece_urea: true,
    },
  });
  expect(proveedor.status(), await proveedor.text()).toBe(201);
  const entrada = await page.request.post("/api/erp/combustible/recepciones", {
    data: {
      cliente_uuid: crypto.randomUUID(),
      producto: "urea",
      grifo_id: (await proveedor.json()).id,
      lineas: [{ presentacion: "caja", cantidad_bultos: 5, costo_unitario: 90 }],
    },
  });
  expect(entrada.status(), await entrada.text()).toBe(201);

  await page.goto("/operaciones/urea");
  await expect(page.getByRole("heading", { name: "Control de Urea", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole("region", { name: "Almacén de urea" })).toBeVisible();

  // ── Vale del almacén desde el encabezado ────────────────────────────────
  const serie = `OP-${marca}`;
  await page.getByRole("button", { name: "Vale del almacén" }).click();
  await page.getByLabel("Serie del talonario").fill(serie);
  await page.getByLabel("N° de vale").fill("1");
  await page.getByLabel("Unidad").fill(placa);
  await page.getByLabel("Proveedor").selectOption({ label: proveedorNombre });
  await page.getByLabel("Presentación").first().selectOption("caja");
  await page.getByLabel("Cantidad").first().fill("1");
  await page.getByRole("button", { name: "Registrar vale" }).click();

  // El vale sale en los movimientos y en el historial. Allí no hay columna «Origen»: todos son del almacén.
  const documento = `${serie}-00001`;
  await expect(page.getByRole("row", { name: new RegExp(documento) })).toHaveCount(2, {
    timeout: 20_000,
  });
  await expect(page.getByRole("columnheader", { name: "Acciones" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Origen" })).toHaveCount(0);

  // ── El historial se elige con la lista «Vista» ──────────────────────────
  await page.getByLabel("Vista").selectOption("entradas");
  // La entrada queda dos veces en pantalla: en los movimientos y ahora también en el historial.
  await expect(page.getByRole("row", { name: new RegExp(proveedorNombre) })).toHaveCount(2, {
    timeout: 20_000,
  });

  // ── Kardex: la ventana se abre a la derecha del menú ────────────────────
  await page.getByRole("button", { name: "Kardex", exact: true }).click();
  const ventana = page.getByRole("dialog", { name: "Kardex de urea" });
  await expect(ventana).toBeVisible();
  const menu = page.getByRole("complementary", { name: "Menú de Gestión de operaciones" });
  const [v, m] = [await ventana.boundingBox(), await menu.boundingBox()];
  expect(v!.x).toBeGreaterThanOrEqual(m!.x + m!.width);
});
