/** e2e/lider-fatiga-del-equipo.spec.ts
 *
 * La fatiga del equipo del líder en Gestión de mantenimiento (#776), por pantalla:
 *  1. El líder entra a «Fatiga» (con «Nuevo») y ve arriba la alerta de quien no conduce hoy, solo de su gente.
 *  2. Una fatiga que llega con la pantalla abierta aparece sin recargar.
 *  3. Firma la revisión desde la lista y sale de sus pendientes.
 *  4. Filtra por persona, baja el PDF y a 393 px la página no se desborda.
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

/** Las respuestas del test; la pregunta 2 en «Sí» deja a la persona sin conducir. */
const respuestas = (noConduce: boolean) =>
  ["si", noConduce ? "si" : "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({
    respuesta,
    detalle: "Prueba",
  }));

test("el líder ve la fatiga de su equipo, sus alertas y firma la revisión", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "checklists", "fatiga", "firmas"],
    "lider-fat"
  );
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  const lider = await crearPersonaDeMina(page, "leader_mina", "93");
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "92");
  const otro = await crearPersonaDeMina(page, "conductor_mina", "95");
  const ajeno = await crearPersonaDeMina(page, "conductor_mina", "94");
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
    data: {
      reglas: [
        { tipo: "persona", id: conductor.id },
        { tipo: "persona", id: otro.id },
      ],
    },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);

  const ventanas = await Promise.all(
    [conductor, otro, ajeno, lider].map((persona) =>
      entrarEnVentanaAparte(browser, empresa.tenantSlug, persona)
    )
  );
  const [delConductor, delOtro, delAjeno, delLider] = ventanas;
  try {
    const llenar = async (quien: typeof delLider, noConduce: boolean) => {
      const r = await quien.pagina.request.post("/api/erp/fatiga", {
        data: { licencia: "A-IIb", respuestas: respuestas(noConduce) },
      });
      expect(r.status(), await r.text()).toBe(201);
      return (await r.json()).id as number;
    };
    const mala = await llenar(delConductor, true);
    const fueraDelEquipo = await llenar(delAjeno, true);

    // ── 1. La entrada y la alerta ──
    const p = delLider.pagina;
    await p
      .getByRole("button", { name: /^Gestión de mantenimiento/ })
      .first()
      .click();
    if (!(await menu(p).isVisible())) {
      await p.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
    }
    await expect(menu(p)).toBeVisible({ timeout: 20_000 });
    await expect(entradaDelMenu(p, "Fatiga")).toContainText("Nuevo");
    await entradaDelMenu(p, "Fatiga").click();

    const ver = (id: number) => p.getByRole("button", { name: `Ver la fatiga ${id}` });
    const alertas = p.getByRole("region", { name: "Alertas de hoy" });
    await expect(ver(mala)).toBeVisible({ timeout: 20_000 });
    await expect(ver(fueraDelEquipo)).toHaveCount(0);
    await expect(alertas.getByRole("alert")).toHaveCount(1);
    await expect(alertas).toContainText(conductor.nombre);

    // ── 2. En vivo ──
    const sana = await llenar(delOtro, false);
    await expect(ver(sana)).toBeVisible({ timeout: 20_000 });
    await expect(alertas.getByRole("alert")).toHaveCount(1);
    await p.screenshot({ path: test.info().outputPath("lider-fatiga-escritorio.png") });

    // ── 3. Firmar desde la lista ──
    const pendientes = p.getByRole("button", { name: "Pendientes de mi firma" });
    await pendientes.click();
    await p.getByRole("button", { name: `Firmar la fatiga de ${conductor.nombre}` }).click();
    const firmas = p.getByRole("region", { name: "Firmas de la fatiga" });
    await expect(firmas).toContainText("Pendiente del líder", { timeout: 20_000 });
    await dibujarFirma(p);
    await firmas.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(firmas).toContainText("Revisó Persona", { timeout: 20_000 });
    await p
      .getByRole("dialog", { name: "Detalle de la fatiga" })
      .getByRole("button", { name: /^Cerrar/ })
      .first()
      .click();
    await expect(ver(mala)).toHaveCount(0);
    await expect(ver(sana)).toBeVisible();
    await pendientes.click();

    // ── 4. Persona, PDF y ancho de celular ──
    await p.getByLabel("Persona", { exact: true }).selectOption({ label: conductor.nombre });
    await expect(ver(sana)).toHaveCount(0);
    await expect(ver(mala)).toBeVisible();
    const descarga = p.waitForEvent("download");
    await p.getByRole("button", { name: "Resumen de hoy en PDF" }).click();
    expect((await descarga).suggestedFilename()).toContain("fatiga-");

    await p.setViewportSize({ width: 393, height: 852 });
    await p.reload();
    await expect(ver(mala)).toBeVisible({ timeout: 30_000 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
    await p.screenshot({ path: test.info().outputPath("lider-fatiga-393.png") });
  } finally {
    for (const v of ventanas) await v.contexto.close();
  }
});
