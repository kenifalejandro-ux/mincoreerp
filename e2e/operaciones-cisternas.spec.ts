/** e2e/operaciones-cisternas.spec.ts
 *
 * Cisternas dentro de «Gestión de operaciones» (#846), por navegador: ya no está en el submenú de Combustible y en
 * Operaciones es una tabla con el detalle en un panel. Desde ahí el administrador habilita y anula una compra,
 * reparte lo que quedó en una cisterna y revisa las recepciones. Las reglas de cada acción se prueban en las specs
 * de Cisternas y en las del servidor.
 *
 * El tenant e2e sobrevive entre corridas: todo se busca por las marcas de ESTA corrida, nunca por conteos.
 */
import { randomBytes } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { loginPorUI } from "./fixtures/auth";
import { adminA } from "./fixtures/entorno";
import { primerGrifoActivo } from "./fixtures/grifos";

const enDias = (n: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(
    new Date(Date.now() + n * 86_400_000)
  );

async function crear(page: Page, ruta: string, data: object) {
  const r = await page.request.post(ruta, { data });
  expect(r.status(), `${ruta}: ${await r.text()}`).toBe(201);
  return (await r.json()) as { id: string | number };
}

/** Una cisterna con 700 gal (llegaron 995 de un documento de 1000) y una compra que la cancha aún no ve. */
async function preparar(page: Page, marca: string) {
  const sede = await primerGrifoActivo(page);
  const proveedor = await crear(page, "/api/erp/combustible/grifos", { nombre: `PROVOP ${marca}` });
  const equipo = await crear(page, "/api/erp/equipos", {
    placa_codigo: `OP-${marca}`,
    tipo: "VOLQUETE",
    tipo_medidor: "horometro",
    grifo_interno_id: sede,
  });
  const tanque = await crear(page, "/api/erp/combustible", {
    codigo: `OC-${marca}`,
    tanque_nombre: `Tanque operaciones ${marca}`,
    tipo_combustible: "diesel_b5",
    unidad: "gal",
    tipo_punto: "fijo",
    capacidad_total: 1100,
    nivel_actual: 805,
    requiere_documento: true,
    modo_excedente_recepcion: "flexible",
    grifo_interno_id: sede,
  });
  const compra = (numero: string, cantidad: number, llega: number) =>
    crear(page, "/api/erp/combustible/compras-cisterna", {
      grifo_interno_id: sede,
      grifo_id: proveedor.id,
      tipo_combustible: "diesel_b5",
      tipo_documento: "guia_remision",
      numero_documento: numero,
      fecha_compra: enDias(-1),
      llegada_estimada: enDias(llega),
      cantidad_facturada: cantidad,
      costo_unitario: 15.35,
    });
  const recibida = await compra(`REC-${marca}`, 1000, 0);
  const recepcion = await crear(page, "/api/erp/combustible/recepciones", {
    combustible_id: tanque.id,
    grifo_id: proveedor.id,
    compra_id: Number(recibida.id),
    cantidad: 995,
    costo_unitario: 15.35,
    reparto_excedente: [{ destino: "cisterna", cantidad: 700 }],
  });
  await compra(`PEN-${marca}`, 2500, 3);
  return { equipoId: Number(equipo.id), recepcionId: String(recepcion.id) };
}

test("Cisternas se usa desde Operaciones y ya no está en el menú de Combustible", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  const { recepcionId } = await preparar(page, marca);

  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  await expect(page.getByRole("button", { name: "Tanquetas", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cisternas", exact: true })).toHaveCount(0);

  await page.goto("/operaciones/cisternas");
  await expect(page.getByRole("heading", { name: "Cisternas", level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  const vistas = page.getByRole("group", { name: "Vista de cisternas" });

  // ── La compra que la cancha aún no ve se habilita desde su fila ─────────
  const porLlegar = page.getByRole("row", { name: `Cisterna por llegar PEN-${marca}` });
  await expect(porLlegar).toContainText("aún no la ve la cancha");
  await porLlegar.getByRole("button", { name: "Habilitar a la cancha" }).click();
  await expect(porLlegar).toContainText("según el documento");

  // ── La cisterna: la fila, su detalle y el reparto desde el panel ────────
  const fila = page.getByRole("row", { name: `Recepción #${recepcionId}`, exact: true });
  await expect(fila).toContainText(/700\s*\/ 700 gal/);
  await fila.click();
  const panel = page.getByRole("dialog", { name: "Detalle de la cisterna" });
  await expect(panel.getByRole("region", { name: "Origen de la cisterna" })).toContainText(
    `REC-${marca}`
  );
  await expect(panel.getByRole("region", { name: "Adónde fue lo que llegó" })).toContainText(
    "pasa la tolerancia"
  );
  await panel.getByRole("button", { name: "Repartir" }).click();
  await expect(panel).toHaveCount(0);
  await page.locator("#cis-unidad").selectOption({ label: `OP-${marca}` });
  await page.locator("#cis-serie").fill(`P${marca}`);
  await page.locator("#cis-vale").fill("1");
  await page.locator("#cis-medidor").fill("100");
  await page.locator("#cis-cantidad").fill("200");
  await page.getByRole("button", { name: "Registrar salida" }).click();
  await expect(
    page.getByText(`Salida registrada: 200 gal de la cisterna a OP-${marca}.`)
  ).toBeVisible();
  await expect(fila).toContainText(/500\s*\/ 700 gal/);

  // ── Compras: anular pide el motivo ──────────────────────────────────────
  await vistas.getByRole("button", { name: /^Compras/ }).click();
  const compra = page.getByRole("row", { name: `Compra PEN-${marca}` });
  await compra.getByRole("button", { name: "Anular" }).click();
  const confirmar = page.getByRole("button", { name: "Anular compra" });
  await expect(confirmar).toBeDisabled();
  await page.locator("#compra-motivo").fill("Prueba automatizada");
  await confirmar.click();
  await expect(page.getByText(`Compra PEN-${marca} anulada.`)).toBeVisible();
  await expect(compra).toHaveCount(0);

  // ── Recepciones: lo descargado contra el documento ──────────────────────
  await vistas.getByRole("button", { name: /^Recepciones/ }).click();
  const recepcion = page.getByRole("row", { name: `Recepción ${recepcionId}`, exact: true });
  await expect(recepcion).toContainText("−5 gal");
  await recepcion.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByRole("dialog", { name: "Detalle de la recepción" })).toContainText(
    "295 al tanque · 700 de sobrante"
  );
});
