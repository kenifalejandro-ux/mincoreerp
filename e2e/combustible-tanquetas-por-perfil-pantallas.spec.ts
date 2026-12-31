/** e2e/combustible-tanquetas-por-perfil-pantallas.spec.ts
 *
 * «Quién usa tanquetas» en las pantallas (0229 + T3). En una empresa solo con Combustible:
 *  1. El administrador ve la sección en «Configurar alertas», con los valores por defecto, y la guarda.
 *  2. El conductor de ruta, con el interruptor apagado, no ve «Tanquetas» en el menú; encendido, sí.
 *  3. El conductor de mina ve solo «Tanquetas» y, dentro, «Mi tanqueta» con «Carga desde tanqueta».
 *  4. Apagado para el conductor de mina, no queda ninguna entrada de Combustible en su menú.
 */
import { randomBytes } from "node:crypto";
import { test, expect, type Browser, type Page } from "@playwright/test";
import { crearEmpresaSola, entrarPorPrimeraVez, type EmpresaSola } from "./fixtures/empresaSola";
import { abrirTanquesDelErp } from "./fixtures/tanques";

const C = "/api/erp/combustible";
const SECCION = /Quién usa tanquetas/;

const dniDe = (prefijo: string) =>
  `${prefijo}${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;

const menuCombustible = (page: Page) =>
  page.getByRole("button", { name: /^Combustible Abrir submenú$/ });

/** Entra como administrador a «Configurar alertas» (la pantalla donde vive la sección). */
async function abrirConfigurarAlertas(page: Page) {
  if (!(await page.getByRole("button", { name: "Tanquetas", exact: true }).isVisible())) {
    await menuCombustible(page).click();
  }
  await abrirTanquesDelErp(page);
  await page.getByRole("button", { name: "Configurar alertas" }).click();
}

/** Da de alta a una persona por la API del administrador. Devuelve sus datos de entrada. */
async function crearPersona(page: Page, rol: string, prefijo: string) {
  const dni = dniDe(prefijo);
  const password = `Temporal-${randomBytes(2).toString("hex")}-9x`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `Persona ${rol} ${dni}`, dni, password, rol },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  return { dni, password };
}

/** Abre una ventana aparte, entra con la clave temporal (cambio obligatorio) y espera a su menú. */
async function entrarEnContexto(
  browser: Browser,
  slug: string,
  persona: { dni: string; password: string }
) {
  const contexto = await browser.newContext();
  const pagina = await contexto.newPage();
  const login = await pagina.request.post("/api/auth/login", {
    data: { tenantSlug: slug, identificador: persona.dni, password: persona.password },
  });
  expect(login.status(), await login.text()).toBe(200);
  await pagina.goto("/");
  const nueva = `Nueva-${randomBytes(2).toString("hex")}-7y`;
  await pagina.getByLabel("Contraseña temporal").fill(persona.password);
  await pagina.getByLabel("Nueva contraseña", { exact: true }).fill(nueva);
  await pagina.getByLabel("Confirmar nueva contraseña").fill(nueva);
  await pagina.getByRole("button", { name: "Guardar y continuar" }).click();
  await expect(pagina.getByRole("button", { name: /^(Salir|Cerrar sesión)$/ })).toBeVisible({
    timeout: 30_000,
  });
  return { contexto, pagina, nueva };
}

/** Vuelve a entrar con la clave ya cambiada. Hace falta cuando el interruptor cambia en el medio: la sesión
 *  guarda el token de cuando entró, y recargar no lo renueva (el cambio de clave no emite un token nuevo). */
async function reentrar(pagina: Page, slug: string, persona: { dni: string }, password: string) {
  await pagina.request.post("/api/auth/logout");
  const login = await pagina.request.post("/api/auth/login", {
    data: { tenantSlug: slug, identificador: persona.dni, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  await pagina.goto("/");
}

/** Enciende o apaga los tres perfiles, dejando los demás como estaban. */
async function fijarInterruptores(page: Page, valores: Partial<Record<string, boolean>>) {
  const actuales = await (await page.request.get(`${C}/config/tanquetas`)).json();
  const r = await page.request.put(`${C}/config/tanquetas`, {
    data: { ...actuales, ...valores },
  });
  expect(r.status(), await r.text()).toBe(200);
}

async function crearEmpresaConTanquetas(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  etiqueta: string
): Promise<EmpresaSola> {
  const empresa = await crearEmpresaSola(request, "combustible", etiqueta);
  await entrarPorPrimeraVez(page, empresa, menuCombustible(page));
  return empresa;
}

test("el administrador ve «Quién usa tanquetas» con los valores por defecto y la guarda", async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  await crearEmpresaConTanquetas(page, request, "tq-admin");
  await abrirConfigurarAlertas(page);

  const seccion = page.getByRole("region", { name: SECCION });
  await expect(seccion).toBeVisible();
  await expect(seccion.getByText("Nuevo", { exact: true })).toBeVisible();
  await expect(seccion.getByLabel("Conductor de ruta")).not.toBeChecked();
  await expect(seccion.getByLabel("Conductor de mina")).toBeChecked();
  await expect(seccion.getByLabel("Operario (maquinaria pesada)")).toBeChecked();

  await seccion.getByLabel("Conductor de mina").uncheck();
  await seccion.getByRole("button", { name: "Guardar" }).click();
  await expect(seccion.getByText(/^Guardado/)).toBeVisible();

  const guardado = await (await page.request.get(`${C}/config/tanquetas`)).json();
  expect(guardado).toEqual({ conductor_ruta: false, conductor_mina: false, operario: true });
});

test("el conductor de ruta ve «Tanquetas» solo cuando su empresa la enciende", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaConTanquetas(page, request, "tq-ruta");
  const ruta = await crearPersona(page, "conductor_ruta", "96");
  await fijarInterruptores(page, { conductor_ruta: false });

  const { contexto, pagina, nueva } = await entrarEnContexto(browser, empresa.tenantSlug, ruta);
  try {
    await expect(pagina.getByRole("button", { name: "Compra en ruta" })).toBeVisible();
    await expect(pagina.getByRole("button", { name: "Tanquetas", exact: true })).toHaveCount(0);

    await fijarInterruptores(page, { conductor_ruta: true });
    await reentrar(pagina, empresa.tenantSlug, ruta, nueva);
    await expect(pagina.getByRole("button", { name: "Tanquetas", exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await pagina.getByRole("button", { name: "Tanquetas", exact: true }).click();
    await expect(pagina.getByRole("heading", { name: "Mi tanqueta", level: 1 })).toBeVisible();
    await expect(pagina.getByText(/Para tus compras a un proveedor/)).toBeVisible();
  } finally {
    await contexto.close();
  }
});

test("el conductor de mina ve solo «Tanquetas», y dentro «Carga desde tanqueta»", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaConTanquetas(page, request, "tq-mina");
  const mina = await crearPersona(page, "conductor_mina", "95");
  await fijarInterruptores(page, { conductor_mina: true });

  const { contexto, pagina } = await entrarEnContexto(browser, empresa.tenantSlug, mina);
  const negadas: string[] = [];
  pagina.on("response", (r) => {
    if (r.status() === 403) negadas.push(new URL(r.url()).pathname);
  });
  try {
    await expect(pagina.getByRole("button", { name: "Tanquetas", exact: true })).toBeVisible({
      timeout: 20_000,
    });
    // Ninguna otra entrada de Combustible: ni Tanques de la empresa, ni compras, ni urea.
    for (const otra of [
      "Tanques",
      "Compra en ruta",
      "Urea",
      "Cisternas",
      "Histórico",
      "Auditoría",
    ]) {
      await expect(pagina.getByRole("button", { name: otra, exact: true })).toHaveCount(0);
    }

    await pagina.getByRole("button", { name: "Tanquetas", exact: true }).click();
    await expect(pagina.getByRole("heading", { name: "Mi tanqueta", level: 1 })).toBeVisible();
    await expect(pagina.getByRole("button", { name: "Carga desde tanqueta" })).toBeVisible();
    await expect(pagina.getByRole("button", { name: "Importar Excel" })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: "Nuevo Tanque" })).toHaveCount(0);
    // No le habla de compras ni pide la lista de proveedores, que no son de su perfil.
    await expect(
      pagina.getByText("El nivel de tu tanqueta y lo que sacaste de ella.")
    ).toBeVisible();
    await expect(pagina.getByText(/Compra en ruta/)).toHaveCount(0);
    await pagina.waitForLoadState("load");
    expect(negadas).not.toContain("/api/erp/combustible/grifos");
  } finally {
    await contexto.close();
  }
});

test("apagada para el conductor de mina, no le queda ninguna entrada de Combustible", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaConTanquetas(page, request, "tq-mina-off");
  const mina = await crearPersona(page, "conductor_mina", "94");
  await fijarInterruptores(page, { conductor_mina: false });

  const { contexto, pagina } = await entrarEnContexto(browser, empresa.tenantSlug, mina);
  try {
    await expect(pagina.getByRole("button", { name: "Tanquetas", exact: true })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: "Carga desde tanqueta" })).toHaveCount(0);
    await expect(menuCombustible(pagina)).toHaveCount(0);
  } finally {
    await contexto.close();
  }
});
