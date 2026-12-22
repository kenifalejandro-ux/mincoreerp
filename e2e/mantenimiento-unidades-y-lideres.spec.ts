/** e2e/mantenimiento-unidades-y-lideres.spec.ts
 *
 * «Unidades y líderes» (#740), por pantalla, con una empresa que tiene SOLO Mantenimiento:
 *  1. Pasar una unidad a un líder con un motivo; el conteo del líder sube.
 *  2. Marcar varias y pasarlas a otro líder.
 *  3. Pasar todo el equipo de un líder a otro (descanso, vacaciones…).
 *  4. El historial guarda cada cambio con su motivo; a 393 px nada se sale de la pantalla.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { crearPersonaDeMina } from "./fixtures/personasMina";
import { alEcosistema, entradaDelMenu, equipo, marca } from "./fixtures/preventivo";

const panel = (page: Page) => page.getByRole("region", { name: "Unidades y líderes", exact: true });
const dialogo = (page: Page) => page.getByRole("dialog", { name: /^Pasar/ });

async function pasarConMotivo(page: Page, motivo: string, boton: string) {
  const d = dialogo(page);
  await expect(d).toBeVisible();
  await d.getByRole("button", { name: motivo, exact: true }).click();
  await d.getByRole("button", { name: boton, exact: true }).click();
  await expect(d).toHaveCount(0);
}

test("el administrador reparte unidades entre líderes, las pasa y queda el historial", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "unidades-lideres");
  await alEcosistema(page, empresa);

  const m = marca();
  const placas = [`UL-${m}-A`, `UL-${m}-B`, `UL-${m}-C`];
  for (const placa_codigo of placas) await equipo(page, { placa_codigo, tipo: "Volquete" });
  const uno = await crearPersonaDeMina(page, "leader_mina", "88");
  const dos = await crearPersonaDeMina(page, "leader_mina2", "87");

  await entradaDelMenu(page, "Configuración").click();
  const p = panel(page);
  await expect(p).toBeVisible();
  const lider = (nombre: string) => p.getByLabel("Unidades por líder").getByText(nombre);
  const selector = (placa: string) =>
    p.getByRole("combobox", { name: `Líder a cargo de ${placa}` });

  // ── 1. Una unidad a un líder ──
  await selector(placas[0]).selectOption({ label: uno.nombre });
  await pasarConMotivo(page, "Cambio de turno", "Pasar");
  await expect(p.getByRole("status")).toContainText("Pasó 1 unidad");
  await expect(lider(uno.nombre)).toContainText("1 unidad");

  // ── 2. Varias marcadas a otro líder ──
  for (const placa of placas.slice(1)) await p.getByLabel(`Marcar ${placa}`).check();
  await p
    .getByRole("combobox", { name: "Pasar las 2 unidades marcadas a" })
    .selectOption({ label: dos.nombre });
  await pasarConMotivo(page, "Rotación de personal", "Pasar");
  await expect(p.getByRole("status")).toContainText("Pasaron 2 unidades");
  await expect(lider(dos.nombre)).toContainText("2 unidades");
  await expect(selector(placas[2])).toHaveValue(/.+/);

  // ── 3. Todo el equipo de un líder a otro ──
  await p.getByRole("button", { name: /^Pasar todo el equipo/ }).click();
  const d = page.getByRole("dialog", { name: "Pasar todo el equipo de un líder" });
  await d
    .getByRole("combobox", { name: "De qué líder" })
    .selectOption({ label: `${dos.nombre} (2)` });
  await d.getByRole("combobox", { name: "A qué líder" }).selectOption({ label: uno.nombre });
  await d.getByRole("button", { name: "Vacaciones", exact: true }).click();
  await d.getByRole("button", { name: "Pasar todo", exact: true }).click();
  await expect(p.getByRole("status")).toContainText("Pasaron 2 unidades");
  await expect(lider(uno.nombre)).toContainText("3 unidades");
  await expect(lider(dos.nombre)).toContainText("0 unidades");

  // ── 4. Historial y celular ──
  await p.getByText("Historial de cambios").click();
  const lista = p.locator("details").getByRole("listitem");
  await expect(lista.filter({ hasText: "Vacaciones" })).toHaveCount(2);
  await expect(lista.filter({ hasText: "Cambio de turno" })).toHaveCount(1);
  await expect(lista.filter({ hasText: "Rotación de personal" })).toHaveCount(2);

  await page.setViewportSize({ width: 393, height: 852 });
  await expect(p).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
});
