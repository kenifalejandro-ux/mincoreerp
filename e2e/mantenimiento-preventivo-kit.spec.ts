/** e2e/mantenimiento-preventivo-kit.spec.ts
 *
 * QA del PR2 del cierre de M10: el kit de repuestos del plan en pantalla (formulario, panel del nivel y panel del
 * equipo), con una empresa que tiene Mantenimiento y Almacén.
 *
 * 1. Se arma el kit desde el catálogo, sin repetir, con teclado, y se ve con su stock en los dos paneles.
 * 2. La respuesta tardía del buscador no pisa a la última.
 * 3. Una cantidad mala no se envía; un rechazo del servidor se dice sin cerrar el formulario.
 * 4. Almacén apagado a mitad: el kit se conserva y el formulario no lo manda.
 * 5. Un repuesto que salió del catálogo se ve como tal y no impide guardar el plan.
 * 6. Lectura ve el kit y no ve ningún botón de escribir.
 * 7. En celular nada se sale ni se corta.
 *
 * Cada test crea su propia empresa (la base de los e2e es efímera en CI).
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { leerEnv } from "./fixtures/entorno";
import {
  alEcosistema,
  API,
  crear,
  dni,
  entradaDelMenu,
  equipo,
  marca,
  menu,
  panel,
  parte,
  pestana,
  servicio,
  verEquipo,
  vigilar,
} from "./fixtures/preventivo";

const CON = ["mantenimiento", "repuestos"];
const formulario = (page: Page) => page.getByRole("dialog", { name: /^(Nuevo|Editar) plan$/ });
const guardar = (page: Page) => formulario(page).getByRole("button", { name: "Guardar plan" });
const editar = (page: Page) => page.getByRole("button", { name: "Editar", exact: true });
const kitDe = (page: Page, n: number) =>
  formulario(page).getByRole("group", { name: `Kit del catálogo del MP${n}` });
const agregar = (page: Page, n: number) =>
  kitDe(page, n).getByRole("button", { name: "Agregar del catálogo" });
const buscador = (page: Page, n: number) => kitDe(page, n).getByLabel("Buscar en el catálogo");
const resultados = (page: Page, n: number) =>
  page.getByRole("list", { name: `Resultados del catálogo para el MP${n}` });
const verNivel = (page: Page, n: number) =>
  page.getByRole("button", { name: `Ver el MP${n}` }).filter({ visible: true });
const panelDeNivel = (page: Page) => page.getByRole("dialog", { name: "Detalle del nivel" });
const PUT_PLAN = /\/api\/erp\/mantenimiento\/planes\/\d+$/;
const BUSQUEDA = /\/api\/erp\/mantenimiento\/planes\/catalogo/;

async function repuesto(page: Page, codigo: string, nombre: string, stock: number) {
  const r = await page.request.post("/api/erp/repuestos", {
    data: { codigo, nombre, stock, precio: 12 },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()).id as number;
}

const leerPlan = async (page: Page) =>
  (await (await page.request.get(`${API}/planes`)).json()) as {
    con_almacen: boolean;
    planes: {
      id: number;
      version: number;
      niveles: Record<string, { kit?: { codigo: string; cantidad: number; repuesto: unknown }[] }>;
    }[];
  };

/** Catálogo, un volquete que ya toca el MP2 y su plan. El MP2 lleva FIL-AIR (sin stock). Devuelve los ids. */
async function sembrarKit(page: Page, largo = false) {
  const aceite = await repuesto(page, "FIL-ACE", "Filtro de aceite", 5);
  const aire = await repuesto(
    page,
    largo ? "A".repeat(50) : "FIL-AIR",
    largo ? "Filtro con un nombre larguísimo ".repeat(4).slice(0, 120) : "Filtro de aire",
    0
  );
  const id = await equipo(page, { placa_codigo: "KIT-1", tipo: "Volquete", lectura: 1230 });
  await crear(page, "/planes", {
    tipo_equipo: "Volquete",
    medida: "horometro",
    intervalo: 250,
    ciclo: [1, 2, 1, 3],
    niveles: {
      "1": { tareas: ["Cambio de aceite"] },
      "2": {
        tareas: ["Filtro de aire"],
        kit: [{ codigo: largo ? "A".repeat(50) : "FIL-AIR", cantidad: 1 }],
      },
      "3": { tareas: ["Aceite de corona"] },
    },
  });
  await servicio(page, id, 1000);
  return { aceite, aire };
}

async function aPlanes(page: Page) {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Planes").click();
  await expect(page.getByRole("heading", { name: /^Planes MP1/, level: 1 })).toBeVisible();
}
async function aResumen(page: Page) {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Resumen").click();
}

test("arma el kit con teclado y buscador, sin repetir, y lo ve con su stock en los dos paneles", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-armar");
  await alEcosistema(page, empresa, () => sembrarKit(page).then(() => undefined));
  const fallos = vigilar(page);
  await aPlanes(page);
  await editar(page).click();

  // Sin kit en el MP1: lo dice y ofrece agregar. El MP2 ya trae el suyo.
  await expect(kitDe(page, 1)).toContainText("todavía no tiene repuestos del catálogo");
  await expect(kitDe(page, 2)).toContainText("FIL-AIR");
  await expect(kitDe(page, 2)).toContainText("(stock 0)");

  await agregar(page, 1).click();
  await expect(buscador(page, 1)).toBeFocused();
  await buscador(page, 1).fill("filtro aceite");
  const aceite = resultados(page, 1).getByRole("button", { name: /FIL-ACE/ });
  await expect(aceite).toContainText("stock 5");
  await aceite.click();
  // Agregado con cantidad 1 y el foco en esa cantidad (no se pierde en el cuerpo de la página).
  const cantidad = kitDe(page, 1).getByLabel("Cantidad de FIL-ACE en el MP1");
  await expect(cantidad).toHaveValue("1");
  await expect(cantidad).toBeFocused();
  await cantidad.fill("2");

  // Un repuesto que ya está no se agrega dos veces.
  await agregar(page, 1).click();
  await buscador(page, 1).fill("aceite");
  await expect(resultados(page, 1).getByRole("button", { name: /FIL-ACE/ })).toBeDisabled();
  await expect(resultados(page, 1)).toContainText("ya está en el kit");
  // Escape cierra el buscador, no el formulario, y el foco vuelve a «Agregar del catálogo».
  await page.keyboard.press("Escape");
  await expect(formulario(page)).toBeVisible();
  await expect(buscador(page, 1)).toHaveCount(0);
  await expect(agregar(page, 1)).toBeFocused();

  // Quitar y volver a agregar deja el foco en un lugar que existe.
  await kitDe(page, 1).getByRole("button", { name: "Quitar FIL-ACE del kit del MP1" }).click();
  await expect(agregar(page, 1)).toBeFocused();
  await agregar(page, 1).click();
  await buscador(page, 1).fill("filtro de aceite");
  await resultados(page, 1)
    .getByRole("button", { name: /FIL-ACE/ })
    .click();
  await cantidad.fill("2");

  // Doble clic en guardar: una sola petición.
  const envios: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && PUT_PLAN.test(r.url())) envios.push(r.postData() ?? "");
  });
  await guardar(page).dblclick();
  await expect(formulario(page)).toHaveCount(0);
  expect(envios).toHaveLength(1);
  // Solo código y cantidad: nunca el eco de lo que devuelve la lectura.
  const kitEnviado = JSON.parse(envios[0]).niveles["1"].kit;
  expect(kitEnviado).toEqual([{ codigo: "FIL-ACE", cantidad: 2 }]);

  const { planes } = await leerPlan(page);
  expect(planes[0].niveles["1"].kit).toMatchObject([{ codigo: "FIL-ACE", cantidad: 2 }]);
  expect(planes[0].niveles["2"].kit).toMatchObject([{ codigo: "FIL-AIR", cantidad: 1 }]);

  // La tabla de niveles y el panel del nivel.
  await expect(page.getByRole("region", { name: "Niveles del plan" })).toContainText(
    /MP1.*1 del catálogo/
  );
  await verNivel(page, 1).click();
  await expect(panelDeNivel(page)).toContainText("FIL-ACE");
  await expect(panelDeNivel(page)).toContainText("Hay 5");
  await page.keyboard.press("Escape");
  await verNivel(page, 2).click();
  await expect(panelDeNivel(page)).toContainText("Hay 0, se necesitan 1");
  await page.keyboard.press("Escape");

  // El panel del equipo: el servicio MP2 lleva el kit del MP1 y el del MP2.
  await aResumen(page);
  await verEquipo(page, "KIT-1").click();
  const kit = parte(page, "Kit del servicio");
  await expect(kit).toContainText("Suma lo del MP1");
  await expect(kit).toContainText(/FIL-ACE.*× 2.*Hay 5/s);
  await expect(kit).toContainText(/FIL-AIR.*× 1.*Hay 0, se necesitan 1/s);
  await expect(kit).not.toContainText("Sin kit definido");
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("la respuesta tardía del buscador no pisa a la última búsqueda", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-tarde");
  await alEcosistema(page, empresa, () => sembrarKit(page).then(() => undefined));
  await aPlanes(page);
  await editar(page).click();
  // La búsqueda de «fil» tarda; la de «aire» llega primero.
  await page.route(BUSQUEDA, async (ruta) => {
    if (new URL(ruta.request().url()).searchParams.get("q") === "fil") {
      await new Promise((r) => setTimeout(r, 2_000));
    }
    await ruta.continue();
  });
  await agregar(page, 1).click();
  await buscador(page, 1).fill("fil");
  await page.waitForTimeout(500); // la de «fil» ya salió y está retenida
  await buscador(page, 1).fill("aire");
  await expect(resultados(page, 1)).toContainText("FIL-AIR");
  await page.waitForTimeout(2_500); // llegó la tardía
  await expect(resultados(page, 1)).toContainText("FIL-AIR");
  await expect(resultados(page, 1)).not.toContainText("FIL-ACE");
});

test("una búsqueda que llega después de cerrar el buscador no deja resultados viejos al reabrirlo", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-viejo");
  await alEcosistema(page, empresa, () => sembrarKit(page).then(() => undefined));
  await aPlanes(page);
  await editar(page).click();
  // La primera búsqueda se retiene hasta soltarla; las demás tardan un rato, para mirar qué se ve mientras tanto.
  let soltar = () => {};
  const retenida = new Promise<void>((r) => (soltar = r));
  let vistas = 0;
  await page.route(BUSQUEDA, async (ruta) => {
    if (vistas++ === 0) await retenida;
    else await new Promise((r) => setTimeout(r, 1_500));
    await ruta.continue();
  });
  await agregar(page, 1).click();
  await buscador(page, 1).fill("aire");
  await page.waitForTimeout(500); // la búsqueda de «aire» ya salió y está retenida
  await page.keyboard.press("Escape");
  await expect(buscador(page, 1)).toHaveCount(0);
  soltar();
  await page.waitForTimeout(500); // llegó la respuesta de «aire» con el buscador cerrado
  await agregar(page, 1).click();
  await expect(buscador(page, 1)).toHaveValue("");
  // Reabierto y vacío, mientras la búsqueda nueva tarda: no puede mostrar los resultados de «aire».
  expect(await resultados(page, 1).count(), "resultados de una búsqueda anterior").toBe(0);
});

test("cerrar con cambios en el kit pregunta antes de perderlos", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-cerrar");
  await alEcosistema(page, empresa, () => sembrarKit(page).then(() => undefined));
  await aPlanes(page);
  await editar(page).click();
  await agregar(page, 1).click();
  await buscador(page, 1).fill("aceite");
  await resultados(page, 1)
    .getByRole("button", { name: /FIL-ACE/ })
    .click();
  const preguntas: string[] = [];
  page.once("dialog", (d) => {
    preguntas.push(d.message());
    void d.dismiss();
  });
  await page.keyboard.press("Escape");
  await expect.poll(() => preguntas.length).toBe(1);
  expect(preguntas[0]).toContain("sin guardar");
  await expect(formulario(page)).toBeVisible();
  await expect(kitDe(page, 1)).toContainText("FIL-ACE");
  // Al aceptar, se cierra y el plan no cambió.
  page.once("dialog", (d) => void d.accept());
  await page.keyboard.press("Escape");
  await expect(formulario(page)).toHaveCount(0);
  const { planes } = await leerPlan(page);
  expect(planes[0].niveles["1"].kit).toBeUndefined();
});

test("una cantidad mala no se envía y un rechazo del servidor se dice sin cerrar el formulario", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-rechazo");
  let aceiteId = 0;
  await alEcosistema(page, empresa, async () => {
    aceiteId = (await sembrarKit(page)).aceite;
  });
  await aPlanes(page);
  await editar(page).click();
  const cantidad = kitDe(page, 2).getByLabel("Cantidad de FIL-AIR en el MP2");
  const envios: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && PUT_PLAN.test(r.url())) envios.push(r.url());
  });

  for (const mala of ["0", "", "1.5", "dos", "100001"]) {
    await cantidad.fill(mala);
    await guardar(page).click();
    await expect(formulario(page).getByRole("alert"), `«${mala}»`).toContainText("MP2");
  }
  expect(envios, "no se envió nada con cantidad mala").toHaveLength(0);

  // Con la cantidad bien, pero el repuesto ya no está en el catálogo: 409 y el formulario sigue abierto.
  await cantidad.fill("3");
  await agregar(page, 1).click();
  await buscador(page, 1).fill("aceite");
  await resultados(page, 1)
    .getByRole("button", { name: /FIL-ACE/ })
    .click();
  expect((await page.request.delete(`/api/erp/repuestos/${aceiteId}`)).status()).toBeLessThan(300);
  await guardar(page).click();
  await expect(formulario(page).getByRole("alert")).toContainText("no está en el catálogo");
  await expect(formulario(page)).toBeVisible();
  expect(envios).toHaveLength(1);
  // Quitando la línea que ya no existe, se guarda.
  await kitDe(page, 1).getByRole("button", { name: "Quitar FIL-ACE del kit del MP1" }).click();
  await guardar(page).click();
  await expect(formulario(page)).toHaveCount(0);
});

test("con Almacén apagado a mitad el kit se conserva y el formulario no lo manda", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-sin-almacen");
  await alEcosistema(page, empresa, () => sembrarKit(page).then(() => undefined));
  // Se apaga Almacén por la plataforma, dejando solo Mantenimiento.
  const BEARER = { Authorization: `Bearer ${leerEnv("PLATFORM_ADMIN_TOKEN")}` };
  const actuales = await request.get(`/api/platform/tenants/${empresa.tenantId}/modulos`, {
    headers: BEARER,
  });
  const todos = (await actuales.json()).modulos as { modulo: string }[];
  const apagar = await request.put(`/api/platform/tenants/${empresa.tenantId}/modulos`, {
    headers: BEARER,
    data: {
      configuraciones: todos.map((m) => ({
        modulo: m.modulo,
        estado: m.modulo === "mantenimiento" ? "habilitado" : "deshabilitado",
      })),
    },
  });
  expect(apagar.ok(), await apagar.text()).toBeTruthy();
  // Sin recargar la página: Preventivo vuelve a leer los planes al entrar y ya sin Almacén.
  const fallos = vigilar(page);
  await aPlanes(page);

  await verNivel(page, 2).click();
  await expect(panelDeNivel(page)).toContainText("FIL-AIR");
  await expect(panelDeNivel(page)).toContainText("Sin Almacén: no se revisa el stock");
  await page.keyboard.press("Escape");

  const envios: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && PUT_PLAN.test(r.url())) envios.push(r.postData() ?? "");
  });
  await editar(page).click();
  await expect(page.getByRole("button", { name: "Agregar del catálogo" })).toHaveCount(0);
  await expect(formulario(page)).toContainText(
    "Sin Almacén no se pueden editar, pero se conservan"
  );
  await formulario(page)
    .getByLabel("Tareas del MP1 (una por renglón)")
    .fill("Cambio de aceite\nEngrase");
  await guardar(page).click();
  await expect(formulario(page)).toHaveCount(0);

  expect(envios).toHaveLength(1);
  for (const n of Object.values(JSON.parse(envios[0]).niveles as Record<string, object>)) {
    expect("kit" in n, "sin Almacén no se manda el kit").toBe(false);
  }
  const { planes, con_almacen } = await leerPlan(page);
  expect(con_almacen).toBe(false);
  expect(planes[0].niveles["2"].kit).toMatchObject([{ codigo: "FIL-AIR", cantidad: 1 }]);
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("un repuesto que ya no está en el catálogo se ve así y no impide guardar el plan", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-borrado");
  let aire = 0;
  await alEcosistema(page, empresa, async () => {
    aire = (await sembrarKit(page)).aire;
  });
  expect((await page.request.delete(`/api/erp/repuestos/${aire}`)).status()).toBeLessThan(300);
  await aPlanes(page);

  await verNivel(page, 2).click();
  await expect(panelDeNivel(page)).toContainText("Ya no está en el catálogo");
  await page.keyboard.press("Escape");
  await editar(page).click();
  await expect(kitDe(page, 2)).toContainText("ya no está en el catálogo");
  await formulario(page)
    .getByLabel("Tareas del MP1 (una por renglón)")
    .fill("Cambio de aceite\nEngrase");
  await guardar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  const { planes } = await leerPlan(page);
  expect(planes[0].niveles["2"].kit).toMatchObject([{ codigo: "FIL-AIR", cantidad: 1 }]);

  await aResumen(page);
  await verEquipo(page, "KIT-1").click();
  await expect(parte(page, "Kit del servicio")).toContainText("Ya no está en el catálogo");
});

test("Lectura ve el kit con su stock y ningún botón para escribir", async ({ page, request }) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "kit-lectura");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page
      .getByRole("button", { name: /^Gestión de mantenimiento/ })
      .or(menu(page))
      .first()
  );
  await sembrarKit(page);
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
  const fallos = vigilar(page);
  await page.goto("/mantenimiento/preventivo");
  await page.getByLabel("Contraseña temporal").fill(password);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(`Nueva-${m}-7y`);
  await page.getByLabel("Confirmar nueva contraseña").fill(`Nueva-${m}-7y`);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await page.getByRole("tab", { name: /^Planes/ }).click({ timeout: 20_000 });
  await verNivel(page, 2).click();
  await expect(panelDeNivel(page)).toContainText("Hay 0, se necesitan 1");
  await expect(
    page.getByRole("button", { name: /Nuevo plan|Editar|Registrar|Quitar|Agregar del catálogo/ })
  ).toHaveCount(0);
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("en celular el formulario, el kit y los paneles no se salen ni se cortan", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, CON, "kit-celular");
  await alEcosistema(page, empresa, () => sembrarKit(page, true).then(() => undefined));
  // Se llega a Planes con pantalla de escritorio (el menú lateral) y luego se achica a celular.
  await aPlanes(page);
  await page.setViewportSize({ width: 393, height: 851 });
  await editar(page).click();

  const sobra = (el: Element) => el.scrollWidth - el.clientWidth;
  expect(
    await formulario(page).evaluate(sobra),
    "el formulario se corta de lado"
  ).toBeLessThanOrEqual(0);
  expect(await kitDe(page, 2).evaluate(sobra), "el kit se corta de lado").toBeLessThanOrEqual(0);
  // Cada botón del kit se puede tocar con el dedo.
  const botones = kitDe(page, 2).getByRole("button");
  for (const b of await botones.all()) {
    expect((await b.boundingBox())!.height, "botón del kit muy bajo").toBeGreaterThanOrEqual(43);
  }
  await agregar(page, 2).click();
  await buscador(page, 2).fill("filtro");
  expect(await kitDe(page, 2).evaluate(sobra), "el buscador se corta de lado").toBeLessThanOrEqual(
    0
  );
  await page.keyboard.press("Escape"); // cierra el buscador
  await page.keyboard.press("Escape"); // sin cambios, cierra el formulario
  await expect(formulario(page)).toHaveCount(0);

  await verNivel(page, 2).click();
  await expect(panelDeNivel(page)).toContainText("Hay 0, se necesitan 1");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    "la página se desborda de lado"
  ).toBeLessThanOrEqual(0);
  expect(await panelDeNivel(page).evaluate(sobra), "el panel se corta de lado").toBeLessThanOrEqual(
    0
  );
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
});
