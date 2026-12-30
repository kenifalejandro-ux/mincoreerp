/** e2e/iperc-reglas-salida.spec.ts
 *
 * «Salida del conductor» (#817): el administrador decide que sin casco no se sale; el conductor, que ya tenía el celular
 * abierto, lo lee así al enviar su IPERC. La pantalla muestra lo fijo sin poder cambiarlo y entra en 393 px.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };

const sinDesborde = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBeLessThanOrEqual(0);

test("el administrador cambia cuándo se sale y el conductor lo ve al firmar @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento", "firmas"], "ipreglas");
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const base = await page.request.post("/api/erp/iperc/lineas-base", {
    data: {
      proceso_actividad: "Carguío y transporte",
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "Carguío",
          peligro: "Caída de rocas",
          riesgo: "Golpe",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Casco y distancia",
        },
      ],
    },
  });
  expect(base.status(), await base.text()).toBe(201);
  const { id } = (await base.json()) as { id: number };
  const aprobada = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(aprobada.status(), await aprobada.text()).toBe(200);

  // El conductor entra ANTES del cambio y se queda en su IPERC: se tiene que enterar sin recargar.
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "76");
  const vc = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const c = vc.pagina;
  try {
    const mostrar = c.getByRole("button", { name: "Mostrar menú" });
    await mostrar.click({ timeout: 30_000 });
    await c.getByRole("navigation").getByRole("button", { name: "IPERC" }).click();
    await expect(c.getByRole("button", { name: "Llenar IPERC" })).toBeVisible();

    await page.getByRole("button", { name: "IPERC" }).first().click();
    const pestana = page.getByRole("button", { name: /^Salida del conductor/ });
    await expect(pestana).toContainText("Nuevo");
    await pestana.click();
    const epp = page.getByRole("region", { name: "Equipo de protección (EPP)" });
    const casco = epp.getByRole("combobox", { name: "Equipo de protección (EPP): Casco" });
    await expect(casco).toHaveValue("sale");
    // Lo fijo se ve y no se puede elegir.
    const residual = page.getByRole("region", { name: "Riesgo residual de la tarea" });
    await expect(residual.getByRole("combobox")).toHaveCount(1);
    await expect(residual).toContainText("No sale");

    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    await expect(guardar).toBeDisabled();
    await casco.selectOption("no_sale");
    await expect(epp).toContainText("Cambiado");
    await guardar.click();
    await expect(page.getByRole("status")).toHaveText("Reglas guardadas.");

    // Quedan guardadas: al salir y volver están.
    await page.getByRole("button", { name: "Líneas Base" }).click();
    await pestana.click();
    await expect(casco).toHaveValue("no_sale");
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.screenshot({ path: "test-results/reglas-salida-escritorio.png" });
    await guardar.scrollIntoViewIfNeeded();
    await page.screenshot({ path: "test-results/reglas-salida-final.png" });
    await info.attach("1-reglas-escritorio", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    // El conductor llena sin marcar el casco.
    await c.getByRole("button", { name: "Llenar IPERC" }).click();
    const d = c.getByRole("dialog", { name: "IPERC continuo" });
    const seguir = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
    await d.getByRole("button", { name: /Carguío y transporte/ }).click();
    await seguir();
    await d.getByLabel("Lugar", { exact: true }).fill("Cantera Norte");
    await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
    await d
      .getByRole("group", { name: "¿Requiere PETAR?" })
      .getByRole("button", { name: "No" })
      .click();
    await seguir();
    await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
    await seguir();
    await expect(d.getByRole("heading", { name: "Riesgos críticos" })).toBeVisible();
    await seguir();
    const suEpp = d.getByRole("region", { name: "Verificación del EPP" });
    await suEpp.getByRole("button", { name: "Guantes" }).click();
    await seguir();
    for (const bloque of ["Orden y limpieza", "Herramientas y equipos"]) {
      await expect(d.getByRole("heading", { name: bloque })).toBeVisible();
      for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
      await seguir();
    }
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    const cartel = d.getByRole("status").filter({ hasText: "No empieces la tarea" });
    await expect(cartel).toBeVisible({ timeout: 20_000 });
    await expect(cartel).toContainText("Sin EPP: Casco");
    await info.attach("2-conductor-no-sale", {
      body: await c.screenshot(),
      contentType: "image/png",
    });

    // En escritorio el menú está abierto; se cierra antes de achicar, como lo tendría un teléfono.
    await page.getByRole("button", { name: "Ocultar menú" }).click();
    await page.setViewportSize(VIEWPORT);
    await sinDesborde(page);
    await page.screenshot({ path: "test-results/reglas-salida-393.png", animations: "disabled" });
  } finally {
    await vc.contexto.close();
  }
});
