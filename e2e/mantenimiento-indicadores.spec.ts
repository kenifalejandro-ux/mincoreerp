/** e2e/mantenimiento-indicadores.spec.ts
 *
 * M11 PR2: la pantalla de Indicadores del ecosistema de mantenimiento.
 *
 * 1. Con solo Mantenimiento: abre, avisa que faltan las órdenes y muestra el cumplimiento del preventivo.
 * 2. Con órdenes: las tarjetas con su meta ✓/✗ y las 7 barras.
 * 3. Filtros: un pedido por cambio, la respuesta vieja no pisa a la nueva, el error se puede reintentar.
 * 4. Teclado, dirección propia (F5) y sin desborde a 1920, 1366 y 393 px.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { alEcosistema, entradaDelMenu, equipo, marca, vigilar } from "./fixtures/preventivo";

const INDICADORES = /\/api\/erp\/mantenimiento\/indicadores\?/;
const OT = "/api/erp/ordenes_trabajo";

const abrir = async (page: Page) => {
  await entradaDelMenu(page, "Indicadores").click();
  await expect(page.getByRole("heading", { name: "Indicadores", level: 2 })).toBeVisible();
};
const tarjeta = (page: Page, nombre: string) =>
  page.getByRole("article").filter({ has: page.getByRole("heading", { name: nombre }) });
const periodo = (page: Page, dias: number) =>
  page.getByRole("group", { name: "Periodo" }).getByRole("button", { name: `${dias} días` });

/** Dos unidades y tres correctivas ya cerradas: MTBF = 2 × 30 × 10 / 3 = 200 h (no llega a la meta de 300). */
async function sembrar(page: Page) {
  const a = await equipo(page, { placa_codigo: `IN-A${marca()}`, tipo: "Volquete" });
  await equipo(page, { placa_codigo: `IN-B${marca()}`, tipo: "Cargador" });
  for (let i = 0; i < 3; i++) {
    const r = await page.request.post(OT, {
      data: { equipo_id: a, titulo: `Falla ${i}`, tipo: "correctivo" },
    });
    expect(r.status(), await r.text()).toBe(201);
    const id = (await r.json()).id;
    for (const estado of ["en_progreso", "completada"]) {
      const c = await page.request.patch(`${OT}/${id}/estado`, { data: { estado } });
      expect(c.status(), await c.text()).toBeLessThan(300);
    }
  }
}

test("solo con Mantenimiento: abre, avisa que faltan las órdenes y muestra el preventivo", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "ind-solo");
  const fallos = vigilar(page);
  await alEcosistema(page, empresa, async () => {
    await equipo(page, { placa_codigo: `IN-S${marca()}`, tipo: "Volquete" });
  });
  await abrir(page);
  expect(new URL(page.url()).pathname).toBe("/mantenimiento/indicadores");
  await expect(page.getByRole("status")).toContainText("módulo de Órdenes de trabajo");
  await expect(tarjeta(page, "Cumplimiento del preventivo")).toBeVisible();
  // Recién llegada la empresa no hay fotos diarias: se dice, no se inventan barras.
  await expect(tarjeta(page, "Cumplimiento del preventivo")).toContainText("Aún sin historial");
  await expect(tarjeta(page, "Cumplimiento del preventivo").getByRole("listitem")).toHaveCount(0);
  await expect(tarjeta(page, "Disponibilidad")).toHaveCount(0);
  await expect(tarjeta(page, "MTTR (tiempo de reparación)")).toHaveCount(0);
  // F5 deja a la persona donde estaba. Se entra de nuevo antes: recargar justo después del cambio obligatorio de
  // clave vuelve a pedirlo (el JWT sigue diciendo que falta hasta el próximo inicio de sesión).
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Indicadores", level: 2 })).toBeVisible();
  expect(fallos).toEqual([]);
});

test("con órdenes: tarjetas con su meta y 7 barras por tarjeta", async ({ page, request }) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "ind-ordenes"
  );
  const fallos = vigilar(page);
  await alEcosistema(page, empresa, () => sembrar(page));
  await abrir(page);

  await expect(page.getByText("2 unidades")).toBeVisible();
  const mtbf = tarjeta(page, "MTBF (entre fallas)");
  await expect(mtbf).toContainText("200 h");
  await expect(mtbf).toContainText("✗ No cumple");
  await expect(mtbf).toContainText("3 fallas");
  await expect(tarjeta(page, "Disponibilidad")).toContainText("✓ Cumple");
  await expect(tarjeta(page, "MTTR (tiempo de reparación)")).toContainText("3 reparaciones");
  for (const t of ["Disponibilidad", "MTTR (tiempo de reparación)", "MTBF (entre fallas)"]) {
    await expect(tarjeta(page, t).getByRole("listitem")).toHaveCount(7);
  }
  // Sin historial no hay barras del preventivo.
  await expect(tarjeta(page, "Cumplimiento del preventivo").getByRole("listitem")).toHaveCount(0);
  expect(fallos).toEqual([]);
});

test("filtros: un pedido por cambio y una respuesta vieja no pisa a la nueva", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "ind-filtros"
  );
  await alEcosistema(page, empresa, () => sembrar(page));
  await abrir(page);
  await expect(page.getByText("2 unidades")).toBeVisible();
  await expect(periodo(page, 30)).toHaveAttribute("aria-pressed", "true");

  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (INDICADORES.test(r.url())) pedidos.push(new URL(r.url()).search);
  });
  await page.getByLabel("Tipo de unidad").selectOption("Cargador");
  await expect(page.getByText("1 unidad", { exact: true })).toBeVisible();
  expect(pedidos).toEqual(["?dias=30&tipo=Cargador"]);

  // La respuesta de 90 días llega tarde y distinta: no debe quedar a la vista.
  await page.getByLabel("Tipo de unidad").selectOption("");
  await expect(page.getByText("2 unidades")).toBeVisible();
  await page.route(/dias=90/, async (r) => {
    const resp = await r.fetch();
    const cuerpo = await resp.json();
    await new Promise((f) => setTimeout(f, 1500));
    await r.fulfill({ response: resp, json: { ...cuerpo, unidades: 99 } });
  });
  await periodo(page, 90).click();
  await periodo(page, 7).click();
  await expect(periodo(page, 7)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("2 unidades")).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(page.getByText("99 unidades")).toHaveCount(0);
  await expect(page.getByText("2 unidades")).toBeVisible();
});

test("si falla la lectura se avisa y «Reintentar» la vuelve a pedir", async ({ page, request }) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "ind-error"
  );
  await alEcosistema(page, empresa, () => sembrar(page));
  let fallar = true;
  await page.route(INDICADORES, (r) =>
    fallar ? r.fulfill({ status: 500, json: { message: "Se cayó" } }) : r.fallback()
  );
  await abrir(page);
  await expect(page.getByRole("alert")).toContainText("No se pudieron leer los indicadores");
  // Una pantalla vacía no se hace pasar por «todo en orden».
  await expect(page.getByRole("article")).toHaveCount(0);
  fallar = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(tarjeta(page, "MTBF (entre fallas)")).toContainText("200 h");
});

test("con teclado se cambia el periodo y no hay desborde a 1920, 1366 ni 393 px", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "ind-vista"
  );
  await alEcosistema(page, empresa, () => sembrar(page));
  await abrir(page);
  await expect(page.getByText("2 unidades")).toBeVisible();

  await periodo(page, 30).focus();
  await page.keyboard.press("Tab");
  await expect(periodo(page, 90)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(periodo(page, 90)).toHaveAttribute("aria-pressed", "true");
  await expect(periodo(page, 30)).toHaveAttribute("aria-pressed", "false");

  for (const [ancho, alto] of [
    [1920, 1080],
    [1366, 768],
    [393, 851],
  ]) {
    await page.setViewportSize({ width: ancho, height: alto });
    await expect(tarjeta(page, "MTBF (entre fallas)")).toBeVisible();
    const desborde = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(desborde, `desborde horizontal a ${ancho}px`).toBeLessThanOrEqual(0);
    // Los botones y filtros se tocan con el dedo.
    const bajos = await page.locator("main button, main select").evaluateAll((els) =>
      els
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .filter((e) => e.getBoundingClientRect().height < 36)
        .map((e) => e.textContent?.slice(0, 20))
    );
    expect(bajos, `controles de menos de 36 px a ${ancho}px`).toEqual([]);
  }
});

test("con historial: el cumplimiento muestra sus 7 semanas y la variación contra hace N días", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "ind-historial");
  const fallos = vigilar(page);
  await alEcosistema(page, empresa, async () => {
    await equipo(page, { placa_codigo: `IN-H${marca()}`, tipo: "Volquete" });
  });
  // La tarea nocturna aún no corrió en una empresa recién creada: se le pone la serie a la respuesta real.
  await page.route(INDICADORES, async (r) => {
    const resp = await r.fetch();
    const cuerpo = await resp.json();
    const base = Date.now() - 49 * 24 * 3_600_000;
    const valores = [null, null, 60, 75, 80, 90, 100];
    await r.fulfill({
      response: resp,
      json: {
        ...cuerpo,
        cumplimiento_preventivo: { valor: 95, meta: 90, cumple: true },
        cumplimiento_historial: {
          semanas: valores.map((valor, i) => ({
            desde: new Date(base + i * 7 * 24 * 3_600_000).toISOString(),
            valor,
          })),
          anterior: 85,
          dias_de_historial: 12,
        },
      },
    });
  });
  await abrir(page);
  const t = tarjeta(page, "Cumplimiento del preventivo");
  await expect(t).toContainText("95 %");
  await expect(t).toContainText("+10 pts vs. hace 30 días");
  await expect(t).toContainText("12 días de historial");
  await expect(t.getByRole("listitem")).toHaveCount(7);
  await expect(t.getByRole("listitem").first()).toContainText("sin datos");
  await expect(t.getByRole("listitem").last()).toContainText("100");

  for (const [ancho, alto] of [
    [1366, 768],
    [393, 851],
  ]) {
    await page.setViewportSize({ width: ancho, height: alto });
    await expect(t).toBeVisible();
    const desborde = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(desborde, `desborde horizontal a ${ancho}px`).toBeLessThanOrEqual(0);
  }
  expect(fallos).toEqual([]);
});

test("costos: el bloque compara el periodo con el presupuesto y lista las unidades más caras", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "ind-costos"
  );
  const fallos = vigilar(page);
  await alEcosistema(page, empresa, async () => {
    const a = await equipo(page, { placa_codigo: `IN-C${marca()}`, tipo: "Volquete" });
    const r = await page.request.post(OT, {
      data: { equipo_id: a, titulo: "Culata", tipo: "correctivo" },
    });
    expect(r.status(), await r.text()).toBe(201);
    const id = (await r.json()).id;
    const s = await page.request.post(`${OT}/${id}/servicios`, {
      data: { cliente_uuid: crypto.randomUUID(), descripcion: "Rectificado", monto: 1200 },
    });
    expect(s.status(), await s.text()).toBe(201);
    for (const estado of ["en_progreso", "completada"]) {
      const c = await page.request.patch(`${OT}/${id}/estado`, { data: { estado } });
      expect(c.status(), await c.text()).toBeLessThan(300);
    }
    const cfg = await page.request.put("/api/erp/mantenimiento/config", {
      data: { presupuesto_mensual: 1000 },
    });
    expect(cfg.status()).toBe(200);
  });
  await abrir(page);
  const bloque = page.getByRole("region", { name: "Costos del periodo" });
  await expect(bloque).toContainText("S/ 1,200.00");
  await expect(bloque).toContainText("✗ Sobre el presupuesto");
  await expect(bloque).toContainText("Presupuesto del periodo: S/ 1,000.00");
  await expect(bloque.getByRole("list", { name: "Reparto del costo" })).toContainText(
    "Servicios externos"
  );
  await expect(page.getByRole("region", { name: "Unidades más caras" })).toContainText(
    /IN-C.* · 1 orden/
  );
  await page.setViewportSize({ width: 393, height: 851 });
  await expect(bloque).toBeVisible();
  const desborde = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(desborde).toBeLessThanOrEqual(0);
  expect(fallos).toEqual([]);
});
