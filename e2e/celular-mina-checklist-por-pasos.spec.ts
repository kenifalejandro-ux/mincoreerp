/** e2e/celular-mina-checklist-por-pasos.spec.ts
 *
 * El checklist pre-uso por pasos del conductor de mina en el celular (393 px), en una empresa solo con Checklists:
 *  1. Una pregunta crítica sin responder o con falla y sin foto no deja pasar a revisar; con la foto, sí, y dice
 *     que la unidad queda detenida.
 *  2. Una falla menor no pide foto y dice que la unidad espera autorización.
 *  3. Sin activo no se avanza y el formulario lo dice.
 *  4. Sin señal el checklist queda en el teléfono y llega una sola vez al volver la red.
 *  5. Un doble toque en «Enviar checklist» crea un solo checklist.
 */
import { randomBytes } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import {
  abrirChecklist,
  adjuntarFoto,
  checklist,
  llenarDatos,
  responder,
} from "./fixtures/checklistPorPasos";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const marca = () => randomBytes(2).toString("hex").toUpperCase();

/** Una empresa solo con Checklists, un formato (Frenos crítica, Luces no) y un conductor de mina ya adentro. */
async function conductorEnJornada(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Parameters<typeof entrarEnVentanaAparte>[0],
  items: { descripcion: string; critica?: boolean }[] = [
    { descripcion: "Frenos", critica: true },
    { descripcion: "Luces" },
  ]
) {
  const empresa = await crearEmpresaSola(request, "checklists", "pasos");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Checklists" }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "96");
  return entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, { viewport: VIEWPORT });
}

test("la crítica sin responder o con falla y sin foto no deja revisar; con la foto, la unidad queda detenida @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorEnJornada(page, request, browser);
  try {
    await abrirChecklist(pagina);
    await llenarDatos(pagina, `Volquete ${marca()}`);
    const f = checklist(pagina);
    const revisar = f.getByRole("button", { name: "Revisar" });

    // La crítica nace sin responder; la otra, en Bien.
    await expect(f.getByText("♦♦♦ Crítica")).toBeVisible();
    await expect(revisar).toBeDisabled();
    await expect(f.getByText("Falta responder: Frenos")).toBeVisible();
    await expect(f.getByRole("button", { name: "Bien: Luces" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // «Malo» en la crítica: pide la foto y sigue sin dejar pasar.
    await responder(pagina, "Frenos", "Malo");
    await expect(f.getByText("La foto es obligatoria").first()).toBeVisible();
    await expect(revisar).toBeDisabled();

    await adjuntarFoto(pagina, "Frenos");
    await expect(f.getByText("Foto lista")).toBeVisible();
    await expect(revisar).toBeEnabled();

    await revisar.click();
    await expect(
      f.getByText(/la unidad queda detenida y se crea una orden de trabajo/)
    ).toBeVisible();
    await expect(f.getByText("Con foto")).toBeVisible();
    // Nada se sale del celular.
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );

    await f.getByRole("button", { name: "Enviar checklist" }).click();
    await expect(f.getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(f.getByText(/NO APTA/)).toBeVisible();
    // El resumen se baja en PDF al terminar (#755).
    const descarga = pagina.waitForEvent("download");
    await f.getByRole("button", { name: "Descargar resumen en PDF" }).click();
    expect((await descarga).suggestedFilename()).toMatch(/^checklist-\d+\.pdf$/);
    // Sin el módulo Firmas no se ofrece firmar.
    await expect(pagina.locator("canvas#firma-dibujada")).toHaveCount(0);
    await f.getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("Detenida: no sale").first()).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByRole("button", { name: "Firmar", exact: true })).toHaveCount(0);
  } finally {
    await contexto.close();
  }
});

test("una falla menor no pide foto y dice que la unidad espera autorización; sin activo no avanza", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorEnJornada(page, request, browser);
  try {
    await abrirChecklist(pagina);
    const f = checklist(pagina);

    // Sin activo, «Empezar» no avanza y lo dice.
    await f.getByRole("button", { name: "Empezar", exact: true }).click();
    await expect(f.getByRole("alert")).toContainText("Elige la unidad o escribe el activo o lugar");
    await expect(f.getByRole("heading", { name: "Preguntas" })).toHaveCount(0);

    await llenarDatos(pagina, `Volquete ${marca()}`);
    await responder(pagina, "Frenos", "Bien");
    await responder(pagina, "Luces", "Malo");
    await expect(f.getByText("Opcional")).toBeVisible();
    const revisar = f.getByRole("button", { name: "Revisar" });
    await expect(revisar).toBeEnabled();
    await revisar.click();
    await expect(
      f.getByText(/falla menor: la unidad espera a que autoricen su salida/)
    ).toBeVisible();
    await expect(f.getByText("Sin foto")).toBeVisible();

    // El botón de atrás vuelve a las preguntas sin perder lo marcado.
    await f.getByRole("button", { name: "Volver al paso anterior" }).click();
    await expect(f.getByRole("button", { name: "Malo: Luces" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  } finally {
    await contexto.close();
  }
});

test("sin señal el checklist queda en el teléfono y llega una sola vez al volver la red @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorEnJornada(page, request, browser);
  try {
    // La pantalla y el formato se leen con señal (como en campo, antes de entrar a la zona sin red).
    await abrirChecklist(pagina);
    const unidad = `Volquete ${marca()}`;
    await llenarDatos(pagina, unidad);
    await responder(pagina, "Frenos", "Bien");
    const f = checklist(pagina);
    await f.getByRole("button", { name: "Revisar" }).click();

    await contexto.setOffline(true);
    await f.getByRole("button", { name: "Enviar checklist" }).click();
    await expect(f.getByRole("heading", { name: "Guardado en tu teléfono" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(f.getByText(/se enviará solo cuando vuelva la señal/)).toBeVisible();

    await contexto.setOffline(false);
    await f.getByRole("button", { name: "Terminar" }).click();
    // Al volver la red la cola lo envía y «Mi jornada» se actualiza sola.
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 60_000 });
    await expect(pagina.getByText(unidad).first()).toBeVisible();

    const lista = await (await pagina.request.get("/api/erp/checklists?pageSize=50")).json();
    const delActivo = (lista.data as { activo_texto: string | null }[]).filter(
      (c) => c.activo_texto === unidad
    );
    expect(delActivo).toHaveLength(1);
  } finally {
    await contexto.close();
  }
});

test("un doble toque en «Enviar checklist» crea un solo checklist", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorEnJornada(page, request, browser);
  try {
    await abrirChecklist(pagina);
    const unidad = `Volquete ${marca()}`;
    await llenarDatos(pagina, unidad);
    await responder(pagina, "Frenos", "Bien");
    const f = checklist(pagina);
    await f.getByRole("button", { name: "Revisar" }).click();

    const enviar = f.getByRole("button", { name: "Enviar checklist" });
    await enviar.dblclick();
    await expect(f.getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
      timeout: 20_000,
    });

    const lista = await (await pagina.request.get("/api/erp/checklists?pageSize=50")).json();
    const delActivo = (lista.data as { activo_texto: string | null }[]).filter(
      (c) => c.activo_texto === unidad
    );
    expect(delActivo).toHaveLength(1);
  } finally {
    await contexto.close();
  }
});

test("con muchas preguntas van de 4 en 4 y la crítica sin responder no deja seguir @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductorEnJornada(page, request, browser, [
    { descripcion: "Luces" },
    { descripcion: "Espejos" },
    { descripcion: "Claxon" },
    { descripcion: "Extintor" },
    { descripcion: "Frenos", critica: true },
    { descripcion: "Llantas" },
  ]);
  try {
    await abrirChecklist(pagina);
    await llenarDatos(pagina, `Volquete ${marca()}`);
    const f = checklist(pagina);

    await expect(f.getByText("1 a 4 de 6")).toBeVisible();
    await expect(f.getByRole("button", { name: "Bien: Frenos" })).toHaveCount(0);
    await expect(f.getByRole("button", { name: "Revisar" })).toHaveCount(0);
    await f.getByRole("button", { name: "Siguiente", exact: true }).click();

    await expect(f.getByText("5 a 6 de 6")).toBeVisible();
    await expect(f.getByRole("button", { name: "Revisar" })).toBeDisabled();
    await responder(pagina, "Frenos", "Bien");
    // Atrás vuelve a la tanda anterior, y lo marcado se conserva.
    await f.getByRole("button", { name: "Volver al paso anterior" }).click();
    await expect(f.getByText("1 a 4 de 6")).toBeVisible();
    await f.getByRole("button", { name: "Siguiente", exact: true }).click();
    await expect(f.getByRole("button", { name: "Bien: Frenos" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
    await f.getByRole("button", { name: "Revisar" }).click();
    await f.getByRole("button", { name: "Enviar checklist" }).click();
    await expect(f.getByRole("heading", { name: "Checklist enviado" })).toBeVisible({
      timeout: 20_000,
    });
  } finally {
    await contexto.close();
  }
});
