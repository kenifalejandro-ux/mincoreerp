/** e2e/celular-mina-fatiga.spec.ts
 *
 * El test de fatiga en el celular del conductor de mina (#748, 393 px), en una empresa con Checklists, Fatiga y Firmas:
 *  1. Apto: la jornada empieza por la fatiga; el checklist espera. Se responden las 8 preguntas, se envía, se firma y
 *     el checklist queda habilitado.
 *  2. Una respuesta que detiene («tengo sueño») da «Hoy no conduces»: no se ofrece el checklist.
 *  3. Sin señal: el test queda en el teléfono, ya cuenta para seguir con el checklist y se envía al volver la red.
 */
import { randomBytes } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const marca = () => randomBytes(2).toString("hex").toUpperCase();

async function conductor(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Parameters<typeof entrarEnVentanaAparte>[0]
) {
  const empresa = await crearEmpresaSola(request, ["checklists", "fatiga", "firmas"], "fatiga");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Checklists" }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const persona = await crearPersonaDeMina(page, "conductor_mina", "93");
  return entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, { viewport: VIEWPORT });
}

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

const test8 = (page: Page) => page.getByRole("dialog", { name: "Fatiga y somnolencia" });

/** Llena el test: la pregunta 1 se responde «Sí» (descansó) y el resto «No»; `cambios` cambia alguna. */
async function llenarTest(page: Page, cambios: Record<number, "Sí" | "No"> = {}) {
  const t = test8(page);
  await t.getByLabel("Activo o lugar").fill(`Volquete ${marca()}`);
  await t.getByRole("button", { name: "Empezar", exact: true }).click();
  for (let n = 1; n <= 8; n++) {
    await expect(t.getByText(`Pregunta ${n} de 8`)).toBeVisible();
    const valor = cambios[n] ?? (n === 1 ? "Sí" : "No");
    await t.getByRole("button", { name: valor, exact: true }).click();
    // Sí/No pasa solo a la siguiente (#769); la última pide «Revisar».
    if (n === 8) await t.getByRole("button", { name: "Revisar", exact: true }).click();
  }
  await expect(t.getByRole("heading", { name: "Revisa y envía" })).toBeVisible();
}

test("la jornada empieza por la fatiga: apto, firma y se habilita el checklist @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductor(page, request, browser);
  try {
    await expect(pagina.getByRole("button", { name: "Empezar fatiga" })).toBeVisible({
      timeout: 30_000,
    });
    // El checklist espera a la fatiga.
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toBeDisabled();
    await expect(pagina.getByRole("button", { name: "Empezar checklist" })).toHaveCount(0);

    await pagina.getByRole("button", { name: "Empezar fatiga" }).click();
    const t = test8(pagina);
    // Medicamentos o molestia: sin decir cuál no se avanza.
    await llenarTest(pagina, { 3: "No" });
    await expect(t.getByText("Estás apto para conducir")).toBeVisible();
    await t.getByRole("button", { name: "Enviar test" }).click();
    await expect(t.getByRole("heading", { name: "Test enviado" })).toBeVisible({ timeout: 20_000 });

    // El resumen se baja en PDF al terminar (#750).
    const descarga = pagina.waitForEvent("download");
    await t.getByRole("button", { name: "Descargar resumen en PDF" }).click();
    expect((await descarga).suggestedFilename()).toMatch(/^fatiga-\d+\.pdf$/);

    await dibujarFirma(pagina);
    await t.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(t.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
    await t.getByRole("button", { name: "Terminar" }).click();

    // Fatiga hecha: el checklist ya se puede empezar.
    await expect(pagina.getByRole("button", { name: "Empezar checklist" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toBeEnabled();
    await expect(pagina.getByRole("button", { name: "Fatiga y somnolencia" })).toContainText(
      "Apto"
    );
  } finally {
    await contexto.close();
  }
});

test("una respuesta que detiene da «Hoy no conduces» y no se ofrece el checklist @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductor(page, request, browser);
  try {
    await pagina.getByRole("button", { name: "Empezar fatiga" }).click({ timeout: 30_000 });
    const t = test8(pagina);
    // Pregunta 2: «¿Tienes o sientes sueño ahora?» → Sí.
    await llenarTest(pagina, { 2: "Sí" });
    await expect(t.getByText("Hoy no conduces")).toBeVisible();
    await t.getByRole("button", { name: "Enviar test" }).click();
    await expect(t.getByRole("heading", { name: "Test enviado" })).toBeVisible({ timeout: 20_000 });
    await t.getByRole("button", { name: "Terminar" }).click();

    await expect(pagina.getByRole("alert").filter({ hasText: "Hoy no conduces" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(pagina.getByRole("button", { name: "Empezar checklist" })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: "Empezar fatiga" })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toBeDisabled();
  } finally {
    await contexto.close();
  }
});

test("medicamentos exigen decir cuál, y sin señal el test queda en el teléfono y se envía al volver @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const { contexto, pagina } = await conductor(page, request, browser);
  try {
    await pagina.getByRole("button", { name: "Empezar fatiga" }).click({ timeout: 30_000 });
    const t = test8(pagina);
    await t.getByLabel("Activo o lugar").fill(`Camioneta ${marca()}`);
    await t.getByRole("button", { name: "Empezar", exact: true }).click();
    await t.getByRole("button", { name: "Sí", exact: true }).click();
    await expect(t.getByText("Pregunta 2 de 8")).toBeVisible();
    await t.getByRole("button", { name: "No", exact: true }).click();
    await expect(t.getByText("Pregunta 3 de 8")).toBeVisible();
    // Pregunta 3: medicamentos «Sí» sin detalle no deja seguir.
    await t.getByRole("button", { name: "Sí", exact: true }).click();
    await t.getByRole("button", { name: "Siguiente", exact: true }).click();
    await expect(t.getByRole("alert")).toContainText("Escribe cuál");
    await t.getByLabel("Detalla cuál").fill("Antigripal");
    await t.getByRole("button", { name: "Siguiente", exact: true }).click();
    for (let n = 4; n <= 8; n++) {
      await expect(t.getByText(`Pregunta ${n} de 8`)).toBeVisible();
      await t.getByRole("button", { name: "No", exact: true }).click();
      if (n === 8) await t.getByRole("button", { name: "Revisar", exact: true }).click();
    }
    await expect(t.getByText("Necesitas evaluación médica")).toBeVisible();

    await contexto.setOffline(true);
    await t.getByRole("button", { name: "Enviar test" }).click();
    await expect(t.getByRole("heading", { name: "Guardado en tu teléfono" })).toBeVisible({
      timeout: 20_000,
    });
    await contexto.setOffline(false);
    await t.getByRole("button", { name: "Terminar" }).click();

    // Ya cuenta, aunque todavía no llegó al servidor: la jornada se detiene por la evaluación médica.
    await expect(pagina.getByRole("alert").filter({ hasText: "evaluación médica" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(pagina.getByRole("button", { name: "Empezar checklist" })).toHaveCount(0);

    // Al volver la red llega al servidor, una sola vez.
    await expect
      .poll(
        async () => {
          const r = await pagina.request.get("/api/erp/fatiga?pageSize=10");
          const cuerpo = await r.json();
          return (cuerpo.data ?? []).map((f: { resultado: string }) => f.resultado);
        },
        { timeout: 60_000 }
      )
      .toEqual(["evaluacion_medica"]);
  } finally {
    await contexto.close();
  }
});

test("Sí/No pasa solo a la siguiente pregunta; «Atrás» corrige con la respuesta marcada y la última pide «Revisar» @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await conductor(page, request, browser);
  try {
    await pagina.getByRole("button", { name: "Empezar fatiga" }).click({ timeout: 30_000 });
    const t = test8(pagina);
    await t.getByLabel("Activo o lugar").fill(`Volquete ${marca()}`);
    await t.getByRole("button", { name: "Empezar", exact: true }).click();

    // Un toque: guarda y pasa a la pregunta 2, sin botón «Siguiente».
    await expect(t.getByText("Pregunta 1 de 8")).toBeVisible();
    await t.getByRole("button", { name: "Sí", exact: true }).click();
    // Antes de pasar, la respuesta se ve marcada: así se sabe que el toque quedó registrado.
    await expect(t.getByRole("button", { name: "Sí", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    // Mientras se ve la marca no aparece «Siguiente» abajo: pasa sola.
    await expect(t.getByRole("button", { name: "Siguiente", exact: true })).toHaveCount(0);
    await expect(t.getByText("Pregunta 2 de 8")).toBeVisible();
    await expect(t.getByRole("button", { name: "Siguiente", exact: true })).toHaveCount(0);

    // «Atrás»: la respuesta dada se ve marcada y se puede corregir (aquí a «No», que detiene).
    await t.getByRole("button", { name: "Atrás", exact: true }).click();
    await expect(t.getByText("Pregunta 1 de 8")).toBeVisible();
    await expect(t.getByRole("button", { name: "Sí", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await t.getByRole("button", { name: "No", exact: true }).click();
    await expect(t.getByText("Pregunta 2 de 8")).toBeVisible();

    // Volviendo a una ya respondida se puede seguir con «Siguiente» sin tocar de nuevo.
    await t.getByRole("button", { name: "Atrás", exact: true }).click();
    await expect(t.getByRole("button", { name: "No", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await t.getByRole("button", { name: "Siguiente", exact: true }).click();

    for (let n = 2; n <= 7; n++) {
      await expect(t.getByText(`Pregunta ${n} de 8`)).toBeVisible();
      await t.getByRole("button", { name: "No", exact: true }).click();
    }
    // La última no avanza sola: un toque de más no manda el test.
    await expect(t.getByText("Pregunta 8 de 8")).toBeVisible();
    await t.getByRole("button", { name: "No", exact: true }).click();
    await expect(t.getByText("Pregunta 8 de 8")).toBeVisible();
    await t.getByRole("button", { name: "Revisar", exact: true }).click();
    await expect(t.getByRole("heading", { name: "Revisa y envía" })).toBeVisible();
    // El resultado ya refleja la corrección de la pregunta 1.
    await expect(t.getByText("Hoy no conduces")).toBeVisible();

    // Desde la revisión también se vuelve a la última pregunta.
    await t.getByRole("button", { name: "Atrás", exact: true }).click();
    await expect(t.getByText("Pregunta 8 de 8")).toBeVisible();
  } finally {
    await contexto.close();
  }
});
