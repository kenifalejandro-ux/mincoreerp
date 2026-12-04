/** e2e/mantenimiento-almacen.spec.ts
 *
 * M12 PR2: la pantalla «Recursos conectados · Almacén» del ecosistema de mantenimiento.
 *
 * 1. Con Mantenimiento y Almacén (sin Órdenes de trabajo): abre, las cifras de las órdenes salen «—», se ve el kit
 *    de un servicio próximo contra el stock y «Abrir en Almacén» lleva al módulo del ERP.
 * 2. Sin Almacén: no hay entrada en el menú, la dirección escrita a mano muestra el Centro y la API dice 403.
 * 3. Con órdenes: la cifra y la fila de la orden con su repuesto.
 * 4. Si falla la lectura se avisa y «Reintentar» la vuelve a pedir.
 * 5. Teclado y sin desborde a 1920, 1366 y 393 px.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import {
  alEcosistema,
  API,
  crear,
  entradaDelMenu,
  equipo,
  marca,
  menu,
  servicio,
  vigilar,
} from "./fixtures/preventivo";

const OT = "/api/erp/ordenes_trabajo";
const ALMACEN = /\/api\/erp\/mantenimiento\/recursos\/almacen$/;

const abrir = async (page: Page) => {
  await entradaDelMenu(page, "Almacén").click();
  await expect(page.getByRole("heading", { name: "Almacén", level: 2 })).toBeVisible();
};
const cifra = (page: Page, nombre: string) =>
  page
    .getByRole("region", { name: "Cifras de Almacén" })
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: nombre }) });

async function repuesto(page: Page, codigo: string, nombre: string, stock: number) {
  const r = await page.request.post("/api/erp/repuestos", {
    data: { codigo, nombre, stock, precio: 12 },
  });
  expect(r.status(), await r.text()).toBe(201);
}

/** Un volquete que ya toca el MP2; el MP2 lleva FIL-AIR (sin stock). */
async function sembrarKit(page: Page) {
  await repuesto(page, "FIL-AIR", "Filtro de aire", 0);
  const id = await equipo(page, { placa_codigo: `AL-${marca()}`, tipo: "Volquete", lectura: 1230 });
  await crear(page, "/planes", {
    tipo_equipo: "Volquete",
    medida: "horometro",
    intervalo: 250,
    ciclo: [1, 2, 1, 3],
    niveles: {
      "1": { tareas: ["Cambio de aceite"] },
      "2": { tareas: ["Filtro de aire"], kit: [{ codigo: "FIL-AIR", cantidad: 1 }] },
      "3": { tareas: ["Aceite de corona"] },
    },
  });
  await servicio(page, id, 1000);
}

test("con Mantenimiento y Almacén: kit contra el stock, órdenes en «—» y «Abrir en Almacén»", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "repuestos"], "alm-solo");
  const fallos = vigilar(page);
  await alEcosistema(page, empresa, () => sembrarKit(page));
  await abrir(page);
  expect(new URL(page.url()).pathname).toBe("/mantenimiento/almacen");

  await expect(page.getByRole("status")).toContainText("Órdenes de trabajo");
  await expect(cifra(page, "En órdenes abiertas")).toContainText("—");
  await expect(cifra(page, "Usados sin stock")).toContainText("—");
  await expect(cifra(page, "Servicios sin kit completo")).toContainText("1");
  // Sin Órdenes de trabajo no hay tabla de órdenes, pero el kit sí se ve.
  await expect(
    page.getByRole("heading", { name: "Repuestos de las órdenes de trabajo" })
  ).toHaveCount(0);
  const fila = page.getByRole("row").filter({ hasText: "MP2 · próximo" });
  await expect(fila).toContainText("FIL-AIR × 1 · hay 0");
  await expect(fila).toContainText("Falta 1");
  await expect(page.getByText("1 módulo conectado")).toBeVisible();

  // F5 deja a la persona donde estaba.
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Almacén", level: 2 })).toBeVisible();

  // «Abrir en Almacén» sale del ecosistema y abre el módulo del ERP.
  await page.getByRole("button", { name: /Abrir en Almacén/ }).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByText("Filtro de aire").first()).toBeVisible();
  expect(fallos).toEqual([]);
});

test("sin Almacén: no hay entrada, la dirección muestra el Centro y la API dice 403", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "alm-sin");
  await alEcosistema(page, empresa, async () => {
    await equipo(page, { placa_codigo: `AL-${marca()}`, tipo: "Volquete" });
  });
  await expect(entradaDelMenu(page, "Almacén")).toHaveCount(0);
  await expect(page.getByText("módulo conectado")).toHaveCount(0);
  const r = await page.request.get(`${API}/recursos/almacen`);
  expect(r.status()).toBe(403);

  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/mantenimiento/almacen");
  await expect(menu(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Almacén", level: 2 })).toHaveCount(0);
});

test("con órdenes: la cifra y la fila de la orden con su repuesto", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "repuestos", "ordenes_trabajo"],
    "alm-ordenes"
  );
  const fallos = vigilar(page);
  await alEcosistema(page, empresa, async () => {
    const placa = `AL-${marca()}`;
    const id = await equipo(page, { placa_codigo: placa, tipo: "Cargador" });
    const o = await page.request.post(OT, {
      data: { equipo_id: id, titulo: "Cambio de correa", tipo: "correctivo" },
    });
    expect(o.status(), await o.text()).toBe(201);
    const orden = (await o.json()).id;
    const a = await page.request.post(`${OT}/${orden}/repuestos`, {
      data: { cliente_uuid: randomUUID(), descripcion: "Correa trapezoidal", cantidad: 3 },
    });
    expect(a.status(), await a.text()).toBe(201);
  });
  await abrir(page);
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(cifra(page, "En órdenes abiertas")).toContainText("1");
  await expect(cifra(page, "Usados sin stock")).toContainText("0");
  const fila = page.getByRole("row").filter({ hasText: "Correa trapezoidal" });
  await expect(fila).toContainText("Cambio de correa");
  await expect(fila).toContainText("Texto libre");
  await expect(page.getByText("Ningún servicio próximo.")).toBeVisible();
  expect(fallos).toEqual([]);
});

test("si falla la lectura se avisa y «Reintentar» la vuelve a pedir", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "repuestos"], "alm-error");
  await alEcosistema(page, empresa, () => sembrarKit(page));
  let fallar = true;
  await page.route(ALMACEN, (r) =>
    fallar ? r.fulfill({ status: 500, json: { message: "Se cayó" } }) : r.fallback()
  );
  await abrir(page);
  await expect(page.getByRole("alert")).toContainText("No se pudo leer lo de Almacén");
  // Una pantalla vacía no se hace pasar por «todo en orden».
  await expect(page.getByRole("region", { name: "Cifras de Almacén" })).toHaveCount(0);
  fallar = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(cifra(page, "Servicios sin kit completo")).toContainText("1");
});

test("con teclado se abre el módulo y no hay desborde a 1920, 1366 ni 393 px", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "repuestos"], "alm-vista");
  await alEcosistema(page, empresa, () => sembrarKit(page));
  await abrir(page);
  await expect(cifra(page, "Servicios sin kit completo")).toContainText("1");

  for (const [ancho, alto] of [
    [1920, 1080],
    [1366, 768],
    [393, 851],
  ]) {
    await page.setViewportSize({ width: ancho, height: alto });
    await expect(cifra(page, "Servicios sin kit completo")).toBeVisible();
    const desborde = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(desborde, `desborde horizontal a ${ancho}px`).toBeLessThanOrEqual(0);
    const bajos = await page.locator("main button").evaluateAll((els) =>
      els
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .filter((e) => e.getBoundingClientRect().height < 36)
        .map((e) => e.textContent?.slice(0, 20))
    );
    expect(bajos, `controles de menos de 36 px a ${ancho}px`).toEqual([]);
  }

  // El botón se alcanza y se acciona con el teclado.
  await page.setViewportSize({ width: 1366, height: 768 });
  const boton = page.getByRole("button", { name: /Abrir en Almacén/ });
  await boton.focus();
  await expect(boton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toHaveCount(0);
});
