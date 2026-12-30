/** e2e/iperc-matriz-5x5.spec.ts
 *
 * La matriz de riesgo 5×5 del formato de la mina en la pantalla de escritorio (#771, PR 2a):
 *  1. Al armar una línea base, cada peligro se evalúa con probabilidad (A-E) y severidad (1-5), inicial y residual; la
 *     pantalla muestra la banda al elegir y el servidor guarda el ranking de la tabla de la mina.
 *  2. Una línea base «por re-evaluar» (la que trae la evaluación vieja 4×4) se evalúa desde su botón, todos los peligros a
 *     la vez, y vuelve a borrador. La marca «por re-evaluar» se simula en la lista: no hay API que cree una vieja.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

const VIEWPORT = { width: 1366, height: 800 };

// El service worker atiende las lecturas de la app y Playwright no ve sus pedidos: se bloquea para poder simular la lista.
test.use({ serviceWorkers: "block" });

async function irALineasBase(page: Page) {
  await page.getByRole("button", { name: "IPERC" }).first().click();
  await page.getByRole("tab", { name: "IPERC de línea base" }).click();
}

const marcar = async (page: Page, cruce: string, prob: string, sev: string) => {
  await page.getByLabel(`${cruce}: probabilidad`).first().selectOption(prob);
  await page.getByLabel(`${cruce}: severidad`).first().selectOption(sev);
};

test("una línea base se arma con la matriz 5×5: banda al elegir y ranking de la tabla de la mina", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(VIEWPORT);
  const empresa = await crearEmpresaSola(request, ["iperc"], "ip5x5");
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  await irALineasBase(page);

  await page.getByRole("button", { name: "+ Nueva Línea Base" }).click();
  const modal = page.locator("form").filter({ hasText: "Ítems de riesgo" });
  await modal.getByLabel("Proceso/actividad").fill("Carguío 5x5");
  await modal.getByPlaceholder("Etapa/actividad").fill("Carguío");
  await modal.getByPlaceholder("Peligro", { exact: true }).fill("Caída de rocas");
  await modal.getByPlaceholder("Riesgo", { exact: true }).fill("Golpe");
  await modal.getByPlaceholder("Medidas de control").fill("Casco y distancia");

  // Sin marcar la evaluación no se puede guardar.
  await modal.getByRole("button", { name: "Crear Línea Base" }).click();
  expect((await page.request.get("/api/erp/iperc/lineas-base")).ok()).toBe(true);
  const antes = await (await page.request.get("/api/erp/iperc/lineas-base")).json();
  expect(antes.data).toHaveLength(0);

  // C-2 → 8 (ALTO); residual E-4 → 23 (BAJO)
  await marcar(page, "Riesgo inicial", "C", "2");
  await expect(modal.getByText("ALTO · 8")).toBeVisible();
  await marcar(page, "Riesgo residual", "E", "4");
  await expect(modal.getByText("BAJO · 23")).toBeVisible();
  await modal.getByRole("button", { name: "Crear Línea Base" }).click();

  await expect(page.getByRole("cell", { name: "Carguío 5x5", exact: true })).toBeVisible({
    timeout: 20_000,
  });
  const lista = await (await page.request.get("/api/erp/iperc/lineas-base")).json();
  const detalle = await (
    await page.request.get(`/api/erp/iperc/lineas-base/${lista.data[0].id}`)
  ).json();
  expect(detalle.items[0]).toMatchObject({
    prob_inicial: "C",
    sev_inicial: 2,
    ranking_inicial: 8,
    banda_inicial: "A",
    prob_residual: "E",
    sev_residual: 4,
    ranking_residual: 23,
    banda_residual: "B",
  });
});

test("una línea base «por re-evaluar» se evalúa entera desde su botón y vuelve a borrador", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(VIEWPORT);
  const empresa = await crearEmpresaSola(request, ["iperc"], "ipre5x5");
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const item = (peligro: string) => ({
    etapa_actividad: "Etapa",
    peligro,
    riesgo: "Riesgo",
    prob_inicial: "A",
    sev_inicial: 5,
    prob_residual: "A",
    sev_residual: 5,
    medidas_control: "Control",
  });
  const creada = await page.request.post("/api/erp/iperc/lineas-base", {
    data: {
      proceso_actividad: "Vieja simulada",
      items: [item("Peligro uno"), item("Peligro dos")],
    },
  });
  expect(creada.status(), await creada.text()).toBe(201);
  const { id } = (await creada.json()) as { id: number };

  // La lista dice que esta línea base trae la evaluación vieja (no hay API para crear una así).
  await page.route(/\/api\/erp\/iperc\/lineas-base(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const real = await route.fetch();
    const cuerpo = await real.json();
    cuerpo.data = cuerpo.data.map((b: { id: number }) =>
      b.id === id ? { ...b, por_reevaluar: true } : b
    );
    await route.fulfill({ response: real, json: cuerpo });
  });
  await page.reload();
  await irALineasBase(page);
  await expect(page.getByText("Por re-evaluar")).toBeVisible({ timeout: 20_000 });
  // Mientras esté por re-evaluar no se aprueba: primero se evalúa.
  await expect(page.getByRole("button", { name: "Aprobar" })).toHaveCount(0);

  await page.getByRole("button", { name: "Re-evaluar" }).click();
  const d = page.getByRole("dialog", { name: "Re-evaluar línea base" });
  await expect(d.getByText("1. Peligro uno")).toBeVisible();
  await expect(d.getByText("Falta evaluar 2 peligros.")).toBeVisible();
  await expect(d.getByRole("button", { name: "Guardar evaluación" })).toBeDisabled();

  const marcarEn = async (n: number, cruce: string, prob: string, sev: string) => {
    await d.getByLabel(`${cruce}: probabilidad`).nth(n).selectOption(prob);
    await d.getByLabel(`${cruce}: severidad`).nth(n).selectOption(sev);
  };
  await marcarEn(0, "Riesgo inicial", "B", "2");
  await marcarEn(0, "Riesgo residual", "D", "3");
  await expect(d.getByText("Falta evaluar 1 peligro.")).toBeVisible();
  await marcarEn(1, "Riesgo inicial", "C", "3");
  await marcarEn(1, "Riesgo residual", "E", "4");
  await d.getByRole("button", { name: "Guardar evaluación" }).click();
  await expect(d).toHaveCount(0, { timeout: 20_000 });

  const detalle = await (await page.request.get(`/api/erp/iperc/lineas-base/${id}`)).json();
  expect(detalle.estado).toBe("borrador");
  // B-2 → 5 (ALTO), D-3 → 17 (BAJO); C-3 → 13 (MEDIO), E-4 → 23 (BAJO)
  expect(detalle.items.map((i: { ranking_inicial: number }) => i.ranking_inicial)).toEqual([5, 13]);
  expect(detalle.items.map((i: { ranking_residual: number }) => i.ranking_residual)).toEqual([
    17, 23,
  ]);
});
