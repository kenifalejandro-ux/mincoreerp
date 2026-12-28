/** e2e/iperc-aprobacion-por-perfil.spec.ts
 *
 * Aprobar el IPERC por perfil (#728), por pantalla:
 *  1. El líder entra al módulo IPERC, ve solo el de su unidad, aprueba y no tiene «Nuevo IPERC».
 *  2. El supervisor SSOMA ve todos y aprueba; el que él no redactó, sí.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { entrarEnVentanaAparte, crearPersonaDeMina } from "./fixtures/personasMina";
import { equipo, marca } from "./fixtures/preventivo";

async function crearIperc(page: Page, area: string, equipoId: number) {
  const r = await page.request.post("/api/erp/iperc", {
    data: {
      area_frente: area,
      equipo_id: equipoId,
      items: [
        {
          etapa_actividad: "Traslado",
          peligro: "Vuelco",
          riesgo: "Lesión",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Cinturón",
        },
      ],
    },
  });
  expect(r.status(), await r.text()).toBe(201);
}

const fila = (page: Page, texto: string) => page.getByRole("row").filter({ hasText: texto });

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

/** «Aprobar» abre «Aprobar y firmar»: se firma (si la empresa tiene firmas), se puede escribir y se aprueba. */
async function aprobarFirmando(page: Page, texto: string, observacion?: string) {
  await fila(page, texto).getByRole("button", { name: "Aprobar" }).click();
  const d = page.getByRole("dialog", { name: "Aprobar y firmar el IPERC" });
  await expect(d).toBeVisible();
  if (observacion) await d.getByLabel(/Observación o recomendación/).fill(observacion);
  await dibujarFirma(page);
  await d.getByRole("button", { name: "Guardar firma dibujada" }).click();
  await expect(d.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
  await d.getByRole("button", { name: /Aprobar$/ }).click();
  await expect(d).toHaveCount(0, { timeout: 20_000 });
}

test("el líder aprueba el IPERC de su unidad y el supervisor SSOMA aprueba cualquiera", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(
    request,
    ["iperc", "mantenimiento", "firmas"],
    "iperc-aprueba"
  );
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());

  const m = marca();
  const suya = await equipo(page, { placa_codigo: `IP-${m}-A`, tipo: "Volquete" });
  const ajena = await equipo(page, { placa_codigo: `IP-${m}-B`, tipo: "Volquete" });
  await crearIperc(page, `Frente suyo ${m}`, suya);
  await crearIperc(page, `Frente ajeno ${m}`, ajena);

  const lider = await crearPersonaDeMina(page, "leader_mina", "91");
  const usuarios = await page.request.get("/api/erp/usuarios");
  const id = ((await usuarios.json()).data as { id: string; dni: string }[]).find(
    (u) => u.dni === lider.dni
  )!.id;
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${id}/alcance`, {
    data: { reglas: [{ tipo: "unidad", id: suya }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);
  const ssoma = await crearPersonaDeMina(page, "supervisor_ssoma", "90");

  // ── 1. El líder ──
  const a = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider);
  try {
    await a.pagina.getByRole("button", { name: "IPERC" }).first().click();
    // El líder entra a su llenado (#771); aprobar el de su gente está en «Por aprobar».
    await a.pagina.getByRole("tab", { name: "Por aprobar" }).click();
    await expect(fila(a.pagina, `Frente suyo ${m}`)).toBeVisible({ timeout: 20_000 });
    await expect(fila(a.pagina, `Frente ajeno ${m}`)).toHaveCount(0);
    await expect(a.pagina.getByRole("button", { name: "Nuevo IPERC" })).toHaveCount(0);
    await aprobarFirmando(a.pagina, `Frente suyo ${m}`, "Revisar el talud antes de iniciar");
    await expect(fila(a.pagina, `Frente suyo ${m}`).getByText("aprobado")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      fila(a.pagina, `Frente suyo ${m}`).getByRole("button", { name: "Aprobar" })
    ).toHaveCount(0);
    // Cada IPERC se ve en una vista previa desde su fila y de ahí se baja en PDF (#756, #771).
    await fila(a.pagina, `Frente suyo ${m}`)
      .getByRole("button", { name: /Ver el PDF/ })
      .click();
    const vista = a.pagina.getByRole("dialog", { name: /Vista previa: IPERC/ });
    await expect(vista.locator("canvas")).toHaveCount(2, { timeout: 30_000 });
    const delIperc = a.pagina.waitForEvent("download");
    await vista.getByRole("button", { name: "Descargar PDF" }).click();
    expect((await delIperc).suggestedFilename()).toMatch(/^iperc-\d+\.pdf$/);
    await vista.getByRole("button", { name: "Cerrar la vista previa" }).click();
    await expect(vista).toHaveCount(0);
  } finally {
    await a.contexto.close();
  }

  // ── 2. El supervisor SSOMA ──
  const b = await entrarEnVentanaAparte(browser, empresa.tenantSlug, ssoma);
  try {
    await b.pagina.getByRole("button", { name: "IPERC" }).first().click();
    await expect(fila(b.pagina, `Frente suyo ${m}`)).toBeVisible({ timeout: 20_000 });
    await expect(fila(b.pagina, `Frente ajeno ${m}`)).toBeVisible();
    await expect(b.pagina.getByRole("button", { name: "Nuevo IPERC" })).toHaveCount(0);
    await aprobarFirmando(b.pagina, `Frente ajeno ${m}`);
    await expect(fila(b.pagina, `Frente ajeno ${m}`).getByText("aprobado")).toBeVisible({
      timeout: 20_000,
    });
    // El botón del resumen queda a la misma altura que las fechas.
    const cajaDeFecha = await b.pagina.getByLabel("Resumen hasta").boundingBox();
    const cajaDelBoton = await b.pagina
      .getByRole("button", { name: "Resumen en PDF" })
      .boundingBox();
    expect(Math.abs(cajaDelBoton!.y - cajaDeFecha!.y)).toBeLessThanOrEqual(1);
    // SSOMA baja el resumen del día (#756).
    const delDia = b.pagina.waitForEvent("download");
    await b.pagina.getByRole("button", { name: "Resumen en PDF" }).click();
    expect((await delDia).suggestedFilename()).toMatch(/^iperc-\d{4}-\d{2}-\d{2}-/);
  } finally {
    await b.contexto.close();
  }
});

test("al terminar el llenado del IPERC aparece su resumen con el PDF para descargar", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento"], "iperc-resumen");
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const m = marca();
  await page.getByRole("button", { name: "IPERC" }).first().click();
  await page.getByRole("button", { name: "Nuevo IPERC" }).click();
  await page.locator("#iperc-area-frente").fill(`Frente resumen ${m}`);
  await page.getByPlaceholder("Etapa/actividad").fill("Traslado");
  await page.getByPlaceholder("Peligro").fill("Vuelco");
  await page.getByPlaceholder("Riesgo").fill("Lesión");
  await page.getByPlaceholder("Medidas de control").fill("Cinturón");
  // La evaluación del formato de la mina (5×5): inicial B-2 y residual D-3.
  await page.getByLabel("Riesgo inicial: probabilidad").selectOption("B");
  await page.getByLabel("Riesgo inicial: severidad").selectOption("2");
  await page.getByLabel("Riesgo residual: probabilidad").selectOption("D");
  await page.getByLabel("Riesgo residual: severidad").selectOption("3");
  await page.getByRole("button", { name: "Registrar IPERC" }).click();

  const resumen = page.getByRole("dialog", { name: "IPERC registrado" });
  await expect(resumen).toContainText(`Frente resumen ${m}`, { timeout: 20_000 });
  const descarga = page.waitForEvent("download");
  await resumen.getByRole("button", { name: "Descargar resumen en PDF" }).click();
  expect((await descarga).suggestedFilename()).toMatch(/^iperc-\d+\.pdf$/);
  await resumen.getByRole("button", { name: "Cerrar" }).click();
  await expect(resumen).toHaveCount(0);
  await expect(fila(page, `Frente resumen ${m}`)).toBeVisible();
});
