/** e2e/mantenimiento-preventivo-resumen.spec.ts
 *
 * Mantenimiento preventivo → Resumen y «Registrar servicio» (M9), con empresas que tienen SOLO Mantenimiento:
 *
 * 1. Las cifras coinciden con las del servidor; vacío no parece un 0 %.
 * 2. Registrar un servicio valida, no se duplica, actualiza la pantalla y no pierde lo escrito ante un fallo.
 * 3. Lo que se escribe es lo que se guarda: la hora de «ahora» y los miles con coma.
 * 4. No se ofrece lo que siempre va a fallar.
 * 5. Lectura mira; en celular y laptop chica todo cabe.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { randomBytes, randomUUID } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

const API = "/api/erp/mantenimiento";
const SERVICIOS = /\/api\/erp\/mantenimiento\/preventivo\/servicios$/;

const menu = (page: Page) =>
  page.getByRole("complementary", { name: "Menú de Gestión de mantenimiento" });
const entradaDelMenu = (page: Page, nombre: string) =>
  menu(page).getByRole("button", { name: new RegExp(`^${nombre}`) });
const pestana = (page: Page, nombre: string) =>
  page.getByRole("tab", { name: new RegExp(`^${nombre}`) });
const cumplimiento = (page: Page) => page.getByRole("region", { name: "Cumplimiento" });
const porNivel = (page: Page) => page.getByRole("region", { name: "Por nivel" });
const lista = (page: Page) => page.getByRole("region", { name: "Equipos con plan" });
/** La fila (pantalla ancha) o la tarjeta (las demás) de un equipo. */
const fila = (page: Page, placa: string) =>
  lista(page)
    .locator("tbody tr, li")
    .filter({ hasText: new RegExp(placa) })
    .filter({ visible: true });
const boton = (page: Page, placa: string) =>
  page.getByRole("button", { name: `Registrar servicio de ${placa}`, exact: true });
const formulario = (page: Page) => page.getByRole("dialog", { name: "Registrar servicio" });
const enviar = (page: Page) =>
  formulario(page).getByRole("button", { name: /^Registrar servicio|^Registrando/ });
const lecturaEscrita = (page: Page) => formulario(page).getByLabel(/^Lectura del medidor/);
const cuando = (page: Page) => formulario(page).getByLabel("Cuándo se hizo");
const marca = () => randomBytes(2).toString("hex").toUpperCase();
const dni = () => `93${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;

async function crear(page: Page, url: string, data: unknown) {
  const r = await page.request.post(`${API}${url}`, { data });
  expect(r.status(), `${url}: ${await r.text()}`).toBeLessThan(300);
  return r.json();
}
const equipo = async (page: Page, data: Record<string, unknown>) =>
  Number((await crear(page, "/equipos", data)).id);
const plan = (page: Page, tipo_equipo: string, extra: Record<string, unknown> = {}) =>
  crear(page, "/planes", {
    tipo_equipo,
    medida: "horometro",
    intervalo: 250,
    ciclo: [1, 2, 1, 3],
    niveles: { "1": { tareas: ["a"] }, "2": { tareas: ["b"] }, "3": { tareas: ["c"] } },
    ...extra,
  });
const servicio = (page: Page, equipo_id: number, lectura: number) =>
  crear(page, "/preventivo/servicios", {
    cliente_uuid: randomUUID(),
    equipo_id,
    nivel: 1,
    paso: 0,
    lectura,
    hecho_en: "2026-01-10T12:00:00Z",
  });
const serviciosDe = async (page: Page, id: number) =>
  (await (await page.request.get(`${API}/preventivo/equipos/${id}/servicios`)).json())
    .servicios as { nivel: number; lectura: number; observacion: string | null }[];

/** Cuatro volquetes: al día, próximo (alquilado), vencido y sin servicio; y un horno sin plan. */
async function sembrar(page: Page) {
  const volquete = (placa_codigo: string, lectura: number, extra = {}) =>
    equipo(page, { placa_codigo, tipo: "Volquete", lectura, ...extra });
  const alDia = await volquete("AL-DIA", 1100);
  const proximo = await volquete("PROXIMO", 1230, { propiedad: "alquilada" });
  const vencido = await volquete("VENCIDO", 1400);
  const nuevo = await volquete("NUEVO", 50);
  await equipo(page, { placa_codigo: "H-4", tipo: "Horno" });
  await plan(page, "Volquete");
  for (const id of [alDia, proximo, vencido]) await servicio(page, id, 1000);
  return { alDia, proximo, vencido, nuevo };
}

async function alEcosistema(
  page: Page,
  empresa: Awaited<ReturnType<typeof crearEmpresaSola>>,
  sembrado: () => Promise<void> = async () => {}
) {
  const entrada = page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first();
  await entrarPorPrimeraVez(page, empresa, entrada.or(menu(page)).first());
  await sembrado();
  if (!(await menu(page).isVisible())) {
    await entrada.click();
    if (!(await menu(page).isVisible())) {
      await page
        .getByRole("button", { name: /Centro de mantenimiento/ })
        .first()
        .click();
    }
  }
  await expect(menu(page)).toBeVisible();
}

/** Entra a Preventivo por el menú (la pantalla se lee de nuevo) y abre la pestaña Resumen. */
async function aResumen(page: Page) {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Resumen").click();
  await expect(cumplimiento(page)).toBeVisible();
}

function vigilar(page: Page) {
  const fallos: string[] = [];
  page.on("pageerror", (e) => fallos.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/erp/") && r.status() >= 400) fallos.push(`${r.status()} ${r.url()}`);
  });
  return fallos;
}

test("vacío no parece un 0 % y las cifras coinciden con las del servidor", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-resumen");
  await alEcosistema(page, empresa);
  const fallos = vigilar(page);
  await aResumen(page);
  await expect(cumplimiento(page)).toContainText("—");
  await expect(porNivel(page)).toHaveCount(0);
  await expect(cumplimiento(page)).toContainText("Todavía no hay equipos con plan y servicio");
  await expect(lista(page)).toContainText("Todavía no hay equipos con plan");
  // Vacío no deja sin salida: lleva a Planes y se puede volver.
  await lista(page).getByRole("button", { name: "Ver planes" }).click();
  await expect(page.getByRole("heading", { name: /^Planes MP1/, level: 1 })).toBeVisible();
  await pestana(page, "Resumen").click();

  await sembrar(page);
  await aResumen(page);
  const api = await (await page.request.get(`${API}/preventivo`)).json();
  expect(api.cumplimiento).toBe(66);
  await expect(cumplimiento(page)).toContainText("66 %");
  await expect(cumplimiento(page)).toContainText("Meta: 90 %");
  await expect(cumplimiento(page)).toContainText("Faltan 24 pts");
  await expect(cumplimiento(page)).toContainText("2 de 3 equipos al día · incluye alquilados");
  await expect(cumplimiento(page)).toContainText("1 sin datos");
  await expect(cumplimiento(page)).toContainText("1 servicio próximo");
  // Solo el nivel que le toca a alguien: aquí, MP2.
  await expect(porNivel(page).getByRole("article")).toHaveCount(1);
  await expect(porNivel(page)).toContainText(
    /MP2.*Servicio intermedio.*3 equipos les tocan.*1\/3.*al día.*1 vencido · 1 próximo/
  );
  // En pantalla ancha es una tabla, con lo urgente primero.
  await expect(lista(page).locator("tbody tr")).toContainText([
    /VENCIDO/,
    /PROXIMO/,
    /AL-DIA/,
    /NUEVO/,
  ]);
  await expect(lista(page)).toContainText("1 equipo sin plan no aparece aquí");
  await expect(fila(page, "AL-DIA")).toContainText(/1,100 h.*MP2.*a 1,250 h.*en 150 h.*Al día/);
  await expect(fila(page, "PROXIMO")).toContainText(/alquilada.*en 20 h.*Próximo/);
  await expect(fila(page, "VENCIDO")).toContainText(/MP2.*a 1,250 h.*pasó 150 h.*Vencido/);
  await expect(fila(page, "NUEVO")).toContainText(/Sin un servicio registrado.*Sin datos/);
  await expect(lista(page)).not.toContainText("H-4");
  expect(fallos).toEqual([]);
});

test("registrar valida, no se duplica, actualiza la pantalla y no pierde lo escrito", async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-registrar");
  let ids = { alDia: 0, proximo: 0, vencido: 0, nuevo: 0 };
  await alEcosistema(page, empresa, async () => {
    ids = await sembrar(page);
  });
  await aResumen(page);
  const envios: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && SERVICIOS.test(r.url())) envios.push(r.postData() ?? "");
  });

  await boton(page, "VENCIDO").click();
  await expect(formulario(page)).toContainText("VENCIDO");
  await expect(formulario(page).getByLabel("Nivel que se hizo")).toHaveValue("2");
  await expect(lecturaEscrita(page)).toHaveValue("1400");
  await expect(formulario(page).getByLabel("Nivel que se hizo").locator("option")).toHaveText([
    "MP1",
    "MP2",
    "MP3",
  ]);
  const error = formulario(page).getByRole("alert");
  for (const [valor, texto] of [
    ["", "Escribe la lectura"],
    ["abc", "Escribe la lectura"],
    ["-1", "negativa"],
    ["99999999", "demasiado grande"],
  ]) {
    await lecturaEscrita(page).fill(valor);
    await enviar(page).click();
    await expect(error).toContainText(texto);
  }
  await lecturaEscrita(page).fill("1400");
  await cuando(page).fill("");
  await enviar(page).click();
  await expect(error).toContainText("Indica cuándo");
  await cuando(page).fill("2099-01-01T10:00");
  await enviar(page).click();
  await expect(error).toContainText("futura");
  expect(envios).toEqual([]);

  // El servidor rechaza una lectura menor: se explica y lo escrito se conserva.
  await cuando(page).fill("2026-02-01T10:00");
  await lecturaEscrita(page).fill("900");
  await enviar(page).click();
  await expect(error).toContainText("menor");
  await expect(lecturaEscrita(page)).toHaveValue("900");

  await context.setOffline(true);
  await enviar(page).click();
  await expect(error).toContainText("Sin conexión: registrar el servicio necesita señal.");
  await context.setOffline(false);

  await lecturaEscrita(page).fill("1300");
  await formulario(page).getByLabel("Observación (opcional)").fill("Cambio completo");
  const antes = envios.length;
  await enviar(page).dblclick();
  await expect(formulario(page)).toHaveCount(0);
  expect(envios.length - antes).toBe(1);
  const guardados = await serviciosDe(page, ids.vencido);
  expect(guardados).toHaveLength(2);
  expect(guardados.map((s) => [s.nivel, s.lectura, s.observacion])).toContainEqual([
    2,
    1300,
    "Cambio completo",
  ]);
  // La pantalla se actualiza: deja de estar vencido.
  await expect(fila(page, "VENCIDO")).toContainText("Al día");
  await expect(cumplimiento(page)).toContainText("100 %");

  // Cancelar, Escape y ✕ cierran sin guardar; el foco vuelve a quien abrió.
  for (const cerrar of [
    () => formulario(page).getByRole("button", { name: "Cancelar" }).click(),
    () => page.keyboard.press("Escape"),
    () => formulario(page).getByRole("button", { name: "Cerrar", exact: true }).click(),
  ]) {
    await boton(page, "NUEVO").click();
    await cerrar();
    await expect(formulario(page)).toHaveCount(0);
    await expect.soft(boton(page, "NUEVO"), "el foco vuelve al botón").toBeFocused();
  }
  expect(await serviciosDe(page, ids.nuevo)).toEqual([]);
});

test("la hora de «ahora» que se envía no es anterior a cuando se abrió", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-hora");
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    id = await equipo(page, { placa_codigo: "V-1", tipo: "Volquete" });
    await plan(page, "Volquete");
  });
  await aResumen(page);
  // Alguien acaba de anotar el medidor (por ejemplo, en un checklist).
  await crear(page, `/preventivo/equipos/${id}/lecturas`, { valor: 100 });
  await aResumen(page);
  // Y ahora se hizo el servicio, unas horas de motor después, sin tocar la fecha.
  const abierto = Date.now();
  await boton(page, "V-1").click();
  await lecturaEscrita(page).fill("101");
  const pedido = page.waitForRequest((r) => r.method() === "POST" && SERVICIOS.test(r.url()));
  await enviar(page).click();
  const enviado = Date.parse((await pedido).postDataJSON().hecho_en);
  expect.soft(enviado, "la hora enviada no es anterior a abrir").toBeGreaterThanOrEqual(abierto);
  await expect.soft(formulario(page), "el servicio de ahora se acepta").toHaveCount(0);
});

test("los miles escritos con coma, como se muestran, no se guardan como decimales", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-miles");
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    id = await equipo(page, { placa_codigo: "V-1", tipo: "Volquete" });
    await plan(page, "Volquete");
  });
  await aResumen(page);
  await boton(page, "V-1").click();
  await cuando(page).fill("2026-02-01T10:00");
  await lecturaEscrita(page).fill("1,200");
  await enviar(page).click();
  // Vale guardar 1200 o rechazarlo con un mensaje; no vale guardar 1.2 sin avisar.
  await expect(
    formulario(page)
      .getByRole("alert")
      .or(fila(page, "V-1").filter({ hasText: "1,200 h" }))
      .first()
  ).toBeVisible();
  await expect
    .poll(async () => (await serviciosDe(page, id)).map((s) => s.lectura))
    .toEqual([1200]);
  // Una coma que no separa miles no se adivina.
  await boton(page, "V-1").click();
  for (const malo of ["1,2", "1200,5", "1.200,5", "12,00"]) {
    await lecturaEscrita(page).fill(malo);
    await enviar(page).click();
    await expect(formulario(page).getByRole("alert"), malo).toContainText("5,150.5");
  }
  expect(await serviciosDe(page, id)).toHaveLength(1);
});

test("la cabecera, las etiquetas y los botones dicen lo que corresponde", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-cabecera");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    await equipo(page, {
      placa_codigo: "EN-KM",
      tipo: "Volquete",
      medidor: "odometro",
      lectura: 10,
    });
  });
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  // Se abre en Resumen, como la maqueta.
  await expect(pestana(page, "Resumen")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: /^Nuevo plan/ })).toHaveCount(0);
  await expect(pestana(page, "Calendario")).toBeDisabled();
  await expect
    .soft(page.getByRole("heading", { level: 1 }), "título en Resumen")
    .not.toContainText("Planes");
  await expect.soft(page.getByText("Preventivo / Resumen"), "ruta en Resumen").toBeVisible();
  await expect.soft(boton(page, "AL-DIA"), "lo nuevo lleva «Nuevo»").toContainText("Nuevo");
  // Un equipo que mide distinto que el plan no puede registrar: no se le ofrece.
  await expect(fila(page, "EN-KM")).toContainText("El equipo mide en km");
  await expect(fila(page, "AL-DIA").getByRole("button")).toBeVisible();
  await expect
    .soft(fila(page, "EN-KM"), "el motivo nombra la medida del plan")
    .toContainText("y el plan en h");
  await expect.soft(boton(page, "EN-KM"), "botón que siempre falla").toHaveCount(0);

  // Pasar de una pestaña a otra conserva cada pantalla.
  await pestana(page, "Planes").click();
  await expect(page.getByRole("region", { name: "Cómo funciona" })).toBeVisible();
  await expect(lista(page)).toHaveCount(0);
  await pestana(page, "Resumen").click();
  await expect(lista(page)).toBeVisible();
});

test("Lectura ve el resumen sin poder registrar ni pedir nada que se le niegue", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-res-lectura");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page
      .getByRole("button", { name: /^Gestión de mantenimiento/ })
      .or(menu(page))
      .first()
  );
  await sembrar(page);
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
  await pestana(page, "Resumen").click({ timeout: 20_000 });
  await expect(lista(page).locator("tbody tr")).toHaveCount(4);
  await expect(lista(page).getByRole("columnheader", { name: "Acción" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Registrar servicio/ })).toHaveCount(0);
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("en celular y laptop chica el resumen y el formulario caben", async ({ page, request }) => {
  test.setTimeout(240_000);
  const largo = "Z".repeat(40);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-res-medidas");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    const id = await equipo(page, { placa_codigo: largo, tipo: "Volquete", lectura: 9_000_000 });
    await servicio(page, id, 8_999_000);
  });
  for (const [ancho, alto] of [
    [360, 640],
    [393, 851],
    [768, 1024],
    [1024, 600],
    [1280, 720],
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width: 1366, height: 900 });
    await aResumen(page);
    await page.setViewportSize({ width: ancho, height: alto });
    const sobra = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect.soft(sobra, `${ancho}: página`).toBeLessThanOrEqual(0);
    const pestanas = await page
      .getByRole("tablist", { name: "Preventivo" })
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect.soft(pestanas, `${ancho}: pestañas cortadas`).toBeLessThanOrEqual(0);
    // La tabla cabe entera: no hay que desplazarla para llegar a «Registrar servicio».
    const tabla = await lista(page).evaluate((raiz) => {
      const marco = raiz.querySelector("table")?.parentElement;
      return marco ? Math.max(0, marco.scrollWidth - marco.clientWidth) : 0;
    });
    expect.soft(tabla, `${ancho}: tabla cortada`).toBe(0);
    const fuera = await lista(page).evaluate((raiz) => {
      const limite = raiz.getBoundingClientRect().right + 1;
      return [...raiz.querySelectorAll<HTMLElement>("li *, td *")].filter(
        (el) => el.offsetParent !== null && el.getBoundingClientRect().right > limite
      ).length;
    });
    expect.soft(fuera, `${ancho}: lista`).toBe(0);
    const partidas = await lista(page).evaluate((raiz) =>
      [...raiz.querySelectorAll("li b, td b")]
        .filter((b) => !b.textContent?.startsWith("Z") && b.getBoundingClientRect().height > 28)
        .map((b) => b.textContent)
    );
    expect.soft(partidas, `${ancho}: placas partidas`).toEqual([]);
    await boton(page, "AL-DIA").click();
    const enForm = await formulario(page).evaluate(
      (f) =>
        [f, ...f.querySelectorAll<HTMLElement>("div, header, footer")].filter(
          (d) => d.scrollWidth > d.clientWidth + 1
        ).length
    );
    expect.soft(enForm, `${ancho}: formulario`).toBe(0);
    await expect(enviar(page)).toBeInViewport();
    await formulario(page).getByRole("button", { name: "Cancelar" }).click();
  }
});
