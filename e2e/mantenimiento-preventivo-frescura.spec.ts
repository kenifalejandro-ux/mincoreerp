/** e2e/mantenimiento-preventivo-frescura.spec.ts
 *
 * Que el calendario del preventivo no muestre cosas viejas (M10, cierre):
 *
 * 1. «Hoy» pasa solo al día siguiente pasada la medianoche de Lima, y los datos se piden de nuevo.
 * 2. Entrar a la pestaña o abrir un panel relee lo que cambió, sin peticiones de más.
 * 3. Un equipo al que le quitaron el plan mientras se miraba el calendario.
 * 4. Una respuesta vieja no pisa a la nueva.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import {
  alEcosistema,
  API,
  entradaDelMenu,
  pestana,
  panel,
  sembrar,
  vigilar,
} from "./fixtures/preventivo";

const CALENDARIO = /\/preventivo\/calendario\?/;
const RESUMEN = /\/api\/erp\/mantenimiento\/preventivo$/;
const PLANES = /\/api\/erp\/mantenimiento\/planes$/;

const dia = (mas = 0) =>
  new Date(Date.now() + mas * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });
const sumar = (fecha: string, dias: number) =>
  new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const lunesDeHoy = () => {
  const hoy = dia();
  return sumar(hoy, -((new Date(`${hoy}T00:00:00Z`).getUTCDay() + 6) % 7));
};

const region = (page: Page) => page.getByRole("region", { name: "Calendario del preventivo" });
const celda = (page: Page, fecha: string) => page.getByRole("gridcell", { name: fecha });
const encabezado = (page: Page) => region(page).getByRole("heading", { level: 2 });
const siguiente = (page: Page) => page.getByRole("button", { name: "Semanas siguientes" });
const entrar = async (page: Page) => {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
};
const alCalendario = async (page: Page) => {
  await entrar(page);
  await pestana(page, "Calendario").click();
  await expect(region(page)).toBeVisible();
  await expect(celda(page, dia())).toBeVisible();
};
const contar = (page: Page) => {
  const n = { calendario: 0, resumen: 0, planes: 0 };
  page.on("request", (r) => {
    if (r.method() !== "GET") return;
    if (CALENDARIO.test(r.url())) n.calendario++;
    else if (RESUMEN.test(r.url())) n.resumen++;
    else if (PLANES.test(r.url())) n.planes++;
  });
  return n;
};

test("«Hoy» pasa solo al día siguiente pasada la medianoche de Lima y se piden los datos de nuevo", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-fresco-hoy");
  // Son las 23:58 del día de hoy en Lima (04:58 UTC del día siguiente).
  await page.clock.install({ time: new Date(`${sumar(dia(), 1)}T04:58:00Z`) });
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  await alCalendario(page);
  await expect(celda(page, dia())).toContainText("Hoy");
  await expect(celda(page, dia(1))).not.toContainText("Hoy");
  const n = contar(page);

  await page.clock.fastForward("05:00");
  await expect(celda(page, dia(1))).toContainText("Hoy");
  // De domingo a lunes el calendario pasa a la semana nueva y el domingo deja de verse: se vuelve atrás para mirarlo.
  const domingo = new Date(`${dia()}T00:00:00Z`).getUTCDay() === 0;
  if (domingo) {
    await expect(celda(page, dia())).toHaveCount(0);
    await page.getByRole("button", { name: "Semanas anteriores" }).click();
  }
  await expect(celda(page, dia())).not.toContainText("Hoy");
  // Los días «pasados» se corren con él.
  await expect(celda(page, dia())).toHaveClass(/slate-50/);
  // Y lo que el servidor calcula contando desde hoy (vencidos, fechas estimadas) se pide otra vez. Si el cambio de día
  // cruza de semana el rango ya cambia por sí solo (domingo → lunes), y eso no prueba nada.
  if (!domingo) {
    await expect
      .configure({ soft: true })
      .poll(() => n.calendario, {
        message: "el día cambió pero el calendario no volvió a pedir sus datos",
        timeout: 5_000,
      })
      .toBeGreaterThan(0);
  }
});

test("entrar a la pestaña o abrir un panel relee lo que cambió, sin peticiones de más", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-fresco-peticiones");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  const fallos = vigilar(page);
  await entrar(page);
  await expect(pestana(page, "Resumen")).toHaveAttribute("aria-selected", "true");
  const n = contar(page);

  // Entrar al calendario: UNA lectura de cada cosa (antes el calendario pedía dos veces).
  await pestana(page, "Calendario").click();
  await expect(celda(page, dia())).toBeVisible();
  await expect(celda(page, dia()).getByRole("button", { name: /VENCIDO/ })).toBeVisible();
  await page.waitForTimeout(800);
  expect(n).toEqual({ calendario: 1, resumen: 1, planes: 1 });

  // Abrir un panel desde el calendario: una lectura nueva de cada cosa, no más.
  await celda(page, dia())
    .getByRole("button", { name: /VENCIDO/ })
    .click();
  await expect(panel(page)).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(n).toEqual({ calendario: 2, resumen: 2, planes: 2 });
  await page.keyboard.press("Escape");
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("un equipo sin plan, quitado mientras se miraba el calendario: el panel no se queda con lo viejo", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-fresco-plan");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  const fallos = vigilar(page);
  await alCalendario(page);
  const chip = celda(page, dia()).getByRole("button", { name: /VENCIDO/ });
  await expect(chip).toBeVisible();

  // Otra persona quita el plan; esta pantalla todavía no lo sabe.
  const planes = (await (await page.request.get(`${API}/planes`)).json()).planes as {
    id: number;
  }[];
  expect((await page.request.delete(`${API}/planes/${planes[0].id}`)).status()).toBe(200);

  // Al tocar la etiqueta se relee: el panel no debe quedarse abierto con un plan que ya no existe.
  await chip.click();
  await expect(panel(page)).toHaveCount(0, { timeout: 8_000 });
  // Y la etiqueta deja de ser un botón que no lleva a ninguna parte.
  await expect(celda(page, dia()).getByRole("button", { name: /VENCIDO/ })).toHaveCount(0);
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("una respuesta vieja del calendario no pisa a la nueva cuando se abre un panel y se cambia de semanas", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-fresco-vieja");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  await alCalendario(page);
  const lunes = lunesDeHoy();
  const rangoDeHoy = await encabezado(page).innerText();

  // La lectura del calendario que sigue al abrir el panel queda retenida; mientras tanto se pasa de semanas.
  let soltar = () => {};
  const retenida = new Promise<void>((r) => (soltar = r));
  let primera = true;
  await page.route(CALENDARIO, async (r) => {
    if (primera && r.request().url().includes(`desde=${lunes}&`)) {
      primera = false;
      await retenida;
    }
    await r.continue();
  });
  await celda(page, dia())
    .getByRole("button", { name: /VENCIDO/ })
    .click();
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await siguiente(page).click();
  await expect(celda(page, sumar(lunes, 28))).toBeVisible();
  const rangoLejano = await encabezado(page).innerText();
  expect(rangoLejano).not.toBe(rangoDeHoy);
  soltar();
  await page.waitForTimeout(800);
  await expect(encabezado(page)).toHaveText(rangoLejano);
  await expect(celda(page, sumar(lunes, 28))).toBeVisible();
  await expect(celda(page, dia())).toHaveCount(0);
  await page.unroute(CALENDARIO);
});
