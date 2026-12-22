/** e2e/ssoma-visto-bueno-checklist-lider.spec.ts
 *
 * El visto bueno de SSOMA al checklist de un líder (#739), por pantalla:
 *  1. El líder llena su checklist y en «Mi jornada» ve «Pendiente de SSOMA» (a 393 px, sin desborde).
 *  2. SSOMA entra a Checklists, abre «Pendientes de mi firma», abre el checklist del líder y lo firma.
 *  3. El checklist sale de los pendientes y queda con el visto bueno de SSOMA.
 *  4. El líder lo ve en «Mi jornada»: «Visto bueno de SSOMA».
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { entradaDelMenu, menu } from "./fixtures/preventivo";

async function dibujarFirma(page: Page) {
  const lienzo = page.locator("canvas#firma-dibujada");
  await lienzo.scrollIntoViewIfNeeded();
  const caja = await lienzo.boundingBox();
  if (!caja) throw new Error("No se ve el área de la firma");
  await page.mouse.move(caja.x + caja.width * 0.2, caja.y + caja.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(caja.x + caja.width * 0.5, caja.y + caja.height * 0.2, { steps: 6 });
  await page.mouse.move(caja.x + caja.width * 0.8, caja.y + caja.height * 0.7, { steps: 6 });
  await page.mouse.up();
}

test("SSOMA firma el checklist de un líder y el líder ve su visto bueno", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "checklists", "firmas", "ordenes_trabajo"],
    "vb-ssoma"
  );
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: false }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const plantillaId = (await formato.json()).id as number;

  const lider = await crearPersonaDeMina(page, "leader_mina", "91");
  const ssomaPersona = await crearPersonaDeMina(page, "supervisor_ssoma", "90");
  const activo = `Camioneta VB-${Date.now().toString(36).toUpperCase()}`;

  // ── 1. El líder llena su checklist y ve «Pendiente de SSOMA» ──
  const delLider = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider, {
    viewport: { width: 393, height: 852 },
  });
  try {
    const llenado = await delLider.pagina.request.post("/api/erp/checklists", {
      data: {
        plantilla_id: plantillaId,
        activo_texto: activo,
        items: [{ descripcion: "Frenos", estado: "bien" }],
      },
    });
    expect(llenado.status(), await llenado.text()).toBe(201);
    const id = (await llenado.json()).id as number;

    // El líder abre directo en «Mi jornada»: recargar la lee de nuevo.
    const enJornada = async () => {
      await delLider.pagina.goto("/");
      await expect(delLider.pagina.getByRole("heading", { name: /^Hola, Persona/ })).toBeVisible({
        timeout: 30_000,
      });
    };

    await enJornada();
    await expect(delLider.pagina.getByText("Pendiente de SSOMA")).toBeVisible({ timeout: 30_000 });
    expect(
      await delLider.pagina.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(393);

    // ── 2. SSOMA lo firma desde «Pendientes de mi firma» ──
    const deSsoma = await entrarEnVentanaAparte(browser, empresa.tenantSlug, ssomaPersona);
    try {
      const p = deSsoma.pagina;
      await p
        .getByRole("button", { name: /^Gestión de mantenimiento/ })
        .first()
        .click();
      if (!(await menu(p).isVisible())) {
        await p.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
      }
      await expect(menu(p)).toBeVisible({ timeout: 20_000 });
      await entradaDelMenu(p, "Checklists").click();

      const filtro = p.getByRole("button", { name: /^Pendientes de mi firma/ });
      await expect(filtro).toBeVisible({ timeout: 20_000 });
      await filtro.click();
      await expect(filtro).toHaveAttribute("aria-pressed", "true");
      await p.getByRole("button", { name: `Ver el checklist ${id}` }).click();

      const seccion = p.getByRole("region", { name: "Visto bueno de SSOMA" });
      await expect(seccion).toContainText("Pendiente de SSOMA", { timeout: 20_000 });
      await expect(seccion).toContainText("no frena la salida");
      await dibujarFirma(p);
      await seccion.getByRole("button", { name: "Guardar firma dibujada" }).click();

      // ── 3. Sale de los pendientes y queda con el visto bueno ──
      await expect(seccion).toContainText(`Visto bueno de SSOMA: ${ssomaPersona.nombre}`, {
        timeout: 20_000,
      });
    } finally {
      await deSsoma.contexto.close();
    }

    // ── 4. El líder lo ve ──
    await enJornada();
    await expect(
      delLider.pagina.getByText(`Visto bueno de SSOMA: ${ssomaPersona.nombre}`)
    ).toBeVisible({ timeout: 30_000 });
    await expect(delLider.pagina.getByText("Pendiente de SSOMA")).toHaveCount(0);
  } finally {
    await delLider.contexto.close();
  }
});
