/** e2e/mantenimiento-iperc.spec.ts
 *
 * M12 PR3: la pantalla «Recursos conectados · Seguridad · IPERC» del ecosistema de mantenimiento.
 *
 * 1. Con Mantenimiento e IPERC (sin Órdenes de trabajo): abre, dice que no hay órdenes que mostrar, sin cifras ni
 *    insignia, y «Abrir en IPERC» lleva al módulo del ERP.
 * 2. Sin IPERC: no hay entrada, la dirección escrita a mano muestra el Centro y la API dice 403.
 * 3. Con órdenes: autorizado / pendiente / iniciada sin autorización, la insignia del menú y el cambio de la regla.
 * 4. Si falla la lectura se avisa y «Reintentar» la vuelve a pedir; si falla la insignia, el menú sigue sin número.
 * 5. Teclado y sin desborde a 1920, 1366 y 393 px.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { alEcosistema, API, entradaDelMenu, marca, menu, vigilar } from "./fixtures/preventivo";

const OT = "/api/erp/ordenes_trabajo";
const IPERC = /\/api\/erp\/mantenimiento\/recursos\/iperc$/;
const RESUMEN = /\/api\/erp\/mantenimiento\/recursos\/iperc\/resumen$/;
const CON = ["mantenimiento", "ordenes_trabajo", "iperc"];

/** POST con la ruta completa (el `crear` del fixture le antepone la de Mantenimiento). */
async function crear(page: Page, url: string, data: unknown) {
  const r = await page.request.post(url, { data });
  expect(r.status(), `${url}: ${await r.text()}`).toBeLessThan(300);
  return r.json();
}

const abrir = async (page: Page) => {
  await entradaDelMenu(page, "Seguridad · IPERC").click();
  await expect(page.getByRole("heading", { name: "Seguridad · IPERC", level: 2 })).toBeVisible();
};
const cifra = (page: Page, nombre: string) =>
  page
    .getByRole("region", { name: "Cifras de IPERC" })
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: nombre }) });
const fila = (page: Page, texto: string) => page.getByRole("row").filter({ hasText: texto });
const insignia = (page: Page) => menu(page).getByLabel(/sin autorización$/);

async function iperc(page: Page, area: string, aprobar: boolean) {
  const r = await crear(page, "/api/erp/iperc", {
    area_frente: area,
    items: [
      {
        etapa_actividad: "Desmontaje",
        peligro: "Carga suspendida",
        riesgo: "Golpe",
        prob_inicial: "B",
        sev_inicial: 2,
        prob_residual: "D",
        sev_residual: 3,
        medidas_control: "Señalizar",
      },
    ],
  });
  const id = Number(r.id);
  if (aprobar) {
    const a = await page.request.patch(`/api/erp/iperc/${id}/estado`, {
      data: { estado: "aprobado" },
    });
    expect(a.status(), await a.text()).toBe(200);
  }
  return id;
}
const orden = async (page: Page, titulo: string, extra: Record<string, unknown> = {}) =>
  Number(
    (await crear(page, OT, { activo_texto: "Horno 4", titulo, tipo: "correctivo", ...extra })).id
  );
const regla = async (page: Page, bloquea: boolean) => {
  const r = await page.request.put(`${API}/config`, { data: { bloquea_sin_iperc: bloquea } });
  expect(r.status(), await r.text()).toBe(200);
};

/** Tres órdenes: una con IPERC aprobado, una pendiente con IPERC en borrador y una iniciada sin IPERC. La regla
 *  queda apagada (encendida no deja iniciar la tercera). */
async function sembrar(page: Page, m: string) {
  await regla(page, false);
  const aprobado = await iperc(page, "Frente 1", true);
  const borrador = await iperc(page, "Frente 2", false);
  const a = await orden(page, `Autorizada ${m}`, { iperc_id: aprobado });
  const p = await orden(page, `Pendiente ${m}`, { iperc_id: borrador });
  const s = await orden(page, `Sin IPERC ${m}`);
  const c = await page.request.patch(`${OT}/${s}/estado`, { data: { estado: "en_progreso" } });
  expect(c.status(), await c.text()).toBeLessThan(300);
  return { aprobado, borrador, a, p, s };
}

test("con Mantenimiento e IPERC, sin órdenes: lo dice y «Abrir en IPERC» lleva al módulo", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "iperc"], "ip-solo");
  const fallos = vigilar(page);
  await alEcosistema(page, empresa);
  await abrir(page);
  expect(new URL(page.url()).pathname).toBe("/mantenimiento/iperc");

  await expect(
    page.getByRole("heading", { name: "Sin órdenes de trabajo que mostrar" })
  ).toBeVisible();
  // Sin Órdenes no hay cifras (nunca un «0» que parezca «todo en orden»), tabla ni insignia.
  await expect(page.getByRole("region", { name: "Cifras de IPERC" })).toHaveCount(0);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(insignia(page)).toHaveCount(0);
  await expect(page.getByText("1 módulo conectado")).toBeVisible();

  // F5 deja a la persona donde estaba.
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Seguridad · IPERC", level: 2 })).toBeVisible();

  // «Abrir en IPERC» sale del ecosistema y abre el módulo del ERP.
  await page.getByRole("button", { name: /Abrir en IPERC/ }).click();
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByText(/IPERC/).first()).toBeVisible();
  expect(fallos).toEqual([]);
});

test("sin IPERC: no hay entrada, la dirección muestra el Centro y la API dice 403", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "ordenes_trabajo"], "ip-sin");
  await alEcosistema(page, empresa);
  await expect(entradaDelMenu(page, "Seguridad · IPERC")).toHaveCount(0);
  await expect(insignia(page)).toHaveCount(0);
  await expect(page.getByText("módulo conectado")).toHaveCount(0);
  for (const ruta of ["/recursos/iperc", "/recursos/iperc/resumen"]) {
    expect((await page.request.get(`${API}${ruta}`)).status(), ruta).toBe(403);
  }

  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: empresa.email, password: `${empresa.password}Nueva` },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/mantenimiento/iperc");
  await expect(menu(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Seguridad · IPERC", level: 2 })).toHaveCount(0);
});

test("con órdenes: los tres estados, la insignia y el cambio de la regla", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "ip-ordenes");
  const fallos = vigilar(page);
  let ids = { aprobado: 0, borrador: 0, a: 0, p: 0, s: 0 };
  await alEcosistema(page, empresa, async () => {
    ids = await sembrar(page, m);
  });
  // La insignia ya está en el menú, antes de abrir la pantalla.
  await expect(insignia(page)).toHaveText("1");
  await abrir(page);
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(cifra(page, "Autorizados")).toContainText("1");
  await expect(cifra(page, "Pendientes")).toContainText("1");
  await expect(cifra(page, "Sin autorización")).toContainText("1");
  await expect(page.getByText("Regla apagada: el IPERC es recomendado")).toBeVisible();

  const filas = page.getByRole("row");
  // Lo que no está autorizado va primero: la iniciada sin IPERC encabeza la lista.
  await expect(filas.nth(1)).toContainText(`Sin IPERC ${m}`);
  await expect(fila(page, `Sin IPERC ${m}`)).toContainText("Iniciada sin autorización");
  await expect(fila(page, `Pendiente ${m}`)).toContainText("Pendiente: solo recomendado");
  await expect(fila(page, `Pendiente ${m}`)).toContainText(`IPERC #${ids.borrador} · borrador`);
  await expect(fila(page, `Autorizada ${m}`)).toContainText("Autorizado");
  await expect(fila(page, `Autorizada ${m}`)).toContainText(`IPERC #${ids.aprobado} · aprobado`);
  await expect(fila(page, `Autorizada ${m}`)).toContainText("Sin asignar");

  // Se aprueba el IPERC de la pendiente y se enciende la regla: vuelve a entrar por el menú y se pone al día.
  const aprobar = await page.request.patch(`/api/erp/iperc/${ids.borrador}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(aprobar.status(), await aprobar.text()).toBe(200);
  await regla(page, true);
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await abrir(page);
  await expect(cifra(page, "Autorizados")).toContainText("2");
  await expect(cifra(page, "Pendientes")).toContainText("0");
  await expect(page.getByText("Regla: no se inicia sin IPERC autorizado")).toBeVisible();
  await expect(fila(page, `Pendiente ${m}`)).toContainText("Autorizado");

  // Una orden nueva sin IPERC con la regla encendida es «pendiente: bloquea el inicio».
  await orden(page, `Nueva ${m}`);
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await abrir(page);
  await expect(fila(page, `Nueva ${m}`)).toContainText("Pendiente: bloquea el inicio");
  await expect(cifra(page, "Pendientes")).toContainText("1");
  await expect(cifra(page, "Pendientes")).toContainText("No pueden iniciar");

  // Terminar la orden iniciada la deja «Terminada sin autorización» y la insignia sigue contándola.
  const t = await page.request.patch(`${OT}/${ids.s}/estado`, { data: { estado: "completada" } });
  expect(t.status(), await t.text()).toBeLessThan(300);
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await abrir(page);
  await expect(fila(page, `Sin IPERC ${m}`)).toContainText("Terminada sin autorización");
  await expect(insignia(page)).toHaveText("1");
  expect(fallos).toEqual([]);
});

test("si falla la lectura se avisa y «Reintentar» la vuelve a pedir; si falla la insignia, el menú sigue sin número", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "ip-error");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page, m);
  });
  let fallar = true;
  await page.route(IPERC, (r) =>
    fallar ? r.fulfill({ status: 500, json: { message: "Se cayó" } }) : r.fallback()
  );
  await page.route(RESUMEN, (r) => r.fulfill({ status: 500, json: { message: "Se cayó" } }));
  await abrir(page);
  await expect(page.getByRole("alert")).toContainText("No se pudo leer lo de IPERC");
  // Una pantalla vacía no se hace pasar por «todo en orden», y la insignia que falla no inventa un número.
  await expect(page.getByRole("region", { name: "Cifras de IPERC" })).toHaveCount(0);
  await expect(insignia(page)).toHaveCount(0);
  fallar = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(cifra(page, "Sin autorización")).toContainText("1");
});

test("con teclado se abre el módulo y no hay desborde a 1920, 1366 ni 393 px", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "ip-vista");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page, m);
  });
  await abrir(page);
  await expect(cifra(page, "Sin autorización")).toContainText("1");

  for (const [ancho, alto] of [
    [1920, 1080],
    [1366, 768],
    [393, 851],
  ]) {
    await page.setViewportSize({ width: ancho, height: alto });
    await expect(cifra(page, "Sin autorización")).toBeVisible();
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
  const boton = page.getByRole("button", { name: /Abrir en IPERC/ });
  await boton.focus();
  await expect(boton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toHaveCount(0);
});
