/** e2e/fatiga-lider-ssoma.spec.ts
 *
 * La fatiga del conductor la revisa su líder y la del líder la revisa SSOMA (#749), en una empresa con Mantenimiento,
 * Checklists, Fatiga y Firmas:
 *  1. El líder, en «Mi jornada» → «Por confirmar» (393 px), ve que su conductor no conduce hoy y firma la revisión de su fatiga.
 *  2. SSOMA ve el aviso en el Centro, abre «Fatiga», filtra lo pendiente de su revisión y firma la del líder.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { entradaDelMenu, menu } from "./fixtures/preventivo";

const SANO = [
  { respuesta: "si" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
];
/** El test con «tengo sueño ahora» (pregunta 2): no conduce hoy. */
const CON_SUENO = SANO.map((r, i) => (i === 1 ? { respuesta: "si" } : r));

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

test("el líder revisa la fatiga de su conductor y SSOMA la del líder", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "checklists", "fatiga", "firmas"],
    "fat-lider"
  );
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "81");
  const lider = await crearPersonaDeMina(page, "leader_mina", "82");
  const ssoma = await crearPersonaDeMina(page, "supervisor_ssoma", "83");
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
    data: { reglas: [{ tipo: "persona", id: conductor.id }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);

  const llenar = async (p: Page, respuestas: object[], activo: string) => {
    const r = await p.request.post("/api/erp/fatiga", {
      data: { licencia: "A-IIb", activo_texto: activo, respuestas },
    });
    expect(r.status(), await r.text()).toBe(201);
  };

  // El conductor y el líder llenan su test de hoy.
  const deConductor = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor);
  await llenar(deConductor.pagina, CON_SUENO, "Volquete V-1");
  await deConductor.contexto.close();

  const deLider = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider, {
    viewport: { width: 393, height: 852 },
  });
  try {
    await llenar(deLider.pagina, SANO, "Camioneta C-1");

    // ── 1. El líder ve la alerta de su conductor y firma su revisión ──
    const p = deLider.pagina;
    await p.goto("/");
    const aviso = p.getByRole("button", { name: "Por confirmar de tu equipo" });
    await expect(aviso).toContainText(`${conductor.nombre} no conduce hoy`, { timeout: 30_000 });
    // Lo suyo no aparece como pendiente de su firma: lo revisa SSOMA.
    await expect(aviso).toContainText("1 registro por confirmar");
    await aviso.click();
    const equipo = p.getByRole("dialog", { name: "Por confirmar", exact: true });
    const firmarla = equipo.getByRole("button", { name: /^Firmar la fatiga de/ });
    await expect(firmarla).toHaveCount(1);
    await firmarla.click();
    await dibujarFirma(p);
    await equipo.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(firmarla).toHaveCount(0, { timeout: 20_000 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  } finally {
    await deLider.contexto.close();
  }

  // ── 2. SSOMA ve el aviso, abre Fatiga y revisa la del líder ──
  const deSsoma = await entrarEnVentanaAparte(browser, empresa.tenantSlug, ssoma);
  try {
    const s = deSsoma.pagina;
    await s
      .getByRole("button", { name: /^Gestión de mantenimiento/ })
      .first()
      .click();
    if (!(await menu(s).isVisible())) {
      await s.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
    }
    await expect(menu(s)).toBeVisible({ timeout: 20_000 });
    // En el Centro de SSOMA: una tarjeta con quién no conduce hoy, y lleva a la lista filtrada.
    const tarjeta = s.getByRole("button", { name: /Sin conducir hoy/ });
    await expect(tarjeta).toBeVisible({ timeout: 20_000 });
    await expect(tarjeta).toContainText("1");

    await entradaDelMenu(s, "Fatiga").click();
    await expect(s.getByRole("heading", { name: "Fatiga y somnolencia", level: 1 })).toBeVisible();
    const pendientes = s.getByRole("button", { name: "Pendientes de mi revisión" });
    await pendientes.click();
    await expect(pendientes).toHaveAttribute("aria-pressed", "true");
    // La del conductor ya la revisó su líder; queda la del líder.
    const filas = s.getByRole("row").filter({ hasText: "Pendiente de SSOMA" });
    await expect(filas).toHaveCount(1, { timeout: 20_000 });
    await expect(filas).toContainText(lider.nombre);
    await filas.getByRole("button", { name: /^Ver la fatiga/ }).click();

    const firmas = s.getByRole("region", { name: "Firmas de la fatiga" });
    await expect(firmas).toContainText("Pendiente de SSOMA", { timeout: 20_000 });
    await dibujarFirma(s);
    await firmas.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(firmas).toContainText(`Revisó ${ssoma.nombre}`, { timeout: 20_000 });

    // SSOMA baja el PDF del test y el resumen del día (#750).
    const delTest = s.waitForEvent("download");
    await s.getByRole("button", { name: "Descargar PDF" }).click();
    expect((await delTest).suggestedFilename()).toMatch(/^fatiga-\d+\.pdf$/);
    await s.keyboard.press("Escape");
    const delDia = s.waitForEvent("download");
    await s.getByRole("button", { name: "Resumen en PDF" }).click();
    expect((await delDia).suggestedFilename()).toMatch(
      /^fatiga-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.pdf$/
    );
  } finally {
    await deSsoma.contexto.close();
  }
});
