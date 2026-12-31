/** e2e/celular-mina-decision-de-salida.spec.ts
 *
 * El conductor de mina en su celular (393 px), en una empresa con Checklists y Firmas:
 *  1. Con «Mi jornada» a la vista, la decisión sobre la salida aparece sola: quién, a qué hora y por qué. Vale la del
 *     último checklist: si llena otro y se lo autorizan, la negativa anterior ya no se ve.
 *  2. Al cambiar su clave temporal no queda fuera, aunque una lectura de fondo reciba «sesión vencida» en ese instante.
 */
import { randomBytes } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

import {
  abrirChecklist,
  checklist,
  llenarDatos,
  responder,
  revisarYEnviar,
} from "./fixtures/checklistPorPasos";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };

async function empresaConConductor(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  etiqueta: string
) {
  const empresa = await crearEmpresaSola(request, ["checklists", "firmas"], etiqueta);
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Checklists" }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Espejos", critica: false }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  return { empresa, conductor: await crearPersonaDeMina(page, "conductor_mina", "93") };
}

/** Llena un checklist con una falla que no impide salir: queda esperando que alguien decida. */
async function pedirSalida(p: Page, unidad: string) {
  await abrirChecklist(p);
  await llenarDatos(p, unidad);
  await responder(p, "Espejos", "Malo");
  await revisarYEnviar(p);
  await checklist(p).getByRole("button", { name: "Terminar" }).click({ timeout: 20_000 });
  await expect(p.getByText("Esperando autorización").first()).toBeVisible({ timeout: 20_000 });
}

test("la decisión de la salida aparece sola en «Mi jornada», con quién y por qué @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const { empresa, conductor } = await empresaConConductor(page, request, "decision");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const foto = async (nombre: string) => {
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
    await info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
  };
  const decidir = async (autoriza: boolean, motivo: string) => {
    const { data } = await (await page.request.get("/api/erp/checklists?pageSize=5")).json();
    const r = await page.request.patch(`/api/erp/checklists/${data[0].id}/salida`, {
      data: { autoriza, motivo },
    });
    expect(r.status(), await r.text()).toBe(200);
  };
  try {
    const primera = `Volquete ${randomBytes(2).toString("hex").toUpperCase()}`;
    await pedirSalida(pagina, primera);
    await decidir(false, "Falta el espejo derecho");
    // Nadie toca el celular: menos que el repaso de cada minuto, para saber que llegó en vivo.
    const negada = pagina
      .getByRole("alert")
      .filter({ hasText: `No autorizaron la salida de ${primera}` });
    await expect(negada).toBeVisible({ timeout: 20_000 });
    await expect(negada).toContainText("Motivo: Falta el espejo derecho");
    await expect(negada).toContainText("Admin decision");
    await expect(pagina.getByText("Esperando autorización")).toHaveCount(0);
    await foto("1-salida-negada");

    const segunda = `Volquete ${randomBytes(2).toString("hex").toUpperCase()}`;
    await pedirSalida(pagina, segunda);
    await expect(negada).toHaveCount(0);
    await decidir(true, "Solo dentro de la cantera");
    const dada = pagina
      .getByRole("status")
      .filter({ hasText: `Autorizaron la salida de ${segunda}` });
    await expect(dada).toBeVisible({ timeout: 20_000 });
    await expect(dada).toContainText("Motivo: Solo dentro de la cantera");
    await foto("2-salida-autorizada");
  } finally {
    await contexto.close();
  }
});

test("al cambiar la clave temporal no queda fuera aunque una lectura de fondo llegue tarde", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const { empresa, conductor } = await empresaConConductor(page, request, "clave");
  // Sin service worker: aquí se decide a mano en qué orden llegan las respuestas.
  const contexto = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: "block" });
  const pagina = await contexto.newPage();
  // La sesión que tiene ahora el navegador. No se lee de la petición: WebKit no muestra ahí las cookies.
  const sesion = async () =>
    (await contexto.cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
  let claveCambiada = () => {};
  const cambio = new Promise<void>((listo) => (claveCambiada = listo));
  const deFondo: number[] = [];
  let renovaciones = 0;
  try {
    await contexto.route("**/api/erp/checklists/plantillas?*", async (route) => {
      if (deFondo.length > 0) return route.continue();
      deFondo.push(0);
      const vieja = await sesion();
      await cambio;
      const r = await fetch(route.request().url(), { headers: { cookie: vieja } });
      deFondo[0] = r.status;
      await route.fulfill({
        status: r.status,
        contentType: "application/json",
        body: await r.text(),
      });
    });
    await contexto.route("**/api/auth/mi-password", async (route) => {
      // Va directo al servidor: el navegador no se entera todavía de la sesión nueva.
      const pedido = route.request();
      const r = await fetch(pedido.url(), {
        method: "POST",
        headers: { "content-type": "application/json", cookie: await sesion() },
        body: pedido.postData(),
      });
      const cuerpo = await r.text();
      claveCambiada();
      // La respuesta con la sesión nueva viene en camino cuando la lectura de fondo ya recibió su «vencida».
      await new Promise((listo) => setTimeout(listo, 2_000));
      await route.fulfill({
        status: r.status,
        headers: {
          "content-type": "application/json",
          "x-request-id": r.headers.get("x-request-id") ?? "e2e",
          "set-cookie": r.headers.getSetCookie().join("\n"),
        },
        body: cuerpo,
      });
    });
    contexto.on("request", (r) => {
      if (r.url().endsWith("/api/auth/refresh")) renovaciones++;
    });

    const login = await contexto.request.post("/api/auth/login", {
      data: {
        tenantSlug: empresa.tenantSlug,
        identificador: conductor.dni,
        password: conductor.password,
      },
    });
    expect(login.status(), await login.text()).toBe(200);
    await pagina.goto("/");
    await pagina.getByLabel("Contraseña temporal").fill(conductor.password);
    await expect.poll(() => deFondo.length, { timeout: 20_000 }).toBe(1);
    await pagina.getByLabel("Nueva contraseña", { exact: true }).fill("Nueva-clave-7y");
    await pagina.getByLabel("Confirmar nueva contraseña").fill("Nueva-clave-7y");
    await pagina.getByRole("button", { name: "Guardar y continuar" }).click();

    const jornada = pagina.getByRole("heading", { name: "Tu jornada, en este orden" });
    await expect(jornada).toBeVisible({ timeout: 30_000 });
    expect(deFondo[0]).toBe(401);
    expect(renovaciones).toBe(0);
    await expect(pagina.getByLabel("Contraseña", { exact: true })).toHaveCount(0);
    expect((await contexto.request.get("/api/erp/checklists?pageSize=1")).status()).toBe(200);
  } finally {
    await contexto.close();
  }
});
