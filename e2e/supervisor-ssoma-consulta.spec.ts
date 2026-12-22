/** e2e/supervisor-ssoma-consulta.spec.ts
 *
 * El supervisor SSOMA (#736) abre el ecosistema de Mantenimiento y ve el proceso de seguridad en consulta:
 * Checklists, Órdenes de trabajo e IPERC, además de su Centro y sus Indicadores. No ve Equipos ni Preventivo, y
 * ninguna de esas pantallas le pide algo que el servidor le niegue.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { entradaDelMenu, menu } from "./fixtures/preventivo";

test("el supervisor SSOMA ve en consulta checklists, órdenes e IPERC dentro de Mantenimiento", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "checklists", "ordenes_trabajo", "iperc"],
    "ssoma"
  );
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  const ssoma = await crearPersonaDeMina(page, "supervisor_ssoma", "92");

  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, ssoma);
  try {
    // Ninguna petición de las pantallas que abre puede terminar en 403 o error del servidor.
    const rechazadas: string[] = [];
    pagina.on("response", (r) => {
      if (r.url().includes("/api/erp/") && [403, 500].includes(r.status())) {
        rechazadas.push(`${r.status()} ${r.url()}`);
      }
    });

    await pagina
      .getByRole("button", { name: /^Gestión de mantenimiento/ })
      .first()
      .click();
    if (!(await menu(pagina).isVisible())) {
      await pagina.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
    }
    await expect(menu(pagina)).toBeVisible({ timeout: 20_000 });

    // Lo que ve en el menú.
    for (const entrada of [
      "Centro de mantenimiento",
      "Checklists",
      "Órdenes de trabajo",
      "Indicadores",
      "Seguridad · IPERC",
    ]) {
      await expect(entradaDelMenu(pagina, entrada), entrada).toBeVisible();
    }
    // Lo que no es de su área.
    for (const fuera of ["Equipos", "Mantenimiento preventivo", "Almacén"]) {
      await expect(entradaDelMenu(pagina, fuera), fuera).toHaveCount(0);
    }

    // Abre cada pantalla: carga sin error y sin botones de escribir.
    await entradaDelMenu(pagina, "Checklists").click();
    await expect(pagina.getByText(/algo salió mal|error inesperado/i)).toHaveCount(0);
    await entradaDelMenu(pagina, "Órdenes de trabajo").click();
    await expect(pagina.getByRole("heading", { name: /Órdenes de trabajo/ }).first()).toBeVisible();
    await expect(pagina.getByRole("button", { name: /^Nueva orden/ })).toHaveCount(0);
    await entradaDelMenu(pagina, "Seguridad · IPERC").click();
    await expect(pagina.getByText(/algo salió mal|error inesperado/i)).toHaveCount(0);
    await entradaDelMenu(pagina, "Indicadores").click();
    await expect(pagina.getByText(/algo salió mal|error inesperado/i)).toHaveCount(0);

    // Una dirección de una sección que no es suya lo devuelve al Centro.
    await pagina.goto("/mantenimiento/equipos");
    await expect(menu(pagina)).toBeVisible({ timeout: 20_000 });
    await expect(entradaDelMenu(pagina, "Equipos")).toHaveCount(0);

    expect(rechazadas, rechazadas.join("\n")).toEqual([]);
  } finally {
    await contexto.close();
  }
});
