/** e2e/mantenimiento-preventivo-lecturas.spec.ts
 *
 * Las lecturas del medidor en el panel de un equipo (M9), con empresas que tienen SOLO Mantenimiento (sin Flota
 * no puede quedar ningún callejón):
 *
 * 1. Anotar: lo que se escribe es lo que se guarda, no retrocede y no se duplica; luego registrar y anular.
 * 2. Anular una lectura pide motivo y recalcula; la de un servicio se anula desde el servicio.
 * 3. Red lenta o caída, respuestas tardías y cambios de otra persona.
 * 4. Cabe en celular, tablet y laptop.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import {
  alEcosistema,
  API,
  aResumen,
  aviso,
  enviar,
  fila,
  focoEnElPanel,
  formulario,
  panel,
  parte,
  registrarEnPanel,
  retener,
  sembrar,
  verEquipo,
  vigilar,
} from "./fixtures/preventivo";

const LECTURAS = /\/preventivo\/equipos\/\d+\/lecturas$/;
const ANULAR = /\/lecturas\/\d+\/anular$/;

const seccion = (page: Page) => parte(page, "Lecturas del medidor");
const filas = (page: Page) => seccion(page).getByRole("listitem");
const actual = (page: Page) => parte(page, "Lectura actual");
const abrir = (page: Page) => seccion(page).getByRole("button", { name: "Anotar lectura" });
const ventana = (page: Page) => page.getByRole("dialog", { name: "Anotar lectura" });
const campo = (page: Page) => ventana(page).getByLabel(/^Lectura del medidor/);
const momento = (page: Page) => ventana(page).getByLabel("Cuándo se leyó");
const guardar = (page: Page) =>
  ventana(page).getByRole("button", { name: /^Anotar lectura|^Anotando/ });
const botonesDeAnular = (page: Page) => seccion(page).getByRole("button", { name: /^Anular/ });
const anularDe = (page: Page, valor: string) =>
  seccion(page).getByRole("button", { name: new RegExp(`^Anular la lectura de ${valor} del `) });
const dialogo = (page: Page) => page.getByRole("dialog", { name: "Anular lectura" });
const motivo = (page: Page) => dialogo(page).getByLabel("Motivo");
const confirmar = (page: Page) =>
  dialogo(page).getByRole("button", { name: /^Anular lectura|^Anulando/ });

interface Lectura {
  id: number;
  valor: number;
  leido_en: string;
  anulada_en: string | null;
}
const lecturasDe = async (page: Page, id: number) =>
  (await (await page.request.get(`${API}/preventivo/equipos/${id}/lecturas`)).json())
    .lecturas as Lectura[];
const vigentes = async (page: Page, id: number) =>
  (await lecturasDe(page, id)).filter((l) => !l.anulada_en).map((l) => l.valor);

async function empezar(page: Page, empresa: Awaited<ReturnType<typeof crearEmpresaSola>>) {
  let ids = { alDia: 0, proximo: 0, vencido: 0, nuevo: 0 };
  await alEcosistema(page, empresa, async () => {
    ids = await sembrar(page);
  });
  await aResumen(page);
  return ids;
}

test("anotar guarda lo escrito, no retrocede ni se duplica, y sigue hasta el servicio", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-lect-anotar");
  const ids = await empezar(page, empresa);
  const envios: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && LECTURAS.test(r.url())) envios.push(r.postDataJSON());
  });

  await verEquipo(page, "NUEVO").click();
  await expect(filas(page)).toHaveText([/50 h.*Anotada por /]);
  await expect(seccion(page)).toContainText("Nuevo");

  // Teclado: abre, no sale de la ventana y Escape devuelve el foco sin cerrar el panel.
  await abrir(page).press("Enter");
  await expect(campo(page)).toBeFocused();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press(i % 3 === 2 ? "Shift+Tab" : "Tab");
    expect(
      await ventana(page).evaluate((d) => d.contains(document.activeElement)),
      `Tab ${i}`
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(ventana(page)).toHaveCount(0);
  await expect(abrir(page)).toBeFocused();

  await abrir(page).click();
  for (const [malo, dice] of [
    ["", "Escribe la lectura"],
    ["-3", "negativa"],
    ["1,2", "5,150.5"],
    ["1200,5", "5,150.5"],
    ["10000000", "demasiado grande"],
  ]) {
    await campo(page).fill(malo);
    await guardar(page).click();
    await expect(ventana(page).getByRole("alert"), `«${malo}»`).toContainText(dice);
  }
  await campo(page).fill("60");
  await momento(page).fill("");
  await guardar(page).click();
  await expect(ventana(page).getByRole("alert")).toContainText("cuándo se leyó");
  await momento(page).fill("2099-01-01T10:00");
  await guardar(page).click();
  await expect(ventana(page).getByRole("alert")).toContainText("futura");
  expect(envios, "nada de eso se envió").toHaveLength(0);
  await page.keyboard.press("Escape");

  // Menor que la vigente: lo rechaza el servidor y no se pierde lo escrito.
  await abrir(page).click();
  await campo(page).fill("10");
  await guardar(page).click();
  await expect(ventana(page).getByRole("alert")).toContainText("menor que el último");
  await expect(campo(page)).toHaveValue("10");
  await page.keyboard.press("Escape");
  const antesDeAbrir = Date.now();
  await abrir(page).click();
  await expect(campo(page)).toBeFocused();
  const yaAbierta = Date.now();
  await page.waitForTimeout(2_000);
  // Corregido en la misma ventana, entra; el doble clic no anota dos veces.
  await campo(page).fill("1,200");
  const antes = envios.length;
  await guardar(page).dblclick();
  await expect(ventana(page)).toHaveCount(0);
  expect(envios.length - antes, "un solo envío").toBe(1);
  const enviado = Date.parse(envios.at(-1)!.leido_en as string);
  expect.soft(enviado, "la hora es la de abrir").toBeGreaterThanOrEqual(antesDeAbrir);
  expect.soft(enviado, "no la de pulsar «Anotar»").toBeLessThanOrEqual(yaAbierta);
  expect(await vigentes(page, ids.nuevo)).toEqual([1200, 50]);
  await expect(actual(page)).toContainText("1,200 h");
  await expect(filas(page).first()).toContainText("1,200 h");
  await expect.poll(() => focoEnElPanel(page), "el foco sigue en el panel").toBe(true);

  // Con una fecha elegida viaja esa fecha; antes de otra lectura no puede ser mayor que ella.
  await abrir(page).click();
  await campo(page).fill("5000");
  await momento(page).fill("2026-01-05T10:00");
  await guardar(page).click();
  await expect(ventana(page).getByRole("alert")).toContainText("mayor que una lectura posterior");
  await campo(page).fill("40");
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  expect(envios.at(-1)).toHaveProperty(
    "leido_en",
    await page.evaluate(() => new Date("2026-01-05T10:00").toISOString())
  );
  await expect(filas(page).last()).toContainText(/40 h.*05\/01\/2026, 10:00/);

  // Sin Flota se completa todo: registrar el servicio y anularlo.
  await registrarEnPanel(page).click();
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  await expect(aviso(page)).toContainText("Al día");
  const delServicio = filas(page).filter({ hasText: "se anula desde el servicio" });
  await expect(delServicio).toHaveCount(1);
  await expect(delServicio).toContainText(/1,200 h.*MP1/);
  await expect(delServicio.getByRole("button")).toHaveCount(0);
  await parte(page, "Servicios registrados")
    .getByRole("button", { name: /^Anular/ })
    .click();
  const ventanaServicio = page.getByRole("dialog", { name: "Anular servicio" });
  await ventanaServicio.getByLabel("Motivo").fill("No se hizo");
  await ventanaServicio.getByRole("button", { name: "Anular servicio" }).click();
  await expect(filas(page).filter({ hasText: "No se hizo" })).toHaveCount(1);
  await expect(seccion(page)).not.toContainText("se anula desde el servicio");
  await expect(actual(page)).toContainText("1,200 h");
});

test("anular una lectura pide motivo, recalcula y es una sola vez", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-lect-anular");
  const ids = await empezar(page, empresa);
  const fallos = vigilar(page);
  const envios: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH" && ANULAR.test(r.url())) envios.push(r.url());
  });

  await verEquipo(page, "VENCIDO").click();
  await expect(aviso(page)).toContainText("vencido");
  await expect(botonesDeAnular(page)).toHaveCount(1);
  await anularDe(page, "1,400 h").click();
  await expect(dialogo(page)).toContainText("1,400 h");
  await expect(motivo(page)).toBeFocused();
  for (const corto of ["", "  ", "no"]) {
    await motivo(page).fill(corto);
    await confirmar(page).click();
    await expect(dialogo(page).getByRole("alert"), `«${corto}»`).toContainText("motivo");
  }
  await page.keyboard.press("Escape");
  await expect(anularDe(page, "1,400 h")).toBeFocused();
  expect(envios).toHaveLength(0);

  await anularDe(page, "1,400 h").click();
  await motivo(page).fill("Se leyó otro equipo");
  await confirmar(page).dblclick();
  await expect(dialogo(page)).toHaveCount(0);
  expect(envios, "una sola anulación").toHaveLength(1);
  await expect(actual(page)).toContainText("1,000 h");
  await expect(aviso(page)).toContainText("Faltan 250 h");
  await expect(filas(page).first()).toContainText(/1,400 h.*Anulada.*por .+: Se leyó otro equipo/);
  await expect(botonesDeAnular(page)).toHaveCount(0);
  await expect.poll(() => focoEnElPanel(page), "el foco sigue en el panel").toBe(true);
  expect(await vigentes(page, ids.vencido)).toEqual([1000]);
  await page.keyboard.press("Escape");
  await expect(fila(page, "VENCIDO")).toContainText("Al día");

  // La única lectura de un equipo sin servicios también se puede anular y volver a anotar.
  await verEquipo(page, "NUEVO").click();
  await anularDe(page, "50 h").click();
  await motivo(page).fill("Nunca marcó eso");
  await confirmar(page).click();
  await expect(actual(page)).toContainText("0 h");
  await abrir(page).click();
  await campo(page).fill("20");
  await guardar(page).click();
  await expect(actual(page)).toContainText("20 h");
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("con red mala, respuestas tardías y otra persona no se duplica ni se engaña", async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-lect-red");
  const ids = await empezar(page, empresa);

  // Las lecturas no cargan: se dice, no se ofrece anotar y se reintenta.
  const soloLectura = async (r: Parameters<Parameters<Page["route"]>[1]>[0]) =>
    r.request().method() === "GET" ? r.abort() : r.continue();
  await page.route(LECTURAS, soloLectura);
  await verEquipo(page, "NUEVO").click();
  await expect(seccion(page).getByRole("alert")).toContainText("No se pudieron cargar");
  await expect(seccion(page)).not.toContainText("Todavía no hay");
  await expect(abrir(page)).toHaveCount(0);
  await page.unroute(LECTURAS);
  await seccion(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(filas(page)).toHaveCount(1);
  await expect.poll(() => focoEnElPanel(page), "tras reintentar").toBe(true);

  // Sin señal se conserva lo escrito; al volver, entra una.
  await abrir(page).click();
  await context.setOffline(true);
  await campo(page).fill("70");
  await guardar(page).click();
  await expect(ventana(page).getByRole("alert")).toContainText("Sin conexión");
  await expect(campo(page)).toHaveValue("70");
  await context.setOffline(false);
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  expect(await vigentes(page, ids.nuevo)).toEqual([70, 50]);

  // El servidor la guarda pero la respuesta se pierde: reenviar no la duplica.
  let perdida = false;
  await page.route(LECTURAS, async (r) => {
    if (r.request().method() !== "POST" || perdida) return r.continue();
    perdida = true;
    await r.fetch();
    await r.abort();
  });
  await abrir(page).click();
  await campo(page).fill("80");
  await guardar(page).click();
  await expect(ventana(page).getByRole("alert")).toContainText("Sin conexión");
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  expect(await vigentes(page, ids.nuevo)).toEqual([80, 70, 50]);
  await page.unroute(LECTURAS);

  // La respuesta tardía de una lectura no cierra la ventana que se abrió después.
  const soltarAnotar = await retener(page, LECTURAS, true, "POST");
  await abrir(page).click();
  await campo(page).fill("90");
  await guardar(page).click();
  await page.keyboard.press("Escape");
  await abrir(page).click();
  await campo(page).fill("95");
  const llego = page.waitForResponse(
    (r) => r.request().method() === "POST" && LECTURAS.test(r.url())
  );
  soltarAnotar();
  await llego;
  await expect(filas(page).first()).toContainText("90 h");
  await expect
    .soft(campo(page), "la segunda ventana sigue abierta con lo escrito")
    .toHaveValue("95", { timeout: 3_000 });
  await page.unroute(LECTURAS);
  if (await ventana(page).isVisible()) await page.keyboard.press("Escape");

  // Otra persona la anula con la ventana abierta.
  await anularDe(page, "90 h").click();
  const noventa = (await lecturasDe(page, ids.nuevo)).find((l) => l.valor === 90)!;
  const otra = await page.request.patch(
    `${API}/preventivo/equipos/${ids.nuevo}/lecturas/${noventa.id}/anular`,
    { data: { motivo: "La anuló otra persona" } }
  );
  expect(otra.status()).toBe(200);
  await motivo(page).fill("Yo también");
  await confirmar(page).click();
  await expect(dialogo(page).getByRole("alert")).toContainText("ya está anulada");
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(filas(page).first()).toContainText("La anuló otra persona");
  await expect(actual(page)).toContainText("80 h");

  // Si la lista tarda más que el resto, lo avisa y no deja escribir sobre lo anterior.
  const soltarLista = await retener(page, LECTURAS, false, "GET");
  await anularDe(page, "80 h").click();
  await motivo(page).fill("Con la red lenta");
  await confirmar(page).click();
  await expect(actual(page)).toContainText("70 h");
  await expect(seccion(page).getByRole("status")).toHaveText("Actualizando…");
  await expect(botonesDeAnular(page)).toHaveCount(0);
  await expect(abrir(page)).toHaveCount(0);
  soltarLista();
  await expect(filas(page).filter({ hasText: "Con la red lenta" })).toHaveCount(1);
  await page.unroute(LECTURAS);
  await page.keyboard.press("Escape");

  // Quitan el equipo con la ventana abierta: se avisa y el panel se cierra.
  await verEquipo(page, "AL-DIA").click();
  await abrir(page).click();
  const quitado = await page.request.patch(`${API}/equipos/${ids.alDia}/quitar`, {
    data: { motivo: "Se vendió" },
  });
  expect(quitado.status()).toBe(200);
  await campo(page).fill("1200");
  await guardar(page).click();
  await expect(ventana(page).getByRole("alert")).toContainText("no existe");
  await ventana(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(fila(page, "AL-DIA")).toHaveCount(0);

  // La lectura de un servicio anulada desde la ficha de la unidad (otro módulo) ya no tiene nada que anular.
  await page.route(LECTURAS, async (r) => {
    const respuesta = await r.fetch();
    const cuerpo = await respuesta.json();
    const suya = cuerpo.lecturas.find((l: { servicio_nivel: number | null }) => l.servicio_nivel);
    suya.anulada_en = "2026-03-01T12:00:00Z";
    suya.motivo_anulacion = "Anulada en la ficha";
    await r.fulfill({ response: respuesta, json: cuerpo });
  });
  await verEquipo(page, "PROXIMO").click();
  const anulada = filas(page).filter({ hasText: "Anulada en la ficha" });
  await expect(anulada).toHaveCount(1);
  await expect
    .soft(anulada, "una lectura ya anulada no pide anularse desde el servicio")
    .not.toContainText("se anula desde el servicio");
});

test("las lecturas y sus ventanas caben en celular, tablet y laptop", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-lect-medidas");
  const ids = await empezar(page, empresa);
  const suelta = (await lecturasDe(page, ids.vencido)).find((l) => l.valor === 1400)!;
  const larga = await page.request.patch(
    `${API}/preventivo/equipos/${ids.vencido}/lecturas/${suelta.id}/anular`,
    { data: { motivo: "m".repeat(300) } }
  );
  expect(larga.status()).toBe(200);
  const nueva = await page.request.post(`${API}/preventivo/equipos/${ids.vencido}/lecturas`, {
    data: { valor: 9_999_999 },
  });
  expect(nueva.status()).toBe(201);
  for (const [ancho, alto] of [
    [360, 640],
    [393, 851],
    [768, 1024],
    [1024, 600],
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width: 1366, height: 900 });
    await aResumen(page);
    await page.setViewportSize({ width: ancho, height: alto });
    await verEquipo(page, "VENCIDO").click();
    await expect(filas(page)).toHaveCount(3);
    const medidas = await panel(page).evaluate((hoja) => {
      const marco = hoja.lastElementChild as HTMLElement;
      const limite = marco.getBoundingClientRect().right + 1;
      return {
        sobra: marco.scrollWidth - marco.clientWidth,
        fuera: [...marco.querySelectorAll<HTMLElement>("*")].filter(
          (el) => el.getBoundingClientRect().right > limite
        ).length,
      };
    });
    expect.soft(medidas.sobra, `${ancho}: desplazamiento lateral`).toBe(0);
    expect.soft(medidas.fuera, `${ancho}: piezas fuera del panel`).toBe(0);
    if (ancho < 640) {
      for (const boton of [abrir(page), botonesDeAnular(page).first()]) {
        expect
          .soft((await boton.boundingBox())!.height, `${ancho}: táctil`)
          .toBeGreaterThanOrEqual(44);
      }
    }
    for (const [boton, dlg, ok] of [
      [abrir(page), ventana(page), guardar(page)],
      [botonesDeAnular(page).first(), dialogo(page), confirmar(page)],
    ]) {
      await boton.click();
      await expect(ok).toBeInViewport();
      await expect(dlg.getByRole("button", { name: "Cancelar" })).toBeInViewport();
      expect
        .soft(await dlg.evaluate((d) => d.scrollWidth - d.clientWidth), `${ancho}: ventana`)
        .toBeLessThanOrEqual(0);
      await page.keyboard.press("Escape");
    }
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  }
});
