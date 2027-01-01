/** e2e/lider-firma-checklist.spec.ts
 *
 * La firma del líder de mina en el checklist de su conductor, desde la laptop:
 *  1. «Pendientes de mi firma» trae solo los de su conductor; firma uno sin fallas y sale de la lista sin recargar.
 *  2. Uno con una falla menor se firma al decidir la salida, en la misma ventana.
 *  3. SSOMA ve quién firmó y no tiene dónde firmar por él.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { firmar } from "./fixtures/jornadaDeMina";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { entradaDelMenu, menu } from "./fixtures/preventivo";

const EN_VIVO = { timeout: 20_000 };
const LAPTOP = { width: 1366, height: 768 };

/** Abre Gestión de mantenimiento → Checklists. */
async function abrirChecklists(p: Page) {
  await p
    .getByRole("button", { name: /^Gestión de mantenimiento/ })
    .first()
    .click();
  if (!(await menu(p).isVisible())) {
    await p.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
  }
  await expect(menu(p)).toBeVisible(EN_VIVO);
  await entradaDelMenu(p, "Checklists").click();
}

test("el líder firma los checklists de su conductor desde la laptop y SSOMA lo ve", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "checklists", "firmas"],
    "lider-firma"
  );
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Luces", critica: false }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const plantillaId = (await formato.json()).id as number;

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "71");
  const ajeno = await crearPersonaDeMina(page, "conductor_mina", "72");
  const lider = await crearPersonaDeMina(page, "leader_mina2", "73");
  const ssoma = await crearPersonaDeMina(page, "supervisor_ssoma", "74");
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
    data: { reglas: [{ tipo: "persona", id: conductor.id }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);

  const abrir = (persona: typeof lider) =>
    entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, { viewport: LAPTOP });
  const [vc, va, vl, vs] = [
    await abrir(conductor),
    await abrir(ajeno),
    await abrir(lider),
    await abrir(ssoma),
  ];
  try {
    const llenar = async (quien: typeof vc, activo: string, estado: "bien" | "malo") => {
      const r = await quien.pagina.request.post("/api/erp/checklists", {
        data: {
          plantilla_id: plantillaId,
          activo_texto: activo,
          items: [{ descripcion: "Luces", estado }],
        },
        // Una conexión que el servidor cerró por inactividad (ECONNRESET): se abre otra.
        maxRetries: 2,
      });
      expect(r.status(), await r.text()).toBe(201);
      return (await r.json()).id as number;
    };
    const limpio = await llenar(vc, "Volquete A", "bien");
    const conFalla = await llenar(vc, "Volquete B", "malo");
    const deOtro = await llenar(va, "Volquete Z", "bien");
    const ver = (p: Page, id: number) =>
      p.getByRole("button", { name: `Ver el checklist ${id}`, exact: true });
    const firma = (p: Page) => p.getByRole("region", { name: "Firma del líder de mina" });
    const cerrarPanel = (p: Page) =>
      p
        .getByRole("dialog", { name: "Detalle del checklist" })
        .getByRole("button", { name: /^Cerrar/ })
        .first()
        .click();

    // ── 1. Sus pendientes ──
    const l = vl.pagina;
    const s = vs.pagina;
    await abrirChecklists(l);
    await abrirChecklists(s);
    await expect(s.getByText("Falta la firma del líder")).toHaveCount(3, EN_VIVO);
    const filtro = l.getByRole("button", { name: /^Pendientes de mi firma/ });
    await expect(filtro).toContainText("(2)", EN_VIVO);
    await expect(filtro).toContainText("Nuevo");
    await filtro.click();
    await expect(filtro).toHaveAttribute("aria-pressed", "true");
    await expect(ver(l, limpio)).toBeVisible(EN_VIVO);
    await expect(ver(l, conFalla)).toBeVisible();
    await expect(ver(l, deOtro)).toHaveCount(0);
    await info.attach("1-pendientes", { body: await l.screenshot(), contentType: "image/png" });

    await ver(l, limpio).click();
    await expect(firma(l)).toContainText("Falta la firma del líder", EN_VIVO);
    await expect(firma(l)).toContainText("no frena la salida");
    await expect(firma(l).locator("canvas#firma-dibujada")).toBeVisible(EN_VIVO);
    await info.attach("2-firmar", { body: await l.screenshot(), contentType: "image/png" });
    await firmar(l);
    await expect(firma(l)).toContainText(`Firmado por el líder: ${lider.nombre}`, EN_VIVO);
    await cerrarPanel(l);
    await expect(ver(l, limpio)).toHaveCount(0, EN_VIVO);
    await expect(filtro).toContainText("(1)");

    // ── 2. Con una falla: se firma al decidir ──
    await ver(l, conFalla).click();
    await expect(firma(l)).toContainText("Lo firmas al decidir la salida.", EN_VIVO);
    await expect(firma(l).locator("canvas")).toHaveCount(0);
    await l.getByRole("button", { name: "Decidir salida" }).click();
    const ventana = l.getByRole("dialog", { name: /^Decidir la salida/ });
    await ventana.getByLabel("Motivo").fill("Viaja de día");
    await ventana.getByRole("button", { name: "Autorizar salida" }).click();
    await expect(ventana.locator("canvas#firma-dibujada")).toBeVisible(EN_VIVO);
    await info.attach("3-decidir-y-firmar", {
      body: await l.screenshot(),
      contentType: "image/png",
    });
    await ventana.locator("canvas#firma-dibujada").scrollIntoViewIfNeeded();
    await firmar(l);
    await expect(ventana).toHaveCount(0, EN_VIVO);
    await expect(firma(l)).toContainText(`Firmado por el líder: ${lider.nombre}`, EN_VIVO);
    await cerrarPanel(l);
    await expect(filtro).toContainText("(0)", EN_VIVO);

    // ── 3. SSOMA lo ve sin recargar, y no firma por él ──
    await expect(s.getByText(`Firmado por el líder: ${lider.nombre}`)).toHaveCount(2, EN_VIVO);
    await ver(s, deOtro).click();
    await expect(firma(s)).toContainText("Falta la firma del líder", EN_VIVO);
    await expect(firma(s).locator("canvas")).toHaveCount(0);
    await cerrarPanel(s);
    await ver(s, limpio).click();
    await expect(firma(s)).toContainText(`Firmado por el líder: ${lider.nombre}`, EN_VIVO);
    await info.attach("4-ssoma", { body: await s.screenshot(), contentType: "image/png" });
  } finally {
    await Promise.all([vc, va, vl, vs].map((v) => v.contexto.close()));
  }
});
