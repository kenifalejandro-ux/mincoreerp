/** e2e/mantenimiento-ordenes-repuestos.spec.ts
 *
 * La sección «Repuestos» del panel de una orden (E5-11, PR 3), en el navegador:
 *
 * 1. Flujo completo con Almacén: anotar del catálogo y escrito, costo, cerrar y ver qué pasó con el stock.
 * 2. El buscador: respuesta tardía, error y sin resultados.
 * 3. Doble clic, sin señal y una orden que otra persona cerró con el formulario abierto.
 * 4. Lectura mira; sin Almacén se escribe.
 * 5. Celular y foco.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { alEcosistema, dni, entradaDelMenu, marca, vigilar } from "./fixtures/preventivo";

const OT = "/api/erp/ordenes_trabajo";
const CON = ["mantenimiento", "ordenes_trabajo", "repuestos"];
const CATALOGO = /\/ordenes_trabajo\/repuestos\/catalogo\?/;
const ANOTAR = /\/ordenes_trabajo\/\d+\/repuestos$/;

const panel = (page: Page) => page.getByRole("dialog", { name: "Detalle de la orden" });
const seccion = (page: Page) => panel(page).getByRole("region", { name: "Repuestos" });
const agregar = (page: Page) => seccion(page).getByRole("button", { name: "Agregar repuesto" });
const formulario = (page: Page) => seccion(page).getByRole("form", { name: "Agregar repuesto" });
const buscador = (page: Page) => formulario(page).getByPlaceholder("Código o nombre");
const lineas = (page: Page) =>
  seccion(page).getByRole("list", { name: "Repuestos de la orden" }).getByRole("listitem");
const anotar = (page: Page) =>
  formulario(page).getByRole("button", { name: /^Anotar repuesto|^Anotando/ });
const resultado = (page: Page, texto: RegExp | string) =>
  formulario(page)
    .getByRole("list", { name: "Resultados del catálogo" })
    .getByRole("button", { name: texto });

async function repuesto(page: Page, codigo: string, nombre: string, stock: number, precio: number) {
  const r = await page.request.post("/api/erp/repuestos", {
    data: { codigo, nombre, stock, precio },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()).id as number;
}
async function orden(page: Page, iniciar = true) {
  const r = await page.request.post(OT, {
    data: { activo_texto: "Horno 4", titulo: `Orden ${randomUUID().slice(0, 6)}` },
  });
  expect(r.status(), await r.text()).toBe(201);
  const id = (await r.json()).id as number;
  if (iniciar) {
    const e = await page.request.patch(`${OT}/${id}/estado`, { data: { estado: "en_progreso" } });
    expect(e.status()).toBe(200);
  }
  return id;
}
const abrir = async (page: Page, id: number) => {
  await entradaDelMenu(page, "Órdenes de trabajo").click();
  await page.getByRole("button", { name: `Ver la orden ${id}`, exact: true }).click();
  await expect(seccion(page)).toBeVisible();
};
const stockDe = async (page: Page, id: number) =>
  (await (await page.request.get("/api/erp/repuestos")).json()).data.find(
    (x: { id: number }) => x.id === id
  ).stock as number;
const lineasApi = async (page: Page, id: number) =>
  (await (await page.request.get(`${OT}/${id}/repuestos`)).json()).lineas as { estado: string }[];

test("flujo completo con Almacén: anotar, costo, cerrar y ver qué pasó con el stock", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "rep-flujo");
  const ids: Record<string, number> = {};
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    ids.filtro = await repuesto(page, "FIL-1", "Filtro de aire grande", 5, 85.5);
    ids.valvula = await repuesto(page, "VAL-2", "Válvula de admisión", 0, 0);
    id = await orden(page);
  });
  const fallos = vigilar(page);
  const envios: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && ANOTAR.test(r.url())) envios.push(r.postDataJSON());
  });
  await abrir(page, id);
  await expect(seccion(page)).toContainText("Todavía no se anotó ningún repuesto");
  await expect(seccion(page)).toContainText("Nuevo");

  // Del catálogo, buscando sin tildes y por palabras sueltas.
  await agregar(page).click();
  await buscador(page).fill("filtro grande");
  await resultado(page, /FIL-1/).click();
  await expect(formulario(page)).toContainText("Stock 5 · S/ 85.50 c/u");
  await formulario(page).getByLabel("Cantidad").fill("2");
  await anotar(page).click();
  await expect(lineas(page)).toHaveCount(1);
  await expect(lineas(page).first()).toContainText("FIL-1 · Filtro de aire grande");
  await expect(lineas(page).first()).toContainText("2 unidades · sin precio");
  await expect(lineas(page).first()).toContainText("Por descontar");
  expect(envios[0]).toMatchObject({ repuesto_id: ids.filtro, cantidad: 2 });
  expect(envios[0]).not.toHaveProperty("precio_unitario");

  // Sin stock en el catálogo: avisa que es normal y se anota igual.
  await agregar(page).click();
  await buscador(page).fill("valvula");
  await resultado(page, /VAL-2/).click();
  await expect(formulario(page)).toContainText("es normal mientras no se cargue el inventario");
  await anotar(page).click();
  await expect(lineas(page)).toHaveCount(2);

  // Escrito, con precio.
  await agregar(page).click();
  await formulario(page).getByRole("button", { name: "Escribirlo" }).click();
  await formulario(page).getByLabel("Repuesto", { exact: true }).fill("Perno especial");
  await formulario(page)
    .getByLabel(/^Precio/)
    .fill("12.5");
  await formulario(page).getByLabel("Cantidad").fill("4");
  await anotar(page).click();
  await expect(lineas(page)).toHaveCount(3);
  await expect(lineas(page).nth(2)).toContainText("4 unidades · S/ 12.50 c/u · S/ 50.00");
  // Todavía no hay precio del catálogo fijado: el costo se muestra parcial.
  await expect(seccion(page)).toContainText("Costo parcial: S/ 50.00 (2 sin precio)");

  // Quitar una línea.
  await seccion(page).getByRole("button", { name: "Quitar Perno especial" }).click();
  await expect(lineas(page)).toHaveCount(2);
  await expect(seccion(page)).not.toContainText("Costo parcial");

  // Cerrar: sale del stock lo que hay, queda «usado sin stock» lo que no, y el aviso lo dice.
  await panel(page).getByRole("button", { name: "Completar" }).click();
  await page.getByRole("button", { name: "Completar orden" }).click();
  await expect(seccion(page).getByRole("status")).toContainText(
    "Se descontó del stock 1 repuesto. 1 se usó sin stock disponible"
  );
  await expect(lineas(page).filter({ hasText: "FIL-1" })).toContainText("Descontado");
  await expect(lineas(page).filter({ hasText: "FIL-1" })).toContainText("S/ 85.50 c/u · S/ 171.00");
  await expect(lineas(page).filter({ hasText: "VAL-2" })).toContainText("Usado sin stock");
  await expect(lineas(page).filter({ hasText: "VAL-2" })).toContainText("sin precio");
  await expect(seccion(page)).toContainText("Costo parcial: S/ 171.00 (1 sin precio)");
  await expect(seccion(page)).toContainText("queda pendiente de conciliar");
  await expect(agregar(page)).toHaveCount(0);
  await expect(seccion(page).getByRole("button", { name: /^Quitar/ })).toHaveCount(0);
  expect(await stockDe(page, ids.filtro)).toBe(3);
  expect(await stockDe(page, ids.valvula)).toBe(0);
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("el buscador: respuesta tardía, error y sin resultados", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "rep-busca");
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    await repuesto(page, "AAA-1", "Rodamiento", 5, 10);
    await repuesto(page, "BBB-2", "Bujía", 5, 10);
    id = await orden(page);
  });
  await abrir(page, id);
  await agregar(page).click();
  await expect(resultado(page, /AAA-1/)).toBeVisible();

  // La respuesta de «rod» llega DESPUÉS de la de «buj»: no debe pisarla.
  let soltar = () => {};
  const retenida = new Promise<void>((r) => (soltar = r));
  await page.route(CATALOGO, async (r) => {
    if (r.request().url().includes("q=rod")) await retenida;
    await r.continue();
  });
  await buscador(page).fill("rod");
  await page.waitForTimeout(500);
  await buscador(page).fill("buj");
  await expect(resultado(page, /BBB-2/)).toBeVisible();
  await expect(resultado(page, /AAA-1/)).toHaveCount(0);
  soltar();
  await page.waitForTimeout(800);
  await expect(resultado(page, /BBB-2/)).toBeVisible();
  await expect(resultado(page, /AAA-1/)).toHaveCount(0);
  await page.unroute(CATALOGO);

  // Sin coincidencias ofrece escribirlo.
  await buscador(page).fill("zzzz");
  await expect(
    formulario(page).getByRole("list", { name: "Resultados del catálogo" })
  ).toContainText("Nada coincide");
  await formulario(page).getByRole("button", { name: "Escribirlo" }).first().click();
  await expect(formulario(page).getByLabel("Repuesto", { exact: true })).toBeVisible();
  await formulario(page).getByRole("button", { name: "Del catálogo" }).click();

  // Si la búsqueda falla, se dice y no se muestra una lista vieja como si fuera la nueva.
  await page.route(CATALOGO, (r) => r.abort("failed"));
  await buscador(page).fill("otra");
  await expect(formulario(page).getByRole("alert")).toContainText("No se pudo buscar");
  await expect(formulario(page).getByRole("list", { name: "Resultados del catálogo" })).toHaveCount(
    0
  );
  await page.unroute(CATALOGO);
});

test("doble clic, sin señal con el mismo código y una orden cerrada por otra persona", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, CON, "rep-red");
  let id = 0;
  let cerrada = 0;
  await alEcosistema(page, empresa, async () => {
    await repuesto(page, "AAA-1", "Rodamiento", 5, 10);
    id = await orden(page);
    cerrada = await orden(page);
  });
  await abrir(page, id);

  // Doble clic: una sola línea.
  await agregar(page).click();
  await formulario(page).getByRole("button", { name: "Escribirlo" }).click();
  await formulario(page).getByLabel("Repuesto", { exact: true }).fill("Correa");
  await anotar(page).dblclick();
  await expect(lineas(page)).toHaveCount(1);
  expect(await lineasApi(page, id)).toHaveLength(1);

  // Sin señal: avisa, no pierde lo escrito y el reintento manda el MISMO código.
  const codigos: string[] = [];
  await page.route(ANOTAR, async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    codigos.push(r.request().postDataJSON().cliente_uuid);
    if (codigos.length === 1) return r.abort("failed");
    await r.continue();
  });
  await agregar(page).click();
  await formulario(page).getByRole("button", { name: "Escribirlo" }).click();
  await formulario(page).getByLabel("Repuesto", { exact: true }).fill("Tuerca");
  await anotar(page).click();
  await expect(formulario(page).getByRole("alert")).toContainText("necesita señal");
  await expect(formulario(page).getByLabel("Repuesto", { exact: true })).toHaveValue("Tuerca");
  await anotar(page).click();
  await expect(lineas(page)).toHaveCount(2);
  expect(codigos).toHaveLength(2);
  expect(codigos[0]).toBe(codigos[1]);
  expect(await lineasApi(page, id)).toHaveLength(2);
  await page.unroute(ANOTAR);

  // Otra persona cierra la orden con el formulario abierto: al anotar se avisa y el panel se pone al día.
  await page.getByRole("button", { name: "Cerrar el panel" }).click();
  await page.getByRole("button", { name: `Ver la orden ${cerrada}`, exact: true }).click();
  await agregar(page).click();
  await formulario(page).getByRole("button", { name: "Escribirlo" }).click();
  await formulario(page).getByLabel("Repuesto", { exact: true }).fill("Tarde");
  const cierre = await page.request.patch(`${OT}/${cerrada}/estado`, {
    data: { estado: "completada" },
  });
  expect(cierre.status()).toBe(200);
  await anotar(page).click();
  // El motivo se dice aunque el formulario ya haya desaparecido (el panel releyó la orden y la vio cerrada).
  await expect(
    seccion(page).getByRole("alert").filter({ hasText: "ya está cerrada" }).first()
  ).toBeVisible();
  // El panel no debe seguir ofreciendo agregar repuestos a una orden que ya está cerrada.
  await expect
    .soft(
      panel(page).getByRole("button", { name: "Completar" }),
      "el panel sigue creyendo que la orden está abierta"
    )
    .toHaveCount(0, { timeout: 5_000 });
});

test("Lectura mira sin poder cambiar; sin Almacén se escribe", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const con = await crearEmpresaSola(request, CON, "rep-lectura");
  let id = 0;
  await alEcosistema(page, con, async () => {
    id = await orden(page);
    const a = await page.request.post(`${OT}/${id}/repuestos`, {
      data: { cliente_uuid: randomUUID(), descripcion: "Correa", cantidad: 1 },
    });
    expect(a.status()).toBe(201);
  });
  const documento = dni();
  const password = `Lectura-${m}-9x`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `Lectura ${m}`, dni: documento, password, rol: "lectura" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const hoja = await contexto.newPage();
  const login = await hoja.request.post("/api/auth/login", {
    data: { identificador: documento, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  await hoja.goto("/mantenimiento/preventivo");
  await hoja.getByLabel("Contraseña temporal").fill(password);
  await hoja.getByLabel("Nueva contraseña", { exact: true }).fill(`Nueva-${m}-7y`);
  await hoja.getByLabel("Confirmar nueva contraseña").fill(`Nueva-${m}-7y`);
  await hoja.getByRole("button", { name: "Guardar y continuar" }).click();
  await abrir(hoja, id);
  await expect(lineas(hoja)).toHaveCount(1);
  await expect(agregar(hoja)).toHaveCount(0);
  await expect(seccion(hoja).getByRole("button", { name: /^Quitar/ })).toHaveCount(0);
  await contexto.close();

  // Sin Almacén: no hay catálogo, se escribe y la orden cierra igual.
  const solo = await crearEmpresaSola(
    request,
    ["mantenimiento", "ordenes_trabajo"],
    "rep-sin-almacen"
  );
  const otra = await (
    await browser.newContext({ baseURL: test.info().project.use.baseURL })
  ).newPage();
  let id2 = 0;
  await alEcosistema(otra, solo, async () => {
    id2 = await orden(otra);
  });
  await abrir(otra, id2);
  await agregar(otra).click();
  await expect(formulario(otra)).toContainText("no tiene Almacén");
  await expect(formulario(otra).getByRole("button", { name: "Del catálogo" })).toHaveCount(0);
  await formulario(otra).getByLabel("Repuesto", { exact: true }).fill("Aceite");
  await formulario(otra)
    .getByLabel(/^Precio/)
    .fill("15");
  await anotar(otra).click();
  await expect(lineas(otra)).toHaveCount(1);
  await otra.getByRole("button", { name: "Completar" }).click();
  await otra.getByRole("button", { name: "Completar orden" }).click();
  await expect(panel(otra).getByText("Completada").first()).toBeVisible();
  await expect(lineas(otra).first()).toContainText("Texto libre");
  await expect(seccion(otra)).toContainText("Costo de repuestos: S/ 15.00");
  await otra.context().close();
});

test("cabe en celular, es táctil y el foco no se pierde", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "rep-celular");
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    await repuesto(
      page,
      "PLACA-LARGUISIMA-SIN-ESPACIOS-0123456789",
      "Rodamiento de un nombre larguísimo sin cortes",
      5,
      10
    );
    id = await orden(page);
  });
  await abrir(page, id);
  await page.setViewportSize({ width: 393, height: 851 });
  await page.waitForTimeout(300);
  const sinDesborde = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  await agregar(page).click();
  await expect(formulario(page)).toBeVisible();
  await expect(buscador(page)).toBeFocused();
  await resultado(page, /PLACA-LARGUISIMA/).click();
  await anotar(page).click();
  await expect(lineas(page)).toHaveCount(1);
  // El formulario se cerró: el foco vuelve al botón y no cae a la página de atrás.
  await expect
    .soft(agregar(page), "tras anotar el foco no vuelve al botón «Agregar repuesto»")
    .toBeFocused();
  expect(await sinDesborde()).toBe(true);
  for (const b of await seccion(page).getByRole("button").all()) {
    const caja = await b.boundingBox();
    expect(caja!.height, "un botón de repuestos se ve chico en el celular").toBeGreaterThanOrEqual(
      35
    );
  }
  // Cancelar también devuelve el foco.
  await agregar(page).click();
  await formulario(page).getByRole("button", { name: "Cancelar" }).click();
  await expect
    .soft(agregar(page), "tras cancelar el foco no vuelve al botón «Agregar repuesto»")
    .toBeFocused();
  // Quitar la única línea no deja el foco en el aire.
  await seccion(page)
    .getByRole("button", { name: /^Quitar/ })
    .click();
  await expect(lineas(page)).toHaveCount(0);
  await expect
    .soft(page.locator("body"), "el foco cayó al cuerpo de la página al quitar")
    .not.toBeFocused();
});
