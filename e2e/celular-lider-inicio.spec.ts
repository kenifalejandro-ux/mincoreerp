/** e2e/celular-lider-inicio.spec.ts
 *
 * Por dónde entra el líder de mina y qué puede llenar sin señal (#785), con los dos perfiles de líder:
 *  1. Entra por «Mi jornada», la primera de su menú, en el celular (393 px) y en escritorio. Al recargar dentro de
 *     Gestión de mantenimiento sigue donde estaba, y «Volver al ERP» lo deja en «Mi jornada».
 *  2. Recién entró y se queda sin señal: llena fatiga, checklist e IPERC sin haberlos abierto antes, y llegan una vez.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import {
  cuantos,
  esperarPrecarga,
  fatiga,
  iperc,
  irA,
  llenarChecklist,
  llenarFatiga,
  llenarIperc,
  personaConJornada,
  sinDesborde,
} from "./fixtures/jornadaDeMina";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

for (const [rol, ancho, alto] of [
  ["leader_mina", 393, 852],
  ["leader_mina2", 1366, 768],
] as const) {
  test(`${rol} entra por «Mi jornada», primera en su menú, a ${ancho} px @celular`, async ({
    page,
    request,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const empresa = await crearEmpresaSola(
      request,
      ["checklists", "fatiga", "iperc", "mantenimiento", "ordenes_trabajo"],
      "liderini"
    );
    await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
    const lider = await crearPersonaDeMina(page, rol, "96");
    const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider, {
      viewport: { width: ancho, height: alto },
    });
    const jornada = pagina.getByRole("heading", { name: "Tu jornada, en este orden" });
    const foto = async (nombre: string) =>
      info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
    try {
      await expect(jornada).toBeVisible({ timeout: 30_000 });
      await foto(`1-entra-${ancho}`);

      const movil = ancho < 1024;
      if (movil) await pagina.getByRole("button", { name: "Mostrar menú" }).click();
      const menu = pagina.locator("[data-menu-lateral] nav").getByRole("button");
      await expect(menu.first()).toHaveText("Mi jornada");
      await foto(`2-menu-${ancho}`);

      // Dentro del ecosistema, recargar no lo saca de lo que estaba viendo.
      await menu.filter({ hasText: /^Gestión de mantenimiento/ }).click();
      await menu.filter({ hasText: /^Centro de mantenimiento$/ }).click();
      await expect(pagina).toHaveURL(/\/mantenimiento/, { timeout: 20_000 });
      await pagina.reload();
      const volver = pagina.getByRole("button", { name: "Volver al ERP" });
      await expect(volver).toBeAttached({ timeout: 30_000 });
      await expect(pagina).toHaveURL(/\/mantenimiento/);
      await expect(jornada).toHaveCount(0);

      if (movil) await pagina.getByRole("button", { name: "Abrir el menú" }).click();
      await volver.click();
      await expect(jornada).toBeVisible({ timeout: 20_000 });
    } finally {
      await contexto.close();
    }
  });
}

for (const rol of ["leader_mina", "leader_mina2"] as const) {
  test(`${rol}: sin haber abierto nada antes, llena su jornada sin señal y llega una sola vez @celular`, async ({
    page,
    request,
    browser,
    browserName,
  }, info) => {
    // El WebKit de las pruebas corre sin service worker (ver playwright.config.ts), y aquí se prueba lo que él guarda.
    test.skip(browserName === "webkit", "sin service worker no hay formatos ni tareas guardados");
    test.setTimeout(300_000);
    const { contexto, pagina } = await personaConJornada(page, request, browser, rol);
    const foto = async (nombre: string) =>
      info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
    try {
      await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
      await esperarPrecarga(pagina);

      await contexto.setOffline(true);
      await llenarFatiga(pagina);
      await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
      await llenarChecklist(pagina, "Bien");
      await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toContainText(
        "Falta enviar"
      );
      await sinDesborde(pagina);
      await foto("3-jornada-sin-senal");

      await irA(pagina, "IPERC");
      await llenarIperc(pagina);
      await iperc(pagina).getByRole("button", { name: "Terminar" }).click();
      await expect(pagina.getByText("Falta enviar", { exact: true })).toBeVisible();
      await sinDesborde(pagina);
      await foto("4-iperc-sin-senal");

      await contexto.setOffline(false);
      for (const ruta of ["fatiga", "checklists", "iperc"]) {
        await expect.poll(() => cuantos(pagina, ruta), { timeout: 120_000 }).toBe(1);
      }
      await expect(pagina.getByText("Falta enviar", { exact: true })).toHaveCount(0, {
        timeout: 60_000,
      });
      for (const ruta of ["fatiga", "checklists", "iperc"]) {
        expect(await cuantos(pagina, ruta), ruta).toBe(1);
      }
    } finally {
      await contexto.close();
    }
  });
}
