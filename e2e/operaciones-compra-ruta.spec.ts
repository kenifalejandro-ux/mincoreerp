/** e2e/operaciones-compra-ruta.spec.ts
 *
 * Compra en ruta dentro de «Gestión de operaciones» (#851), por navegador: en Operaciones las boletas salen en una
 * tabla con el estado de su foto, y desde ahí se sube la foto que faltó. El formulario de registro es el mismo del
 * conductor y se prueba en combustible-compra-ruta.spec.ts.
 *
 * Empresa propia: las boletas son solo las de esta prueba, y no hay nada que limpiar.
 */
import { randomBytes } from "node:crypto";

import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez, menuDeOperaciones } from "./fixtures/empresaSola";
import { primerGrifoActivo } from "./fixtures/grifos";

// El PNG más chico que el servidor acepta como comprobante.
const FOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

test("Compra en ruta se usa desde Operaciones: se ve la boleta y se sube su foto", async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const empresa = await crearEmpresaSola(request, ["combustible", "flota"], "opercompra");
  const menu = menuDeOperaciones(page);
  await entrarPorPrimeraVez(page, empresa, menu);

  // ── Datos: una unidad, un proveedor y una compra sin foto ───────────────
  const equipo = await page.request.post("/api/erp/equipos", {
    data: {
      placa_codigo: `CR-${marca}`,
      tipo: "VOLQUETE",
      tipo_medidor: "horometro",
      grifo_interno_id: await primerGrifoActivo(page),
    },
  });
  expect(equipo.status(), await equipo.text()).toBe(201);
  const proveedorNombre = `RUTA OPER ${marca}`;
  const proveedor = await page.request.post("/api/erp/combustible/grifos", {
    data: { nombre: proveedorNombre, abastece_ruta: true },
  });
  expect(proveedor.status(), await proveedor.text()).toBe(201);
  const numero = `B001-${marca}`;
  const compra = await page.request.post("/api/erp/combustible/compras-ruta", {
    data: {
      cliente_uuid: crypto.randomUUID(),
      equipo_id: (await equipo.json()).id,
      grifo_id: (await proveedor.json()).id,
      comprobante_tipo: "boleta",
      comprobante_numero: numero,
      despachado_en: new Date().toISOString(),
      combustible: {
        tipo_combustible: "diesel_b5",
        cantidad: 30,
        unidad: "gal",
        costo_unitario: 17.8,
        lectura_horometro: 5000,
        horas_abastecidas: 12,
      },
    },
  });
  expect(compra.status(), await compra.text()).toBe(201);

  await menu.getByRole("button", { name: /^Compra en ruta/ }).click();
  await expect(page.getByRole("heading", { name: "Compra en ruta", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/operaciones\/compra-en-ruta$/);

  const fila = page.getByRole("row", { name: new RegExp(numero) });
  await expect(fila).toContainText(proveedorNombre, { timeout: 20_000 });
  await expect(fila).toContainText("Sin foto");

  // ── La foto que faltó se sube desde la fila ─────────────────────────────
  await fila
    .getByLabel(`Subir foto de Boleta ${numero}`)
    .setInputFiles({ name: "boleta.png", mimeType: "image/png", buffer: FOTO });
  await expect(fila).toContainText("Con foto", { timeout: 20_000 });
  await expect(
    fila.getByRole("button", { name: `Ver comprobante de Boleta ${numero}` })
  ).toBeVisible();

  // ── Reemplazarla pide motivo ────────────────────────────────────────────
  await fila.getByRole("button", { name: `Reemplazar comprobante de Boleta ${numero}` }).click();
  const ventana = page.getByRole("dialog", { name: "Reemplazar comprobante" });
  await expect(ventana.getByRole("button", { name: "Reemplazar", exact: true })).toBeDisabled();
  await ventana.getByRole("button", { name: "Cancelar" }).click();

  // ── Registrar compra abre el formulario de siempre ──────────────────────
  await page.getByRole("button", { name: "Registrar compra", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Registrar compra en ruta" })).toBeVisible();
});
