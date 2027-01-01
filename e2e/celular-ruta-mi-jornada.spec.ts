/** e2e/celular-ruta-mi-jornada.spec.ts
 *
 * «Mi jornada» en el celular del conductor de ruta (#811, 393 px), en una empresa con Flota, Viajes, Combustible,
 * Checklists, Fatiga, IPERC y Firmas:
 *  1. Entra por «Mi jornada» (con «Nuevo» en el menú, antes que Mi viaje), llena su fatiga y el checklist de su unidad
 *     asignada, y «Mi viaje» y «Compra en ruta» siguen donde estaban. Sin IPERC ni Órdenes de trabajo.
 *  2. Sin señal y sin haber abierto nunca un checklist: los dos quedan en el teléfono y llegan una sola vez.
 *  3. El conductor que ya existía (sin Checklists) entra por «Mi viaje», como siempre.
 */
import { randomBytes } from "node:crypto";
import { test, expect, type Browser, type Page } from "@playwright/test";
import { abrirChecklist, checklist, responder, revisarYEnviar } from "./fixtures/checklistPorPasos";
import { crearEmpresaSola, entrarAlErpPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };

async function conductorDeRuta(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Browser,
  opciones: { yaExistia?: boolean } = {}
) {
  const empresa = await crearEmpresaSola(
    request,
    ["flota", "viajes", "combustible", "checklists", "fatiga", "iperc", "firmas"],
    "ruta"
  );
  // Sin Dashboard, el administrador entra directo a «Gestión de operaciones».
  await entrarAlErpPorPrimeraVez(page, empresa);
  // Dos formatos: el suyo y el de otro perfil, que no le debe aparecer.
  for (const [nombre, perfil] of [
    ["Pre-uso tracto", "conductor_ruta"],
    ["Pre-uso volquete", "conductor_mina"],
  ]) {
    const formato = await page.request.post("/api/erp/checklists/plantillas", {
      data: { nombre, items: [{ descripcion: "Frenos", critica: true }], perfiles: [perfil] },
    });
    expect(formato.status(), await formato.text()).toBe(201);
  }
  const persona = await crearPersonaDeMina(page, "conductor_ruta", "92");
  if (opciones.yaExistia) {
    const permisos = `/api/erp/usuarios/${persona.id}/permisos`;
    const { modulos } = await (await page.request.get(permisos)).json();
    const cambio = await page.request.put(permisos, {
      data: {
        modulos: (modulos as { modulo: string; asignado: boolean }[]).map((m) =>
          ["checklists", "fatiga", "firmas"].includes(m.modulo) ? { ...m, asignado: false } : m
        ),
        motivo: "Conductor anterior a Mi jornada",
      },
    });
    expect(cambio.ok(), await cambio.text()).toBe(true);
  }
  const placa = `RT-${randomBytes(2).toString("hex").toUpperCase()}`;
  const unidad = await page.request.post("/api/erp/equipos", {
    data: {
      placa_codigo: placa,
      tipo: "TRACTO",
      tipo_medidor: "odometro",
      conductor_nombre: persona.nombre,
      conductor_dni: persona.dni,
    },
  });
  expect(unidad.status(), await unidad.text()).toBe(201);
  const ventana = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  return { ...ventana, placa };
}

const fatiga = (p: Page) => p.getByRole("dialog", { name: "Fatiga y somnolencia" });

/** Las 8 preguntas de quien está bien, hasta «Revisa y envía», con la unidad asignada ya puesta. */
async function llenarFatiga(p: Page, placa: string) {
  await p.getByRole("button", { name: "Empezar fatiga" }).click({ timeout: 30_000 });
  const f = fatiga(p);
  await expect(f.getByText(`Es tu unidad asignada: ${placa}`)).toBeVisible({ timeout: 20_000 });
  await f.getByRole("button", { name: "Empezar", exact: true }).click();
  for (let n = 1; n <= 8; n++) {
    await expect(f.getByText(`Pregunta ${n} de 8`)).toBeVisible();
    await f.getByRole("button", { name: n === 1 ? "Sí" : "No", exact: true }).click();
    if (n === 8) await f.getByRole("button", { name: "Revisar", exact: true }).click();
  }
  await expect(f.getByRole("heading", { name: "Revisa y envía" })).toBeVisible();
}

async function llenarChecklist(p: Page, placa: string) {
  await abrirChecklist(p);
  const c = checklist(p);
  await expect(c.getByText(`Es tu unidad asignada: ${placa}`)).toBeVisible({ timeout: 20_000 });
  await expect(c.getByText("Pre-uso volquete")).toHaveCount(0);
  await c.getByRole("button", { name: "Empezar", exact: true }).click();
  await expect(c.getByRole("heading", { name: "Preguntas" })).toBeVisible({ timeout: 20_000 });
  await responder(p, "Frenos", "Bien");
  await revisarYEnviar(p);
}

const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);

test("el conductor de ruta entra por «Mi jornada», la llena y conserva «Mi viaje» @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const { contexto, pagina, placa } = await conductorDeRuta(page, request, browser);
  const foto = async (nombre: string) =>
    info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
  try {
    await expect(pagina.getByRole("button", { name: "Empezar fatiga" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(pagina.getByText("Unidad asignada")).toBeVisible();
    await expect(pagina.getByText(placa).first()).toBeVisible();
    await sinDesborde(pagina);
    await foto("1-mi-jornada");

    // El menú: «Mi jornada» primero y con «Nuevo»; lo suyo de siempre después; ni IPERC ni órdenes.
    const menu = pagina.locator("[data-menu-lateral] nav");
    await pagina.getByRole("button", { name: "Mostrar menú" }).click();
    const entradas = menu.getByRole("button");
    await expect(entradas.first()).toContainText("Mi jornada");
    await expect(entradas.first()).toContainText("Nuevo");
    await expect(menu.getByRole("button", { name: "Mi viaje", exact: true })).toBeVisible();
    await expect(menu.getByRole("button", { name: "Compra en ruta", exact: true })).toBeVisible();
    await expect(menu.getByRole("button", { name: /IPERC|Órdenes|Checklists/ })).toHaveCount(0);
    await foto("2-menu");
    await entradas.first().click();

    await llenarFatiga(pagina, placa);
    await foto("3-fatiga");
    const f = fatiga(pagina);
    await f.getByRole("button", { name: "Enviar test" }).click();
    await expect(f.getByRole("heading", { name: "Test enviado" })).toBeVisible({ timeout: 20_000 });
    await f.getByRole("button", { name: "Terminar" }).click();

    await llenarChecklist(pagina, placa);
    const c = checklist(pagina);
    await expect(c.getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await c.getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 20_000 });
    await sinDesborde(pagina);
    await foto("4-jornada-hecha");

    await pagina.getByRole("button", { name: "Mostrar menú" }).click();
    await menu.getByRole("button", { name: "Mi viaje", exact: true }).click();
    await expect(pagina.getByText("Apta: puede salir")).toHaveCount(0);
    await expect(pagina.getByText(/viaje/i).first()).toBeVisible();
    await foto("5-mi-viaje");
  } finally {
    await contexto.close();
  }
});

test("sin señal, y sin haber abierto nunca un checklist, los dos quedan en el teléfono y llegan una vez @celular", async ({
  page,
  request,
  browser,
  browserName,
}, info) => {
  // El WebKit de las pruebas corre sin service worker (ver playwright.config.ts) y lo que se comprueba aquí es lo que
  // él guarda. Enviar sin señal en WebKit ya lo cubren celular-mina-fatiga y celular-mina-checklist-por-pasos.
  test.skip(browserName === "webkit", "sin service worker no hay formatos guardados que comprobar");
  test.setTimeout(300_000);
  const { contexto, pagina, placa } = await conductorDeRuta(page, request, browser);
  try {
    await expect(pagina.getByText(placa).first()).toBeVisible({ timeout: 30_000 });
    // Al entrar con señal el teléfono baja solo los formatos, sus preguntas y las unidades.
    await expect
      .poll(
        () =>
          pagina.evaluate(async () => {
            const cache = await caches.open("erp-catalogos-v1");
            const rutas = (await cache.keys()).map((r) => new URL(r.url).pathname);
            return (
              rutas.some((r) => /\/checklists\/plantillas\/\d+$/.test(r)) &&
              rutas.includes("/api/erp/checklists/unidades")
            );
          }),
        { timeout: 60_000 }
      )
      .toBe(true);

    await contexto.setOffline(true);
    await llenarFatiga(pagina, placa);
    const f = fatiga(pagina);
    await f.getByRole("button", { name: "Enviar test" }).click();
    await expect(f.getByRole("heading", { name: "Guardado en tu teléfono" })).toBeVisible({
      timeout: 20_000,
    });
    await f.getByRole("button", { name: "Terminar" }).click();
    await llenarChecklist(pagina, placa);
    const c = checklist(pagina);
    await expect(c.getByRole("heading", { name: "Guardado en tu teléfono" })).toBeVisible({
      timeout: 20_000,
    });
    await info.attach("6-sin-senal", {
      body: await pagina.screenshot(),
      contentType: "image/png",
    });
    await c.getByRole("button", { name: "Terminar" }).click();

    await contexto.setOffline(false);
    const cuantos = async (ruta: string) => {
      const r = await pagina.request.get(`/api/erp/${ruta}?pageSize=10`);
      return ((await r.json()).data ?? []).length as number;
    };
    await expect.poll(() => cuantos("fatiga"), { timeout: 60_000 }).toBe(1);
    await expect.poll(() => cuantos("checklists"), { timeout: 60_000 }).toBe(1);
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 60_000 });
    expect(await cuantos("fatiga")).toBe(1);
    expect(await cuantos("checklists")).toBe(1);
  } finally {
    await contexto.close();
  }
});

test("el conductor de ruta que ya existía entra por «Mi viaje», sin «Mi jornada»", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorDeRuta(page, request, browser, { yaExistia: true });
  try {
    const menu = pagina.locator("[data-menu-lateral] nav");
    await expect(menu.getByRole("button", { name: "Mi viaje", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
      { timeout: 30_000 }
    );
    await expect(menu.getByRole("button", { name: /Mi jornada/ })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: "Empezar fatiga" })).toHaveCount(0);
  } finally {
    await contexto.close();
  }
});
