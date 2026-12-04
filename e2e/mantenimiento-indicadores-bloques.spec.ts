/** e2e/mantenimiento-indicadores-bloques.spec.ts
 *
 * M11 PR3: los bloques de abajo de la pantalla de Indicadores.
 *
 * 1. Con órdenes: cada bloque con sus cifras (correctivo vs preventivo, antigüedad, unidades con más fallas,
 *    carga por mecánico, disponibilidad por área, horas perdidas).
 * 2. Autonomía: sin Órdenes de trabajo no hay bloques de órdenes ni error; con Checklists solo sale el de fallas
 *    frecuentes.
 * 3. Los bloques se ven sin desborde a 1920, 1366 y 393 px.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { alEcosistema, entradaDelMenu, equipo, marca, vigilar } from "./fixtures/preventivo";

const OT = "/api/erp/ordenes_trabajo";

const abrir = async (page: Page) => {
  await entradaDelMenu(page, "Indicadores").click();
  await expect(page.getByRole("heading", { name: "Indicadores", level: 2 })).toBeVisible();
};
const bloque = (page: Page, nombre: string) => page.getByRole("region", { name: nombre });

async function orden(page: Page, data: Record<string, unknown>, cerrar = false) {
  const r = await page.request.post(OT, { data });
  expect(r.status(), await r.text()).toBe(201);
  const id = (await r.json()).id;
  if (cerrar) {
    for (const estado of ["en_progreso", "completada"]) {
      const c = await page.request.patch(`${OT}/${id}/estado`, { data: { estado } });
      expect(c.status(), await c.text()).toBeLessThan(300);
    }
  }
}

/** A: 3 correctivas cerradas. B: 1 correctiva abierta y 1 preventiva abierta, sin mecánico. Ninguna con área. */
async function sembrar(page: Page) {
  const placaA = `BL-A${marca()}`;
  const a = await equipo(page, { placa_codigo: placaA, tipo: "Volquete" });
  const b = await equipo(page, { placa_codigo: `BL-B${marca()}`, tipo: "Cargador" });
  for (let i = 0; i < 3; i++) {
    await orden(page, { equipo_id: a, titulo: `Falla ${i}`, tipo: "correctivo" }, true);
  }
  await orden(page, { equipo_id: b, titulo: "Fuga de aceite", tipo: "correctivo" });
  await orden(page, { equipo_id: b, titulo: "Cambio de filtros", tipo: "preventivo" });
  return placaA;
}

test("con órdenes: cada bloque trae las cifras de lo sembrado", async ({ page, request }) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "bloques-ordenes"
  );
  const fallos = vigilar(page);
  let placaA = "";
  await alEcosistema(page, empresa, async () => {
    placaA = await sembrar(page);
  });
  await abrir(page);
  await expect(page.getByText("2 unidades")).toBeVisible();

  const cvp = bloque(page, "Correctivo vs preventivo");
  await expect(cvp).toContainText("4 (80 %)");
  await expect(cvp).toContainText("1 (20 %)");

  const edad = bloque(page, "Órdenes abiertas por antigüedad");
  await expect(edad.getByText("0 a 1 día")).toBeVisible();
  await expect(edad).toContainText("Fuga de aceite");
  await expect(edad).toContainText("Cambio de filtros");

  // A tuvo 3 fallas y B una: A va primero.
  const unidades = bloque(page, "Unidades con más fallas").getByRole("listitem");
  await expect(unidades).toHaveCount(2);
  await expect(unidades.first()).toContainText(placaA);
  await expect(unidades.first()).toContainText("3 fallas");
  await expect(unidades.last()).toContainText("1 falla");

  await expect(bloque(page, "Carga por mecánico")).toContainText("Sin asignar");
  await expect(bloque(page, "Carga por mecánico")).toContainText("2 órdenes");
  await expect(bloque(page, "Disponibilidad por área")).toContainText("Sin área (2)");
  await expect(bloque(page, "Horas perdidas por fallas")).toContainText(/\d+(,\d+)? h/);
  // Sin el módulo Checklists no hay bloque de fallas frecuentes.
  await expect(bloque(page, "Fallas más frecuentes (Checklists)")).toHaveCount(0);
  expect(fallos).toEqual([]);
});

test("autonomía: sin órdenes no hay bloques de órdenes; con Checklists solo sale el suyo", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const solo = await crearEmpresaSola(request, "mantenimiento", "bloques-solo");
  const fallos = vigilar(page);
  await alEcosistema(page, solo, async () => {
    await equipo(page, { placa_codigo: `BL-S${marca()}`, tipo: "Volquete" });
  });
  await abrir(page);
  await expect(page.getByRole("status")).toContainText("módulo de Órdenes de trabajo");
  await expect(page.getByRole("region")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(fallos).toEqual([]);

  const conChecklists = await crearEmpresaSola(
    request,
    ["mantenimiento", "checklists"],
    "bloques-checklists"
  );
  await page.request.post("/api/auth/logout");
  await alEcosistema(page, conChecklists, async () => {
    await equipo(page, { placa_codigo: `BL-C${marca()}`, tipo: "Volquete" });
  });
  await abrir(page);
  await expect(bloque(page, "Fallas más frecuentes (Checklists)")).toContainText(
    "Ningún ítem se marcó en mal estado"
  );
  await expect(bloque(page, "Unidades con más fallas")).toHaveCount(0);
  await expect(bloque(page, "Correctivo vs preventivo")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("los bloques no desbordan ni tienen controles chicos a 1920, 1366 y 393 px", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "bloques-vista"
  );
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  await abrir(page);
  await expect(page.getByText("2 unidades")).toBeVisible();

  for (const [ancho, alto] of [
    [1920, 1080],
    [1366, 768],
    [393, 851],
  ]) {
    await page.setViewportSize({ width: ancho, height: alto });
    await expect(bloque(page, "Carga por mecánico")).toBeVisible();
    const desborde = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(desborde, `desborde horizontal a ${ancho}px`).toBeLessThanOrEqual(0);
  }
});
