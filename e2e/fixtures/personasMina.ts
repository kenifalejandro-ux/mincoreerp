/** e2e/fixtures/personasMina.ts
 *
 * Dar de alta a una persona del flujo de mina (conductor, líder…) desde la sesión del administrador y entrar con
 * ella en una ventana aparte, con el cambio obligatorio de la clave temporal incluido.
 */
import { randomBytes } from "node:crypto";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

export interface PersonaDeMina {
  /** El id de la cuenta, por si hace falta darle un alcance o buscarla. */
  id: string;
  dni: string;
  password: string;
  nombre: string;
}

const dniDe = (prefijo: string) =>
  `${prefijo}${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;

/** Da de alta a la persona por la API. `page` es la sesión del administrador. */
export async function crearPersonaDeMina(
  page: Page,
  rol: string,
  prefijo: string
): Promise<PersonaDeMina> {
  const dni = dniDe(prefijo);
  const password = `Temporal-${randomBytes(2).toString("hex")}-9x`;
  const nombre = `Persona ${randomBytes(2).toString("hex").toUpperCase()}`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre, dni, password, rol },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  const { id } = (await alta.json()) as { id: string };
  return { id, dni, password, nombre };
}

/** Abre una ventana aparte, entra con la clave temporal (cambio obligatorio) y espera a su menú. */
export async function entrarEnVentanaAparte(
  browser: Browser,
  slug: string,
  persona: PersonaDeMina,
  opciones: { viewport?: { width: number; height: number } } = {}
): Promise<{ contexto: BrowserContext; pagina: Page }> {
  const contexto = await browser.newContext(opciones);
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
  return { contexto, pagina };
}
