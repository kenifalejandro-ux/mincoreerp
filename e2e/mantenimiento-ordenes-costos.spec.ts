/** e2e/mantenimiento-ordenes-costos.spec.ts
 *
 * M14, PR 3: la sección «Horas y servicios» del panel de una orden y su costo total.
 *
 * 1. Sin tarifa: se anotan horas (con mecánico) y un servicio; la mano de obra queda sin valorizar y el total es
 *    parcial. Con la tarifa de Configuración el total se completa, contando también los repuestos.
 * 2. Una orden completada sigue admitiendo un servicio (la factura llega después); una cancelada no ofrece anotar.
 * 3. Un dato inválido no se envía y dice por qué; quitar una línea la saca del total.
 * 4. Sin desborde a 1366 y 393 px.
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { alEcosistema, entradaDelMenu, vigilar } from "./fixtures/preventivo";

const OT = "/api/erp/ordenes_trabajo";
const CON = ["mantenimiento", "ordenes_trabajo"];

const panel = (page: Page) => page.getByRole("dialog", { name: "Detalle de la orden" });
const seccion = (page: Page) => panel(page).getByRole("region", { name: "Horas y servicios" });
const formulario = (page: Page, nombre: string) =>
  seccion(page).getByRole("form", { name: nombre });
const costo = (page: Page) => seccion(page).getByLabel("Costo de la orden");

async function orden(page: Page) {
  const r = await page.request.post(OT, {
    data: { activo_texto: "Horno 4", titulo: `Orden ${randomUUID().slice(0, 6)}` },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()).id as number;
}
const estado = async (page: Page, id: number, ...estados: string[]) => {
  for (const e of estados) {
    const r = await page.request.patch(`${OT}/${id}/estado`, { data: { estado: e } });
    expect(r.status(), await r.text()).toBe(200);
  }
};
const abrir = async (page: Page, id: number) => {
  await entradaDelMenu(page, "Órdenes de trabajo").click();
  await page.getByRole("button", { name: `Ver la orden ${id}`, exact: true }).click();
  await expect(seccion(page)).toBeVisible();
};
const cerrarPanel = (page: Page) =>
  panel(page).getByRole("button", { name: "Cerrar el panel" }).click();

test("anota horas y servicios, y el costo total se completa con la tarifa", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "costos-ot");
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    id = await orden(page);
    const r = await page.request.post(`${OT}/${id}/repuestos`, {
      data: {
        cliente_uuid: randomUUID(),
        descripcion: "Abrazadera",
        cantidad: 2,
        precio_unitario: 10,
      },
    });
    expect(r.status(), await r.text()).toBe(201);
  });
  const fallos = vigilar(page);
  await abrir(page, id);
  await expect(seccion(page)).toContainText("Todavía no se anotaron horas ni servicios");
  await expect(seccion(page)).toContainText("Nuevo");
  // Con solo repuestos ya hay costo.
  await expect(costo(page)).toContainText("Costo total: S/ 20.00");

  // Horas inválidas: no se envía y dice por qué.
  await seccion(page).getByRole("button", { name: "Anotar horas" }).click();
  const horas = formulario(page, "Anotar horas");
  await horas.getByLabel("Horas").fill("30");
  await horas.getByRole("button", { name: "Guardar" }).click();
  await expect(seccion(page).getByRole("alert")).toContainText("hasta 24");
  await horas.getByLabel("Horas").fill("2,5");
  await horas.getByLabel("Nota (opcional)").fill("Cambio de faja");
  await horas.getByRole("button", { name: "Guardar" }).click();
  await expect(horas).toHaveCount(0);
  const listaHoras = seccion(page).getByRole("list", { name: "Horas de taller" });
  await expect(listaHoras).toContainText("2.5 h · Sin mecánico");
  await expect(listaHoras).toContainText("Cambio de faja");

  // Un servicio externo.
  await seccion(page).getByRole("button", { name: "Anotar servicio" }).click();
  const servicio = formulario(page, "Anotar servicio");
  await servicio.getByLabel("Servicio").fill("Rectificado de culata");
  await servicio.getByLabel("Proveedor (opcional)").fill("Torno Hnos.");
  await servicio.getByLabel("Monto (S/)").fill("1,250.50");
  await servicio.getByRole("button", { name: "Guardar" }).click();
  await expect(seccion(page).getByRole("list", { name: "Servicios externos" })).toContainText(
    "Torno Hnos. · S/ 1,250.50"
  );

  // Sin tarifa: la mano de obra queda sin valorizar.
  await expect(costo(page)).toContainText("Costo parcial: S/ 1,270.50 (falta la tarifa por hora)");
  await expect(costo(page)).toContainText("Mano de obra sin valorizar (2.5 h)");
  await expect(seccion(page)).toContainText("Gestión de mantenimiento → Configuración");

  // Con la tarifa de Configuración se completa: 20 + 2.5 × 40 + 1,250.50.
  const t = await page.request.put("/api/erp/mantenimiento/config", { data: { tarifa_hora: 40 } });
  expect(t.status()).toBe(200);
  await cerrarPanel(page);
  await abrir(page, id);
  await expect(costo(page)).toContainText("Costo total: S/ 1,370.50");
  await expect(costo(page)).toContainText("Mano de obra S/ 100.00");

  // Quitar las horas las saca del total.
  await seccion(page)
    .getByRole("button", { name: /^Quitar 2\.5 h del/ })
    .click();
  await expect(costo(page)).toContainText("Costo total: S/ 1,270.50");
  expect(fallos).toEqual([]);
});

test("completada sigue admitiendo un servicio; cancelada no ofrece anotar", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "costos-ot-cierre");
  let completada = 0;
  let cancelada = 0;
  await alEcosistema(page, empresa, async () => {
    completada = await orden(page);
    await estado(page, completada, "en_progreso", "completada");
    cancelada = await orden(page);
    await estado(page, cancelada, "cancelada");
  });
  const fallos = vigilar(page);

  await abrir(page, completada);
  await seccion(page).getByRole("button", { name: "Anotar servicio" }).click();
  const servicio = formulario(page, "Anotar servicio");
  await servicio.getByLabel("Servicio").fill("Factura del taller externo");
  await servicio.getByLabel("Monto (S/)").fill("300");
  await servicio.getByRole("button", { name: "Guardar" }).click();
  await expect(costo(page)).toContainText("Costo total: S/ 300.00");

  for (const [ancho, alto] of [
    [1366, 768],
    [393, 851],
  ]) {
    await page.setViewportSize({ width: ancho, height: alto });
    await expect(seccion(page)).toBeVisible();
    const desborde = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(desborde, `desborde horizontal a ${ancho}px`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  await cerrarPanel(page);
  await abrir(page, cancelada);
  await expect(seccion(page)).toContainText("Todavía no se anotaron horas ni servicios");
  await expect(seccion(page).getByRole("button", { name: /^Anotar/ })).toHaveCount(0);
  expect(fallos).toEqual([]);
});
