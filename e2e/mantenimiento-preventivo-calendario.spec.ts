/** e2e/mantenimiento-preventivo-calendario.spec.ts
 *
 * El calendario del preventivo (M10, solo lectura), en el navegador:
 *
 * 1. Con Mantenimiento y Órdenes de trabajo: lo programado, lo estimado y lo vencido caen en su día; «+N más»; tocar
 *    abre el panel del equipo y Escape devuelve el foco; registrar desde el panel lo actualiza; un equipo sin plan
 *    se ve pero no abre nada.
 * 2. Navegar: el rango que se pide, «Hoy», y que una respuesta vieja no pise a la nueva.
 * 3. Si no carga, se dice y se reintenta, sin decir «nada» en vez del error.
 * 4. Con SOLO Mantenimiento: se ve, avisa que no se programa aquí, y Lectura mira sin poder registrar.
 * 5. Cabe en celular (agenda), tablet y laptop; el «hoy» es el de Lima aunque el equipo esté en otra zona.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import {
  alEcosistema,
  API,
  boton,
  crear,
  dni,
  entradaDelMenu,
  enviar,
  equipo,
  formulario,
  lecturaEscrita,
  marca,
  panel,
  pestana,
  registrarEnPanel,
  sembrar,
  servicio,
  vigilar,
} from "./fixtures/preventivo";

const CALENDARIO = /\/preventivo\/calendario\?/;

/** El día de Lima, como lo cuenta el servidor, corrido `mas` días. */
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

const regionDelCalendario = (page: Page) =>
  page.getByRole("region", { name: "Calendario del preventivo" });
const celda = (page: Page, fecha: string) => page.getByRole("gridcell", { name: fecha });
const etiqueta = (page: Page, nombre: RegExp | string) =>
  regionDelCalendario(page).getByRole("button", { name: nombre });
const alCalendario = async (page: Page) => {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Calendario").click();
  await expect(regionDelCalendario(page)).toBeVisible();
};
const siguiente = (page: Page) => page.getByRole("button", { name: "Semanas siguientes" });
const anterior = (page: Page) => page.getByRole("button", { name: "Semanas anteriores" });
const botonHoy = (page: Page) =>
  regionDelCalendario(page).getByRole("button", { name: "Hoy", exact: true });
const encabezado = (page: Page) => regionDelCalendario(page).getByRole("heading", { level: 2 });
const sinDesborde = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const MODULOS = ["mantenimiento", "ordenes_trabajo"];

/** Un volquete con plan y un servicio a 1000 h, listo para programarse. */
async function volquete(page: Page, placa: string, lectura: number) {
  const id = await equipo(page, { placa_codigo: placa, tipo: "Volquete", lectura });
  await servicio(page, id, 1000);
  return id;
}
const programar = (page: Page, equipo_id: number, fecha: string, extra = {}) =>
  crear(page, "/preventivo/programaciones", {
    cliente_uuid: randomUUID(),
    equipo_id,
    fecha,
    hora: "07:30",
    lugar: "Taller",
    duracion_horas: 4,
    ...extra,
  });

test("lo programado, lo estimado y lo vencido caen en su día; tocar abre el equipo y registrar lo actualiza", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-cal-dias");
  let planId = 0;
  const ids: Record<string, number> = {};
  await alEcosistema(page, empresa, async () => {
    // AL-DIA (faltan 150 h → en 15 días), PROXIMO alquilada (no se programa), VENCIDO y NUEVO (sin servicio).
    await sembrar(page);
    planId = (await (await page.request.get(`${API}/planes`)).json()).planes[0].id;
    for (const n of [1, 2, 3, 4, 5]) ids[`PG-${n}`] = await volquete(page, `PG-${n}`, 1100);
    for (const n of [1, 2, 3, 4, 5]) await programar(page, ids[`PG-${n}`], dia(2));
  });
  const fallos = vigilar(page);
  await alCalendario(page);

  await expect(botonHoy(page)).toBeDisabled();
  await expect(celda(page, dia())).toContainText("Hoy");
  await expect(celda(page, lunesDeHoy())).toBeVisible();
  await expect(regionDelCalendario(page).getByRole("gridcell")).toHaveCount(35);
  await expect(regionDelCalendario(page).getByText("Programado", { exact: true })).toBeVisible();

  // Vencido: hoy. Estimado: a los 15 días. Alquilada y sin servicio: no salen.
  await expect(
    celda(page, dia()).getByRole("button", { name: /VENCIDO · MP\d vencido/ })
  ).toBeVisible();
  await expect(
    celda(page, dia(15)).getByRole("button", { name: /AL-DIA · MP2 · vence/ })
  ).toBeVisible();
  await expect(etiqueta(page, /PROXIMO/)).toHaveCount(0);
  await expect(etiqueta(page, /NUEVO/)).toHaveCount(0);

  // Cinco el mismo día: tres a la vista y «+2 más» que los despliega.
  const dosDias = celda(page, dia(2));
  await expect(dosDias.getByRole("button", { name: /^PG-/ })).toHaveCount(3);
  await dosDias.getByRole("button", { name: "+2 más" }).click();
  await expect(dosDias.getByRole("button", { name: /^PG-/ })).toHaveCount(5);
  await expect(dosDias.getByRole("button", { name: /PG-1 · MP2 · 07:30/ })).toHaveAttribute(
    "title",
    /07:30 · sin mecánico · Taller · 4 h/
  );
  await dosDias.getByRole("button", { name: "Ver menos" }).click();
  await expect(dosDias.getByRole("button", { name: /^PG-/ })).toHaveCount(3);

  // Tocar abre el panel del equipo; Escape lo cierra y el foco vuelve a la etiqueta.
  const vencida = celda(page, dia()).getByRole("button", { name: /VENCIDO/ });
  await vencida.click();
  await expect(panel(page)).toContainText("VENCIDO");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect.soft(vencida, "el foco vuelve a la etiqueta que abrió el panel").toBeFocused();

  // Registrar desde el panel actualiza el calendario: el vencido sale de hoy y pasa a su fecha estimada.
  await vencida.click();
  await registrarEnPanel(page).click();
  await lecturaEscrita(page).fill("1400");
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(
    celda(page, dia()).getByRole("button", { name: /VENCIDO · MP\d vencido/ })
  ).toHaveCount(0);
  await expect(etiqueta(page, /VENCIDO · MP1 · vence/)).toHaveCount(1);

  // Sin plan, el equipo programado se sigue viendo pero ya no abre un panel que no tiene de dónde salir.
  const quitado = await page.request.delete(`${API}/planes/${planId}`);
  expect(quitado.status()).toBe(200);
  // Se sale y se vuelve a entrar: lo que otra persona cambió se lee de nuevo.
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await alCalendario(page);
  await expect(celda(page, dia(2)).getByText(/^PG-1 · MP2 · 07:30/)).toBeVisible();
  await expect(celda(page, dia(2)).getByRole("button", { name: /^PG-/ })).toHaveCount(0);
  await expect(etiqueta(page, /AL-DIA/)).toHaveCount(0);

  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("las flechas piden el rango correcto y una respuesta vieja no pisa a la nueva", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-cal-nav");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (CALENDARIO.test(r.url())) pedidos.push(new URL(r.url()).search);
  });
  const lunes = lunesDeHoy();
  await alCalendario(page);
  await expect(encabezado(page)).toBeVisible();
  expect(pedidos[0]).toBe(`?desde=${lunes}&hasta=${sumar(lunes, 34)}`);
  const rangoDeHoy = await encabezado(page).innerText();

  await siguiente(page).click();
  await expect(botonHoy(page)).toBeEnabled();
  await expect(celda(page, sumar(lunes, 28))).toBeVisible();
  expect(pedidos.at(-1)).toBe(`?desde=${sumar(lunes, 28)}&hasta=${sumar(lunes, 62)}`);
  await anterior(page).click();
  await anterior(page).click();
  await expect(celda(page, sumar(lunes, -28))).toBeVisible();
  await botonHoy(page).click();
  await expect(encabezado(page)).toHaveText(rangoDeHoy);
  await expect(botonHoy(page)).toBeDisabled();

  // Se pide la siguiente (queda retenida), se vuelve a hoy, y recién entonces llega la vieja: no se pinta.
  let soltar = () => {};
  const retenida = new Promise<void>((r) => (soltar = r));
  const lejana = `desde=${sumar(lunes, 28)}`;
  await page.route(CALENDARIO, async (r) => {
    if (!r.request().url().includes(lejana)) return r.fallback();
    await retenida;
    await r.continue();
  });
  await siguiente(page).click();
  await expect(regionDelCalendario(page).getByText("Cargando…")).toBeVisible();
  await botonHoy(page).click();
  await expect(encabezado(page)).toHaveText(rangoDeHoy);
  await expect(celda(page, dia())).toContainText("Hoy");
  soltar();
  await page.waitForTimeout(700);
  await expect(encabezado(page)).toHaveText(rangoDeHoy);
  await expect(celda(page, dia())).toContainText("Hoy");
  await expect(regionDelCalendario(page).getByText("Cargando…")).toHaveCount(0);
  await page.unroute(CALENDARIO);
});

test("si no carga se dice, no se confunde con «nada» y se puede reintentar", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-cal-error");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();

  // Sin señal en la primera carga.
  await page.route(CALENDARIO, (r) => r.abort("failed"));
  await pestana(page, "Calendario").click();
  const aviso = regionDelCalendario(page).getByRole("alert");
  await expect(aviso).toContainText("No se pudo cargar el calendario");
  await expect(aviso).toContainText("necesita señal");
  await expect(regionDelCalendario(page).getByText("Nada en estas semanas")).toHaveCount(0);
  await page.unroute(CALENDARIO);
  await aviso.getByRole("button", { name: "Reintentar" }).click();
  await expect(aviso).toHaveCount(0);
  await expect(celda(page, dia()).getByRole("button", { name: /VENCIDO/ })).toBeVisible();

  // Un error del servidor al cambiar de semanas: el aviso aparece y las fechas nuevas no llevan lo de las viejas.
  await page.route(CALENDARIO, (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"Falló"}' })
  );
  await siguiente(page).click();
  await expect(aviso).toContainText("No se pudo cargar el calendario");
  await expect(celda(page, sumar(lunesDeHoy(), 28))).toBeVisible();
  await expect(regionDelCalendario(page).getByRole("gridcell").getByRole("button")).toHaveCount(0);
  await expect(regionDelCalendario(page).getByText("Nada en estas semanas")).toHaveCount(0);
  await page.unroute(CALENDARIO);
  await botonHoy(page).click();
  await expect(aviso).toHaveCount(0);
  await expect(celda(page, dia()).getByRole("button", { name: /VENCIDO/ })).toBeVisible();
});

test("con solo Mantenimiento se ve y avisa que no se programa aquí; Lectura mira sin poder registrar", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-cal-solo");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  const fallos = vigilar(page);
  await alCalendario(page);
  await expect(regionDelCalendario(page).getByText("Programado", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/no tiene Órdenes de trabajo/)).toBeVisible();
  await expect(celda(page, dia()).getByRole("button", { name: /VENCIDO/ })).toBeVisible();
  await expect(celda(page, dia(15)).getByRole("button", { name: /AL-DIA/ })).toBeVisible();

  const documento = dni();
  const password = `Lectura-${m}-9x`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `Lectura ${m}`, dni: documento, password, rol: "lectura" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: documento, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/mantenimiento/preventivo");
  await page.getByLabel("Contraseña temporal").fill(password);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(`Nueva-${m}-7y`);
  await page.getByLabel("Confirmar nueva contraseña").fill(`Nueva-${m}-7y`);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await pestana(page, "Calendario").click({ timeout: 20_000 });
  await expect(regionDelCalendario(page)).toBeVisible();
  await celda(page, dia())
    .getByRole("button", { name: /VENCIDO/ })
    .click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /Registrar/ })).toHaveCount(0);
  await expect(boton(page, "VENCIDO")).toHaveCount(0);
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("cabe en celular (agenda), tablet y laptop", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-cal-tamano");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    // Un texto larguísimo sin espacios: el caso que más desborda.
    const largo = await volquete(page, "PLACA-LARGUISIMA-SIN-ESPACIOS-0123456789", 1100);
    await programar(page, largo, dia(1));
  });
  await alCalendario(page);

  for (const [ancho, alto] of [
    [1366, 768],
    [1024, 768],
    // 780 y no 768 justos: WebKit resta la barra de desplazamiento (ver playwright.config.ts).
    [780, 1024],
    [393, 851],
    [360, 740],
  ]) {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.waitForTimeout(300);
    expect(await sinDesborde(page), `desborda a ${ancho} px`).toBe(true);
    await expect(regionDelCalendario(page)).toBeVisible();
    if (ancho < 780) {
      await expect(page.getByLabel("Agenda")).toBeVisible();
      await expect(page.getByRole("grid", { name: "Cinco semanas" })).toBeHidden();
      const chips = page.getByLabel("Agenda").getByRole("button");
      expect(await chips.count()).toBeGreaterThan(2);
      for (const chip of await chips.all()) {
        const caja = await chip.boundingBox();
        expect(
          caja!.height,
          `una etiqueta mide ${caja!.height} px a ${ancho}`
        ).toBeGreaterThanOrEqual(43);
      }
      await expect(page.getByLabel("Agenda").getByText(/VENCIDO/)).toBeVisible();
    } else {
      await expect(page.getByRole("grid", { name: "Cinco semanas" })).toBeVisible();
      await expect(page.getByLabel("Agenda")).toBeHidden();
    }
  }
  // Las flechas y «Hoy» se pueden tocar con el pulgar.
  await page.setViewportSize({ width: 393, height: 851 });
  for (const b of [anterior(page), siguiente(page)]) {
    const caja = await b.boundingBox();
    expect(caja!.width).toBeGreaterThanOrEqual(43);
    expect(caja!.height).toBeGreaterThanOrEqual(43);
  }
});

test.describe("con el equipo en otra zona horaria", () => {
  test.use({ timezoneId: "Pacific/Kiritimati" });

  test("el «hoy» es el de Lima", async ({ page, request }) => {
    test.setTimeout(180_000);
    const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-cal-zona");
    await alEcosistema(page, empresa, async () => {
      await sembrar(page);
    });
    await alCalendario(page);
    await expect(regionDelCalendario(page)).toBeVisible();
    const hoy = dia();
    await expect(celda(page, hoy)).toContainText("Hoy");
    await expect(celda(page, hoy).getByRole("button", { name: /VENCIDO/ })).toBeVisible();
    await expect(celda(page, lunesDeHoy())).toBeVisible();
  });
});

test("la cuadrícula es accesible y sus controles se pueden tocar", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-cal-acceso");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    for (const n of [1, 2, 3, 4])
      await programar(page, await volquete(page, `PG-${n}`, 1100), dia(2));
  });
  await alCalendario(page);

  // Una cuadrícula ARIA se compone de filas: las celdas y los encabezados de columna no cuelgan directo de ella.
  const sinFila = await regionDelCalendario(page)
    .locator('[role="gridcell"], [role="columnheader"]')
    .evaluateAll(
      (nodos) => nodos.filter((n) => n.parentElement?.getAttribute("role") !== "row").length
    );
  expect.soft(sinFila, "celdas o encabezados fuera de una fila (role=row)").toBe(0);

  for (const ancho of [1366, 1024, 780]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.waitForTimeout(300);
    const mas = celda(page, dia(2)).getByRole("button", { name: /más$/ });
    const caja = await mas.boundingBox();
    // El mínimo de WCAG 2.2 para un objetivo táctil es de 24 px.
    expect
      .soft(caja!.height, `«+N más» mide ${caja!.height} px de alto a ${ancho} px`)
      .toBeGreaterThanOrEqual(24);
    const cortada = await celda(page, dia(2))
      .getByRole("button", { name: /^PG-1 · MP2 · 07:30/ })
      .locator("span")
      .evaluate((s) => s.scrollWidth > s.clientWidth);
    expect.soft(cortada, `la etiqueta de un servicio sale cortada a ${ancho} px`).toBe(false);
  }
});
