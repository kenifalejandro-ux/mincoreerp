/** e2e/iperc-por-tipo.spec.ts
 *
 * La pantalla de IPERC ordenada por tipo (#860): continuo (registros, qué se llena, salida del conductor), línea base y
 * específico. Cada lista trae solo los suyos, se crea desde su pestaña y se ve en claro aunque el menú sea oscuro.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

const fila = (page: Page, texto: string) => page.getByRole("row").filter({ hasText: texto });

async function llenarPeligro(page: Page) {
  await page.getByPlaceholder("Etapa/actividad").fill("Traslado");
  await page.getByPlaceholder("Peligro").fill("Vuelco");
  await page.getByPlaceholder("Riesgo").fill("Lesión");
  await page.getByPlaceholder("Medidas de control").fill("Cinturón");
  await page.getByLabel("Riesgo inicial: probabilidad").selectOption("B");
  await page.getByLabel("Riesgo inicial: severidad").selectOption("2");
  await page.getByLabel("Riesgo residual: probabilidad").selectOption("D");
  await page.getByLabel("Riesgo residual: severidad").selectOption("3");
}

test("cada tipo de IPERC tiene su lista, su botón y su resumen", async ({
  page,
  request,
}, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento"], "iperc-tipo");
  const enMenu = page.getByRole("button", { name: "IPERC" }).first();
  await entrarPorPrimeraVez(page, empresa, enMenu);
  await enMenu.click();

  const pestana = (nombre: string | RegExp) => page.getByRole("tab", { name: nombre });
  const foto = async (nombre: string) => {
    for (const [ancho, alto] of [
      [1366, 768],
      [1920, 1080],
      [393, 851],
    ]) {
      await page.setViewportSize({ width: ancho, height: alto });
      // En el celular el menú tapa la pantalla: se cierra como lo haría la persona.
      const conVentana = (await page.getByRole("dialog").count()) > 0;
      const yaCerrado = (await page.getByRole("button", { name: "Mostrar menú" }).count()) > 0;
      if (ancho < 1024 && !conVentana && !yaCerrado) {
        await page.getByRole("button", { name: "Ocultar menú" }).click();
        await page.waitForTimeout(400); // el menú se va con una animación
      }
      // Lo que se desplaza en el ERP es <main>, no la página.
      const sobra = await page.locator("main").evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(sobra, `${nombre}: desborde a ${ancho} px`).toBeLessThanOrEqual(0);
      await info.attach(`${nombre}-${ancho}`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    }
    await page.setViewportSize({ width: 1366, height: 768 });
  };

  // ── Continuo ──
  await expect(page.getByRole("heading", { name: "IPERC continuo", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Nuevo IPERC continuo" }).click();
  await expect(page.getByLabel("Tarea específica")).toHaveCount(0);
  await page.locator("#iperc-area-frente").fill("Frente del continuo");
  await llenarPeligro(page);
  await foto("1-nuevo-continuo");
  await page.getByRole("button", { name: "Registrar IPERC" }).click();
  await page
    .getByRole("dialog", { name: "IPERC registrado" })
    .getByRole("button", { name: "Cerrar" })
    .click();
  await expect(fila(page, "Frente del continuo")).toBeVisible();

  // ── Específico: su lista no trae el continuo ──
  await expect(pestana(/^IPERC específico/)).toContainText("Nuevo");
  await pestana(/^IPERC específico/).click();
  await expect(page.getByText("Todavía no hay ningún IPERC específico.")).toBeVisible();
  await page.getByRole("button", { name: "Nuevo IPERC específico" }).click();
  await page.getByLabel("Tarea específica").fill("Desatado de rocas en la rampa");
  await page.locator("#iperc-area-frente").fill("Frente del específico");
  await llenarPeligro(page);
  await page.getByRole("button", { name: "Registrar IPERC" }).click();
  await page
    .getByRole("dialog", { name: "IPERC registrado" })
    .getByRole("button", { name: "Cerrar" })
    .click();
  await expect(fila(page, "Desatado de rocas en la rampa")).toBeVisible();
  await expect(fila(page, "Frente del continuo")).toHaveCount(0);
  const descarga = page.waitForEvent("download");
  await page.getByRole("button", { name: "Resumen en PDF" }).click();
  expect((await descarga).suggestedFilename()).toMatch(/^iperc-especifico-\d{4}-/);
  await foto("2-especifico");

  // ── De vuelta en el continuo, sus tres partes ──
  await pestana("IPERC continuo").click();
  await expect(fila(page, "Frente del continuo")).toBeVisible();
  await expect(fila(page, "Frente del específico")).toHaveCount(0);
  await foto("3-registros");
  await pestana(/^Qué se llena/).click();
  await expect(page.getByText(/Todavía no hay tareas aprobadas/)).toBeVisible();
  await pestana(/^Salida del conductor/).click();
  await expect(page.getByRole("region", { name: "Equipo de protección (EPP)" })).toBeVisible();
  await foto("4-salida");

  // ── Línea base ──
  await pestana("IPERC de línea base").click();
  await page.getByRole("button", { name: "+ Nueva línea base" }).click();
  await page.getByLabel("Proceso/actividad").fill("Carguío y transporte");
  await llenarPeligro(page);
  await page.getByRole("button", { name: "Crear línea base" }).click();
  await fila(page, "Carguío y transporte").getByRole("button", { name: "Aprobar" }).click();
  await expect(fila(page, "Carguío y transporte")).toContainText("aprobado");
  await foto("5-linea-base");
  await pestana("IPERC continuo").click();
  await pestana(/^Qué se llena/).click();
  await expect(
    page.getByRole("button", { name: "Qué se muestra: Carguío y transporte" })
  ).toBeVisible();
  await foto("6-que-se-llena");

  // Se ve en claro, y el resto del ERP sigue oscuro.
  const tarjeta = page.locator(".tema-claro table").locator("xpath=../..");
  expect(await tarjeta.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(
    "rgb(255, 255, 255)"
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  const mostrar = page.getByRole("button", { name: "Mostrar menú" });
  if (await mostrar.isVisible()) await mostrar.click();
  await page.getByRole("button", { name: "Administración" }).click();
  const blanco = page.locator("main .bg-white").first();
  await expect(blanco).toHaveCSS("background-color", "rgb(25, 37, 38)");
  await info.attach("7-administracion-sigue-oscura", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
