/** e2e/fixtures/preventivo.ts
 *
 * Las ayudas que comparten los specs del preventivo: localizadores, sembrado por API y entrada al ecosistema.
 */
import { randomBytes, randomUUID } from "node:crypto";

import { expect, type Page, type Route } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./empresaSola";

export const API = "/api/erp/mantenimiento";
export const SERVICIOS = /\/api\/erp\/mantenimiento\/preventivo\/servicios$/;

export const menu = (page: Page) =>
  page.getByRole("complementary", { name: "Menú de Gestión de mantenimiento" });
export const entradaDelMenu = (page: Page, nombre: string) =>
  menu(page).getByRole("button", { name: new RegExp(`^${nombre}`) });
export const pestana = (page: Page, nombre: string) =>
  page.getByRole("tab", { name: new RegExp(`^${nombre}`) });
export const cumplimiento = (page: Page) => page.getByRole("region", { name: "Cumplimiento" });
export const porNivel = (page: Page) => page.getByRole("region", { name: "Por nivel" });
export const lista = (page: Page) => page.getByRole("region", { name: "Equipos con plan" });
/** La fila (pantalla ancha) o la tarjeta (las demás) de un equipo. */
export const fila = (page: Page, placa: string) =>
  lista(page)
    .locator("tbody tr, li")
    .filter({ hasText: new RegExp(placa) })
    .filter({ visible: true });
export const boton = (page: Page, placa: string) =>
  page.getByRole("button", { name: `Registrar servicio de ${placa}`, exact: true });
export const formulario = (page: Page) => page.getByRole("dialog", { name: "Registrar servicio" });
export const enviar = (page: Page) =>
  formulario(page).getByRole("button", { name: /^Registrar servicio|^Registrando/ });
export const lecturaEscrita = (page: Page) => formulario(page).getByLabel(/^Lectura del medidor/);
export const cuando = (page: Page) => formulario(page).getByLabel("Cuándo se hizo");
export const panel = (page: Page) => page.getByRole("dialog", { name: "Servicio de preventivo" });
export const parte = (page: Page, nombre: string) =>
  panel(page).getByRole("region", { name: nombre });
export const aviso = (page: Page) => parte(page, "Aviso");
export const verEquipo = (page: Page, placa: string) =>
  page.getByRole("button", { name: `Ver el preventivo de ${placa}`, exact: true });
export const registrarEnPanel = (page: Page) =>
  panel(page).getByRole("button", { name: /^Registrar servicio/ });
/** La posición del ciclo marcada como la que toca (empieza en 0); -1 si ninguna. */
export const pasoMarcado = (page: Page) =>
  parte(page, "Ciclo del plan")
    .getByRole("listitem")
    .evaluateAll((li) => li.findIndex((x) => x.querySelector('[aria-current="step"]')));
export const focoEnElPanel = (page: Page) =>
  panel(page).evaluate((el) => el.contains(document.activeElement));
export const RESUMEN = /\/api\/erp\/mantenimiento\/preventivo$/;
export const marca = () => randomBytes(2).toString("hex").toUpperCase();
export const dni = () =>
  `93${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;

export async function crear(page: Page, url: string, data: unknown) {
  const r = await page.request.post(`${API}${url}`, { data });
  expect(r.status(), `${url}: ${await r.text()}`).toBeLessThan(300);
  return r.json();
}
export const equipo = async (page: Page, data: Record<string, unknown>) =>
  Number((await crear(page, "/equipos", data)).id);
export const plan = (page: Page, tipo_equipo: string, extra: Record<string, unknown> = {}) =>
  crear(page, "/planes", {
    tipo_equipo,
    medida: "horometro",
    intervalo: 250,
    ciclo: [1, 2, 1, 3],
    niveles: { "1": { tareas: ["a"] }, "2": { tareas: ["b"] }, "3": { tareas: ["c"] } },
    ...extra,
  });
export const servicio = (page: Page, equipo_id: number, lectura: number) =>
  crear(page, "/preventivo/servicios", {
    cliente_uuid: randomUUID(),
    equipo_id,
    nivel: 1,
    paso: 0,
    lectura,
    hecho_en: "2026-01-10T12:00:00Z",
  });
export const serviciosDe = async (page: Page, id: number) =>
  (await (await page.request.get(`${API}/preventivo/equipos/${id}/servicios`)).json())
    .servicios as { nivel: number; lectura: number; observacion: string | null }[];

/** Cuatro volquetes: al día, próximo (alquilado), vencido y sin servicio; y un horno sin plan. */
export async function sembrar(page: Page) {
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

export async function alEcosistema(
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
export async function aResumen(page: Page) {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Resumen").click();
  await expect(cumplimiento(page)).toBeVisible();
}

export function vigilar(page: Page) {
  const fallos: string[] = [];
  page.on("pageerror", (e) => fallos.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/erp/") && r.status() >= 400) fallos.push(`${r.status()} ${r.url()}`);
  });
  return fallos;
}

/** Retiene las respuestas que calcen (todas, o solo la primera; de un método o de cualquiera) hasta llamar a lo
 *  que devuelve. */
export async function retener(page: Page, url: RegExp, soloLaPrimera = false, metodo?: string) {
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  let vistas = 0;
  await page.route(url, async (r: Route) => {
    if (metodo && r.request().method() !== metodo) return r.fallback();
    if (soloLaPrimera && vistas++ > 0) return r.continue();
    await espera;
    await r.continue();
  });
  return soltar;
}
