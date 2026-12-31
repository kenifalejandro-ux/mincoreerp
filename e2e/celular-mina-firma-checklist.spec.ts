/** e2e/celular-mina-firma-checklist.spec.ts
 *
 * La firma del checklist en el celular del conductor de mina (393 px), en una empresa con Checklists y Firmas:
 *  1. Con señal: al enviar, el mismo paso «enviado» deja firmar (firma dibujada); queda guardada y «Mi jornada»
 *     ya lo muestra firmado, sin volver a ofrecer «Firmar».
 *  2. Sin señal: no se ofrece firmar y avisa que se hace después; con señal, se firma desde «Mi jornada».
 * Sin el módulo Firmas no se ve nada de esto: lo comprueba celular-mina-checklist-por-pasos.spec.ts.
 */
import { randomBytes } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { abrirChecklist, checklist, llenarDatos, responder } from "./fixtures/checklistPorPasos";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const marca = () => randomBytes(2).toString("hex").toUpperCase();

async function conductorConFirmas(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Parameters<typeof entrarEnVentanaAparte>[0]
) {
  const empresa = await crearEmpresaSola(request, ["checklists", "firmas"], "firma");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Checklists" }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "95");
  return entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, { viewport: VIEWPORT });
}

/** Dibuja un trazo en el área de la firma. */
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

test("con señal el conductor firma su checklist al enviarlo y «Mi jornada» lo muestra firmado @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorConFirmas(page, request, browser);
  try {
    await abrirChecklist(pagina);
    await llenarDatos(pagina, `Volquete ${marca()}`);
    await responder(pagina, "Frenos", "Bien");
    const f = checklist(pagina);
    await f.getByRole("button", { name: "Revisar" }).click();
    await f.getByRole("button", { name: "Enviar checklist" }).click();
    await expect(f.getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
      timeout: 20_000,
    });

    await dibujarFirma(pagina);
    await f.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(f.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );

    await f.getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText(/^Lo firmaste a las/)).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByRole("button", { name: "Firmar", exact: true })).toHaveCount(0);
    await info.attach("checklist-firmado", {
      body: await pagina.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contexto.close();
  }
});

test("sin señal no se ofrece firmar y se firma después desde «Mi jornada»", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorConFirmas(page, request, browser);
  try {
    await abrirChecklist(pagina);
    await llenarDatos(pagina, `Volquete ${marca()}`);
    await responder(pagina, "Frenos", "Bien");
    const f = checklist(pagina);
    await f.getByRole("button", { name: "Revisar" }).click();

    await contexto.setOffline(true);
    await f.getByRole("button", { name: "Enviar checklist" }).click();
    await expect(f.getByRole("heading", { name: "Guardado en tu teléfono" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      f.getByText(/La firma se hace cuando haya señal, desde «Mi jornada»/)
    ).toBeVisible();
    await expect(pagina.locator("canvas#firma-dibujada")).toHaveCount(0);

    await contexto.setOffline(false);
    await f.getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 60_000 });

    await pagina.getByRole("button", { name: "Firmar", exact: true }).click();
    await dibujarFirma(pagina);
    await pagina.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(pagina.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    await pagina.getByRole("button", { name: "Ocultar la firma" }).click();
    await expect(pagina.getByText(/^Lo firmaste a las/)).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByRole("button", { name: "Firmar", exact: true })).toHaveCount(0);
  } finally {
    await contexto.close();
  }
});
