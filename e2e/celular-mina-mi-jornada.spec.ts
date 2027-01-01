/** e2e/celular-mina-mi-jornada.spec.ts
 *
 * «Mi jornada»: el inicio del celular del conductor de mina y del líder de mina (B1a). En una empresa solo con
 * Checklists:
 *  1. El conductor de mina entra por «Mi jornada» (no por «Checklists») y ve su jornada sin checklist.
 *  2. Llena el checklist desde ahí y la jornada pasa a «Apta»; con una falla crítica queda «Detenida».
 *  3. El líder de mina entra por «Mi jornada», con su propio texto de autorización.
 *  4. El segundo líder de mina (leader_mina2) entra exactamente igual que el primero.
 *  5. El administrador sigue con la pantalla de Checklists de siempre.
 *  7. «Hacer otro checklist» está colapsado en «Más opciones»; solo se ofrece a la vista si cambió la unidad (#786).
 *  6. Con Combustible también, el conductor de mina abre «Mi jornada» (no Tanquetas) y la ve primero en el menú.
 */
import { randomBytes } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import {
  crearEmpresaSola,
  entrarAlErpPorPrimeraVez,
  entrarPorPrimeraVez,
} from "./fixtures/empresaSola";
import {
  abrirChecklist,
  adjuntarFoto,
  checklist,
  llenarDatos,
  responder,
  revisarYEnviar,
} from "./fixtures/checklistPorPasos";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const marca = () => randomBytes(2).toString("hex").toUpperCase();

/** Entra como administrador de una empresa solo con Checklists y deja un formato listo. */
async function empresaConFormato(page: Page, request: Parameters<typeof crearEmpresaSola>[0]) {
  const empresa = await crearEmpresaSola(request, "checklists", "jornada");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Checklists" }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: {
      nombre: "Pre-uso",
      items: [{ descripcion: "Frenos", critica: true }, { descripcion: "Luces" }],
    },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  return empresa;
}

/** Llena el checklist por pasos desde «Mi jornada» y vuelve a la pantalla. */
async function llenar(page: Page, activo: string, frenos: "bien" | "malo") {
  await abrirChecklist(page);
  await llenarDatos(page, activo);
  await responder(page, "Frenos", frenos === "bien" ? "Bien" : "Malo");
  if (frenos === "malo") await adjuntarFoto(page, "Frenos");
  await revisarYEnviar(page);
  await expect(checklist(page).getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
    timeout: 20_000,
  });
  await checklist(page).getByRole("button", { name: "Terminar" }).click();
}

test("el conductor de mina entra por «Mi jornada» y la llena; con falla crítica queda detenida @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const empresa = await empresaConFormato(page, request);
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "96");

  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: { width: 393, height: 852 },
  });
  try {
    await expect(pagina.getByRole("heading", { name: /^Hola, Persona/ })).toBeVisible({
      timeout: 20_000,
    });
    await expect(pagina.getByText("Sin checklist hoy")).toBeVisible();
    await expect(pagina.getByText("Checklist pre-uso")).toBeVisible();
    await expect(pagina.getByText("Pendiente de hoy")).toBeVisible();
    await expect(pagina.getByText("La da tu líder")).toBeVisible();
    // Sin pasos que todavía no existen.
    for (const aun of ["Fatiga", "IPERC", "Riesgos críticos"]) {
      await expect(pagina.getByText(aun)).toHaveCount(0);
    }
    // En el celular nada se sale de la pantalla.
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );

    // Llena todo bien: la jornada pasa a «Apta» y queda en la lista de hoy.
    const primera = `Volquete ${marca()}`;
    await llenar(pagina, primera, "bien");
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText(/^Hecho hoy a las/)).toBeVisible();
    await expect(pagina.getByText("Lo que llenaste hoy")).toBeVisible();
    await expect(pagina.getByText(primera).first()).toBeVisible();
    // Ya hecho y sin cambio de unidad: «Hacer otro checklist» no es una acción principal, queda colapsado (#786).
    await expect(pagina.getByRole("button", { name: "Hacer otro checklist" })).toBeHidden();
    await pagina.getByText("Más opciones", { exact: true }).click();
    await expect(pagina.getByRole("button", { name: "Hacer otro checklist" })).toBeVisible();

    // Un segundo checklist con la falla crítica: el más reciente manda y la unidad no sale.
    await llenar(pagina, `Volquete ${marca()}`, "malo");
    await expect(pagina.getByText("Detenida: no sale").first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await contexto.close();
  }
});

test("el líder de mina entra por «Mi jornada» con su propio texto de autorización", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const empresa = await empresaConFormato(page, request);
  const lider = await crearPersonaDeMina(page, "leader_mina", "95");

  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider);
  try {
    await expect(pagina.getByRole("heading", { name: /^Hola, / })).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText("La da quien autoriza")).toBeVisible();
    await expect(pagina.getByText("La da tu líder")).toHaveCount(0);
    // En el menú la entrada se llama «Mi jornada», no «Checklists».
    await expect(pagina.getByRole("button", { name: "Mi jornada" })).toBeVisible();
    await expect(pagina.getByRole("button", { name: "Checklists", exact: true })).toHaveCount(0);
  } finally {
    await contexto.close();
  }
});

test("el segundo líder de mina entra por «Mi jornada» igual que el primero", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const empresa = await empresaConFormato(page, request);
  const lider2 = await crearPersonaDeMina(page, "leader_mina2", "94");

  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider2, {
    viewport: { width: 393, height: 852 },
  });
  try {
    await expect(pagina.getByRole("heading", { name: /^Hola, / })).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText("La da quien autoriza")).toBeVisible();
    await expect(pagina.getByText("La da tu líder")).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: "Mi jornada" })).toBeVisible();
    await expect(pagina.getByRole("button", { name: "Checklists", exact: true })).toHaveCount(0);
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
  } finally {
    await contexto.close();
  }
});

test("el administrador sigue con la pantalla de Checklists de siempre, sin «Mi jornada»", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await empresaConFormato(page, request);
  await page.getByRole("button", { name: "Checklists" }).first().click();
  await expect(page.getByRole("heading", { name: "Checklists de pre-uso" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mi jornada" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Hola, / })).toHaveCount(0);
});

test("con Combustible, el conductor de mina abre «Mi jornada» primero y la ve antes que Tanquetas (#781)", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, ["checklists", "combustible"], "inicio");
  // Sin Dashboard, el administrador entra directo a «Gestión de operaciones».
  await entrarAlErpPorPrimeraVez(page, empresa);
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "94");

  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: { width: 393, height: 852 },
  });
  try {
    // La primera pantalla es «Mi jornada», no «Mi tanqueta».
    await expect(pagina.getByRole("heading", { name: /^Hola, Persona/ })).toBeVisible({
      timeout: 20_000,
    });
    await expect(pagina.getByRole("heading", { name: "Mi tanqueta" })).toHaveCount(0);

    // En el menú, «Mi jornada» va antes que «Tanquetas».
    const nombres = await pagina.getByRole("navigation").getByRole("button").allInnerTexts();
    const limpios = nombres.map((n) => n.trim());
    const jornada = limpios.indexOf("Mi jornada");
    const tanquetas = limpios.indexOf("Tanquetas");
    expect(jornada, limpios.join(" | ")).toBeGreaterThanOrEqual(0);
    expect(tanquetas, limpios.join(" | ")).toBeGreaterThan(jornada);
  } finally {
    await contexto.close();
  }
});

test("«Hacer otro checklist» queda colapsado y solo se ofrece a la vista si cambió la unidad (#786) @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const m = marca();
  const propia = `AS-${m}`;
  const otra = `OT-${m}`;
  const empresa = await crearEmpresaSola(request, ["flota", "checklists"], "otrochk");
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
  for (const [placa, asignada] of [
    [propia, true],
    [otra, false],
  ] as const) {
    const r = await page.request.post("/api/erp/equipos", {
      data: {
        placa_codigo: placa,
        tipo: "Volquete",
        tipo_medidor: "horometro",
        ...(asignada ? { conductor_nombre: conductor.nombre, conductor_dni: conductor.dni } : {}),
      },
    });
    expect(r.status(), await r.text()).toBe(201);
  }

  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: { width: 393, height: 852 },
  });
  const llenarConUnidad = async (placa: string | null) => {
    const f = checklist(pagina);
    if (placa) {
      await f.locator("#jornada-unidad").click();
      await f.getByRole("option", { name: placa }).click();
    }
    await f.getByRole("button", { name: "Empezar", exact: true }).click();
    await responder(pagina, "Frenos", "Bien");
    await revisarYEnviar(pagina);
    await expect(f.getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await f.getByRole("button", { name: "Terminar" }).click();
  };
  try {
    // Con otra unidad que la asignada: la asignada todavía no tiene checklist, se ofrece con claridad.
    await expect(pagina.getByRole("button", { name: "Empezar checklist" })).toBeVisible({
      timeout: 30_000,
    });
    await pagina.getByRole("button", { name: "Empezar checklist" }).click();
    await llenarConUnidad(otra);
    const deLaAsignada = pagina.getByRole("button", { name: `Hacer el checklist de ${propia}` });
    await expect(deLaAsignada).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText("Más opciones", { exact: true })).toHaveCount(0);

    // Lo hace con la asignada ya elegida; ahora todo está cubierto: vuelve a quedar colapsado.
    await deLaAsignada.click();
    await expect(checklist(pagina).locator("#jornada-unidad")).toContainText(propia);
    await llenarConUnidad(null);
    await expect(pagina.getByText("Más opciones", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(pagina.getByRole("button", { name: /^Hacer el checklist de/ })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: "Hacer otro checklist" })).toBeHidden();
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
  } finally {
    await contexto.close();
  }
});
