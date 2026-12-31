/** e2e/checklists-formato-asignado.spec.ts
 *
 * «Asignado a» en los formatos de checklist (#833): se marca al crear y se cambia desde la lista o desde el panel. En el
 * celular cada perfil ve solo los suyos, en vivo y sin señal, y lo que se llenó sin señal antes de un cambio no se pierde.
 */
import { test, expect, type Page } from "@playwright/test";

import { abrirChecklist, checklist, responder, revisarYEnviar } from "./fixtures/checklistPorPasos";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const FORMATO = "select#jornada-formato";

/** Los formatos que ofrece el checklist abierto; espera a que llegue el cambio en vivo. */
const esperarFormatos = (p: Page, nombres: string[]) =>
  expect(checklist(p).locator(`${FORMATO} option`)).toHaveText(["Elige el formato", ...nombres], {
    timeout: 30_000,
  });

test("cada perfil ve solo los formatos que llena @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const foto = async (nombre: string, de = page) =>
    info.attach(nombre, { body: await de.screenshot(), contentType: "image/png" });
  const fotoDeOficina = async (nombre: string) => {
    for (const [ancho, alto] of [
      [1920, 1080],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width: ancho, height: alto });
      const sobra = await page.locator("main").evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(sobra, `${nombre}: desborde a ${ancho} px`).toBeLessThanOrEqual(0);
      await foto(`${nombre}-${ancho}`);
    }
  };
  await page.setViewportSize({ width: 1366, height: 768 });
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "checklists"], "fmtquien");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  // Uno que ya existía, sin nadie marcado: lo ven todos.
  const viejo = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso general", items: [{ descripcion: "Luces" }] },
  });
  expect(viejo.status(), await viejo.text()).toBe(201);

  // ── Al crear, se asigna ──
  await page.goto("/mantenimiento/checklists");
  await page.getByRole("tab", { name: /^Formatos/ }).click();
  await expect(page.getByRole("columnheader", { name: /Asignado a/ })).toContainText("Nuevo");
  await page.getByRole("button", { name: "Nuevo formato" }).click();
  const nuevo = page.getByRole("dialog", { name: "Nueva Plantilla" });
  await nuevo.getByLabel("Nombre").fill("Pre-uso volquete");
  await expect(nuevo.getByRole("button", { name: "Todos" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await nuevo.getByRole("button", { name: "Conductor de mina" }).click();
  await nuevo.getByPlaceholder("Ítem 1").fill("Frenos");
  await fotoDeOficina("1-nuevo");
  await nuevo.getByRole("button", { name: "Crear Plantilla" }).click();
  const quien = page.getByRole("button", { name: "Asignar: Pre-uso volquete" });
  await expect(quien).toHaveText("Conductor de mina");
  await expect(page.getByRole("button", { name: "Asignar: Pre-uso general" })).toHaveText("Todos");

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "76");
  const lider = await crearPersonaDeMina(page, "leader_mina", "77");
  const vc = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const vl = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider, {
    viewport: VIEWPORT,
  });
  const c = vc.pagina;
  const l = vl.pagina;
  const ventana = page.getByRole("dialog", { name: "Asignar formato" });
  const marcar = async (...perfiles: string[]) => {
    await ventana.getByRole("button", { name: "Todos" }).click();
    for (const p of perfiles) await ventana.getByRole("button", { name: p, exact: true }).click();
  };
  const guardar = () => ventana.getByRole("button", { name: "Guardar" }).click();
  try {
    // ── En el celular: el conductor ve los dos; el líder, solo el de todos (y le sale ya puesto) ──
    await abrirChecklist(c);
    await abrirChecklist(l);
    await esperarFormatos(c, ["Pre-uso volquete", "Pre-uso general"]);
    await esperarFormatos(l, ["Pre-uso general"]);
    await expect(checklist(l).locator(`${FORMATO} option:checked`)).toHaveText("Pre-uso general");
    await foto("2-conductor", c);
    await foto("3-lider", l);

    // Se suma el líder desde la lista: le aparece sin cerrar nada.
    await quien.click();
    await marcar("Conductor de mina", "Líder de mina");
    await fotoDeOficina("4-asignar");
    await guardar();
    await expect(quien).toHaveText(/Conductor de mina\s*Líder de mina/);
    await expect(page.getByRole("dialog", { name: "Detalle del formato" })).toHaveCount(0);
    await fotoDeOficina("5-lista");
    await esperarFormatos(l, ["Pre-uso volquete", "Pre-uso general"]);

    // ── Sin señal: el conductor empieza con lo que tenía, y mientras llena el formato deja de ser suyo ──
    await checklist(c)
      .getByLabel(/^Activo o lugar/)
      .fill("Horno 4");
    await checklist(c).locator(FORMATO).selectOption({ label: "Pre-uso volquete" });
    await checklist(c).getByRole("button", { name: "Empezar", exact: true }).click();
    await expect(checklist(c).getByRole("heading", { name: "Preguntas" })).toBeVisible();
    await vc.contexto.setOffline(true);

    await page.getByText("Pre-uso volquete", { exact: true }).first().click();
    const panel = page.getByRole("dialog", { name: "Detalle del formato" });
    await panel.getByRole("button", { name: "Asignar: Pre-uso volquete" }).click();
    await marcar("Mecánico");
    await guardar();
    await expect(panel.getByRole("button", { name: "Asignar: Pre-uso volquete" })).toHaveText(
      "Mecánico"
    );
    await fotoDeOficina("6-panel");
    await esperarFormatos(l, ["Pre-uso general"]);

    await responder(c, "Frenos", "Bien");
    await revisarYEnviar(c);
    await expect(checklist(c).getByRole("button", { name: "Terminar" })).toBeVisible({
      timeout: 20_000,
    });
    await checklist(c).getByRole("button", { name: "Terminar" }).click();

    // Vuelve la señal: lo que llenó llega, y el formato ya no le sale.
    await vc.contexto.setOffline(false);
    const losSuyos = async () =>
      (await (await c.request.get("/api/erp/checklists?pageSize=20")).json()).data.length;
    await expect.poll(losSuyos, { timeout: 60_000 }).toBe(1);
    // Con el checklist ya registrado, el botón pasa a «Más opciones»: se espera a ese cambio antes de tocarlo.
    await c.getByText("Más opciones", { exact: true }).click({ timeout: 60_000 });
    await c.getByRole("button", { name: "Hacer otro checklist" }).click();
    await esperarFormatos(c, ["Pre-uso general"]);
    await checklist(c).getByRole("button", { name: "Cerrar" }).click();

    // Si no queda ninguno suyo, se le dice.
    const { id } = (await viejo.json()) as { id: number };
    const sinNada = await page.request.patch(`/api/erp/checklists/plantillas/${id}/perfiles`, {
      data: { perfiles: ["operario"] },
    });
    expect(sinNada.status(), await sinNada.text()).toBe(200);
    const aviso = c.waitForEvent("dialog", { timeout: 30_000 });
    const abrir = abrirChecklist(c).catch(() => undefined);
    const dialogo = await aviso;
    expect(dialogo.message()).toContain("para tu perfil");
    await dialogo.accept();
    await abrir;
    await expect(checklist(c)).toHaveCount(0);
    expect(await c.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  } finally {
    await vc.contexto.close();
    await vl.contexto.close();
  }
});

test("sin Mantenimiento se asigna desde «Plantillas»", async ({ page, request }, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const empresa = await crearEmpresaSola(request, ["checklists"], "fmtquien2");
  const enMenu = page.getByRole("button", { name: "Checklists" }).first();
  await entrarPorPrimeraVez(page, empresa, enMenu);
  const r = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso general", items: [{ descripcion: "Luces" }] },
  });
  expect(r.status(), await r.text()).toBe(201);
  await enMenu.click();
  await page.getByRole("button", { name: /^Plantillas/ }).click();
  const quien = page.getByRole("button", { name: "Asignar: Pre-uso general" });
  await expect(quien).toHaveText("Todos");
  await quien.click();
  const ventana = page.getByRole("dialog", { name: "Asignar formato" });
  await ventana.getByRole("button", { name: "Líder de mina", exact: true }).click();
  await ventana.getByRole("button", { name: "Guardar" }).click();
  await expect(quien).toHaveText("Líder de mina");
  await info.attach("7-sin-mantenimiento", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
