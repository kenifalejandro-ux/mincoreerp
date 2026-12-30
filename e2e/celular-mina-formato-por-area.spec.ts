/** e2e/celular-mina-formato-por-area.spec.ts
 *
 * El formato del checklist según el área de la unidad (#770), en el celular del conductor de mina (393 px), en una
 * empresa con Mantenimiento y Checklists:
 *  1. Unidad con área: el formato de esa área se propone solo y se ve (no se elige).
 *  2. Unidad sin área: la persona elige el área a mano, sale el formato de esa área y queda un aviso para oficina.
 *  3. Área sin formato: se elige el formato a mano.
 *  4. En escritorio, el formato se liga a un área desde su panel.
 */
import { randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { checklist, responder, revisarYEnviar } from "./fixtures/checklistPorPasos";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const marca = () => randomBytes(2).toString("hex").toUpperCase();

test("el formato sale del área de la unidad; sin área se elige a mano y avisa a oficina @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "checklists"], "fmtarea");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  const crear = async (ruta: string, data: object) => {
    const r = await page.request.post(ruta, { data });
    expect(r.status(), await r.text()).toBe(201);
    return (await r.json()) as { id: number };
  };
  const mina = await crear("/api/erp/mantenimiento/areas", { nombre: `Mina ${m}` });
  const taller = await crear("/api/erp/mantenimiento/areas", { nombre: `Taller ${m}` });
  const formatoMina = await crear("/api/erp/checklists/plantillas", {
    nombre: `Pre-uso mina ${m}`,
    items: [{ descripcion: "Frenos", critica: true }],
  });
  await crear("/api/erp/checklists/plantillas", {
    nombre: `Pre-uso general ${m}`,
    items: [{ descripcion: "Luces" }],
  });
  const ligar = await page.request.patch(`/api/erp/checklists/plantillas/${formatoMina.id}/area`, {
    data: { area_id: mina.id },
  });
  expect(ligar.status(), await ligar.text()).toBe(200);

  const conArea = `MI-${m}`;
  const sinArea = `SA-${m}`;
  await crear("/api/erp/mantenimiento/equipos", {
    placa_codigo: conArea,
    tipo: "Volquete",
    medidor: "horometro",
    lectura: 10,
    area_id: mina.id,
  });
  await crear("/api/erp/mantenimiento/equipos", {
    placa_codigo: sinArea,
    tipo: "Volquete",
    medidor: "horometro",
    lectura: 10,
  });
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "92");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: { width: 393, height: 852 },
  });
  const f = checklist(pagina);
  const elegirUnidad = async (placa: string) => {
    await f.locator("#jornada-unidad").click();
    await f.getByRole("option", { name: placa }).click();
  };
  try {
    // 1. Unidad con área: el formato de su área, a la vista.
    await pagina.getByRole("button", { name: "Empezar checklist" }).click({ timeout: 30_000 });
    await elegirUnidad(conArea);
    await expect(f.getByText(`Mina ${m}`, { exact: true })).toBeVisible();
    await expect(f.locator("p#jornada-formato")).toHaveText(`Pre-uso mina ${m}`);
    await expect(f.locator("select#jornada-formato")).toHaveCount(0);
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );

    // 2. Unidad sin área: pide el área; con la elegida sale su formato y el aviso va a oficina.
    await elegirUnidad(sinArea);
    await f.getByRole("button", { name: "Empezar", exact: true }).click();
    await expect(f.getByText("Elige el área de la unidad.")).toBeVisible();
    await f.getByLabel("Área de la unidad").selectOption({ label: `Mina ${m}` });
    await expect(f.locator("p#jornada-formato")).toHaveText(`Pre-uso mina ${m}`);
    await f.getByRole("button", { name: "Empezar", exact: true }).click();
    await responder(pagina, "Frenos", "Bien");
    await revisarYEnviar(pagina);
    await expect(f.getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await f.getByRole("button", { name: "Terminar" }).click();
    const lista = await page.request.get("/api/erp/checklists?pageSize=10");
    const fila = ((await lista.json()).data as { aviso_registro: string | null }[])[0];
    expect(fila.aviso_registro).toContain(sinArea);
    expect(fila.aviso_registro).toContain(`«Mina ${m}»`);

    // 3. Un área sin formato: se elige el formato a mano.
    await pagina.getByText("Más opciones", { exact: true }).click();
    await pagina.getByRole("button", { name: "Hacer otro checklist" }).click();
    await elegirUnidad(sinArea);
    await f.getByLabel("Área de la unidad").selectOption({ label: `Taller ${m}` });
    await expect(f.getByText("No hay un formato para esta área: elige uno.")).toBeVisible();
    await f.locator("select#jornada-formato").selectOption({ label: `Pre-uso general ${m}` });
    await f.getByRole("button", { name: "Empezar", exact: true }).click();
    await expect(f.getByRole("heading", { name: "Preguntas" })).toBeVisible();
  } finally {
    await contexto.close();
  }
  expect(taller.id).toBeGreaterThan(0);
});

test("en escritorio el formato se liga a un área desde su panel", async ({ page, request }) => {
  test.setTimeout(180_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, ["mantenimiento", "checklists"], "fmtarea2");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: /^Gestión de mantenimiento/ }).first()
  );
  const area = await page.request.post("/api/erp/mantenimiento/areas", {
    data: { nombre: `Cantera ${m}` },
  });
  expect(area.status()).toBe(201);
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: `Pre-uso ${m}`, items: [{ descripcion: "Frenos" }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const { id } = (await formato.json()) as { id: number };

  await page.goto("/mantenimiento/checklists");
  await page.getByRole("tab", { name: /^Formatos/ }).click();
  await page.getByText(`Pre-uso ${m}`).first().click();
  const panel = page.getByRole("dialog", { name: "Detalle del formato" });
  await expect(panel).toBeVisible();
  await panel.getByLabel("Área del formato").selectOption({ label: `Cantera ${m}` });
  await expect
    .poll(async () => {
      const r = await page.request.get(`/api/erp/checklists/plantillas/${id}`);
      return (await r.json()).area_id;
    })
    .toBe((await area.json()).id);
});
