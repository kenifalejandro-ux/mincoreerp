/** e2e/lider-checklists-del-equipo.spec.ts
 *
 * Los checklists del equipo del líder en Gestión de mantenimiento (#775), por pantalla:
 *  1. El líder entra a «Checklists» (con «Nuevo» y sin «Formatos») y ve solo lo de su conductor.
 *  2. Un checklist que llega con la pantalla abierta aparece sin recargar.
 *  3. Autoriza una salida y rechaza otra; el suyo no lo decide.
 *  4. Filtra por persona y fecha y baja el resumen en PDF. A 393 px la página no se desborda.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { entradaDelMenu, menu } from "./fixtures/preventivo";

test("el líder ve los checklists de su equipo y decide la salida", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(
    request,
    ["mantenimiento", "checklists", "ordenes_trabajo"],
    "lider-ck"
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

  const lider = await crearPersonaDeMina(page, "leader_mina", "93");
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "92");
  const ajeno = await crearPersonaDeMina(page, "conductor_mina", "94");
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
    data: { reglas: [{ tipo: "persona", id: conductor.id }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);

  const delConductor = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor);
  const delAjeno = await entrarEnVentanaAparte(browser, empresa.tenantSlug, ajeno);
  const delLider = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider);
  try {
    const llenar = async (quien: typeof delLider, activo: string) => {
      const r = await quien.pagina.request.post("/api/erp/checklists", {
        data: {
          plantilla_id: plantillaId,
          activo_texto: activo,
          items: [{ descripcion: "Luces", estado: "malo", observacion: "Faro roto" }],
        },
      });
      expect(r.status(), await r.text()).toBe(201);
      return (await r.json()).id as number;
    };
    const primero = await llenar(delConductor, "Volquete A");
    const fueraDelEquipo = await llenar(delAjeno, "Volquete Z");
    const propio = await llenar(delLider, "Camioneta del lider");

    // ── 1. La entrada del menú ──
    const p = delLider.pagina;
    await p
      .getByRole("button", { name: /^Gestión de mantenimiento/ })
      .first()
      .click();
    if (!(await menu(p).isVisible())) {
      await p.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
    }
    await expect(menu(p)).toBeVisible({ timeout: 20_000 });
    await expect(entradaDelMenu(p, "Checklists")).toContainText("Nuevo");
    await entradaDelMenu(p, "Checklists").click();

    const ver = (id: number) => p.getByRole("button", { name: `Ver el checklist ${id}` });
    await expect(ver(primero)).toBeVisible({ timeout: 20_000 });
    await expect(ver(propio)).toBeVisible();
    await expect(ver(fueraDelEquipo)).toHaveCount(0);
    await expect(p.getByRole("tab", { name: /^Formatos/ })).toHaveCount(0);

    // ── 2. En vivo ──
    const segundo = await llenar(delConductor, "Volquete B");
    await expect(ver(segundo)).toBeVisible({ timeout: 20_000 });

    // ── 3. Decidir ──
    const franja = p.getByRole("region", { name: "Consecuencia" });
    const decidir = async (id: number, boton: string) => {
      await ver(id).click();
      await franja.getByRole("button", { name: "Decidir salida" }).click();
      const ventana = p.getByRole("dialog", { name: /^Decidir la salida/ });
      await ventana.getByLabel("Motivo").fill("Revisado en cancha");
      await ventana.getByRole("button", { name: boton, exact: true }).click();
      await expect(ventana).toHaveCount(0);
    };
    const cerrar = () =>
      p
        .getByRole("dialog", { name: "Detalle del checklist" })
        .getByRole("button", { name: /^Cerrar/ })
        .first()
        .click();

    await decidir(primero, "Autorizar salida");
    await expect(franja).toContainText("Salida autorizada", { timeout: 20_000 });
    await expect(p.getByRole("button", { name: /^Ver órdenes de trabajo/ })).toHaveCount(0);
    await cerrar();
    await decidir(segundo, "No autorizar");
    await expect(franja).toContainText("Salida no autorizada", { timeout: 20_000 });
    await cerrar();

    await ver(propio).click();
    await expect(franja).toContainText("Lo llenaste tú: lo decide otra persona.");
    await expect(franja.getByRole("button", { name: "Decidir salida" })).toHaveCount(0);
    await cerrar();

    // ── 4. Filtros, PDF y ancho de celular ──
    await p.getByLabel("Llenado por").selectOption({ label: conductor.nombre });
    await expect(ver(propio)).toHaveCount(0);
    await expect(ver(primero)).toBeVisible();
    await p.getByLabel("Hasta").fill("2020-01-01");
    await expect(p.getByText("Sin resultados")).toBeVisible();
    await p.getByLabel("Hasta").fill("");

    const descarga = p.waitForEvent("download");
    await p.getByRole("button", { name: "Resumen de hoy en PDF" }).click();
    expect((await descarga).suggestedFilename()).toContain("checklists-");

    await p.screenshot({ path: test.info().outputPath("lider-checklists-escritorio.png") });

    // Como la abriría desde el celular: se carga de nuevo a ese ancho.
    await p.setViewportSize({ width: 393, height: 852 });
    await p.reload();
    await expect(ver(primero)).toBeVisible({ timeout: 30_000 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
    await p.screenshot({ path: test.info().outputPath("lider-checklists-393.png") });
    await ver(primero).click();
    await expect(franja).toContainText("Salida autorizada", { timeout: 20_000 });
    await p.screenshot({ path: test.info().outputPath("lider-panel-393.png") });
  } finally {
    await delConductor.contexto.close();
    await delAjeno.contexto.close();
    await delLider.contexto.close();
  }
});
