/** e2e/celular-mina-iperc.spec.ts
 *
 * El IPERC en el celular del conductor y del líder de mina (#771, 393 px), en una empresa con IPERC, Checklists y Firmas:
 *  1. El conductor entra por «IPERC» (su llenado), elige la tarea de una línea base aprobada, responde cada peligro, envía
 *     y firma. No se envía con un peligro sin responder.
 *  2. Sin señal: el IPERC queda en el teléfono, se envía al volver la red y la firma queda pendiente en «Mis IPERC».
 *  3. El líder tiene su llenado («Mi IPERC») y «Por aprobar» con la pantalla de siempre.
 */
import { test, expect, type Page } from "@playwright/test";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };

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

async function empresaConTarea(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  etiqueta: string
) {
  const empresa = await crearEmpresaSola(request, ["iperc", "checklists", "firmas"], etiqueta);
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const base = await page.request.post("/api/erp/iperc/lineas-base", {
    data: {
      proceso_actividad: "Carguío y transporte",
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "Carguío",
          peligro: "Caída de rocas",
          riesgo: "Golpe",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Casco y distancia",
        },
        {
          etapa_actividad: "Transporte",
          peligro: "Vía resbaladiza",
          riesgo: "Vuelco",
          prob_inicial: "B",
          sev_inicial: 4,
          prob_residual: "D",
          sev_residual: 5,
          medidas_control: "Velocidad máxima",
        },
      ],
    },
  });
  expect(base.status(), await base.text()).toBe(201);
  const { id } = (await base.json()) as { id: number };
  const aprobada = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(aprobada.status(), await aprobada.text()).toBe(200);
  return empresa;
}

/** En el celular el menú está plegado: se abre con «Mostrar menú» y se entra por «IPERC». */
async function irAIperc(page: Page) {
  const mostrar = page.getByRole("button", { name: "Mostrar menú" });
  await mostrar.waitFor({ state: "visible", timeout: 30_000 });
  await mostrar.click();
  await page.getByRole("navigation").getByRole("button", { name: "IPERC" }).click();
}

const dialogo = (page: Page) => page.getByRole("dialog", { name: "IPERC continuo" });

async function llenarHastaRevisar(page: Page) {
  const d = dialogo(page);
  await page.getByRole("button", { name: "Llenar IPERC" }).click();
  await d.getByRole("button", { name: /Carguío y transporte/ }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();

  // Datos del trabajo (la cabecera del formato): sin clasificación ni PETAR no se avanza, y nada viene premarcado.
  await expect(d.getByRole("heading", { name: "Datos del trabajo" })).toBeVisible();
  await expect(d.getByLabel("Lugar o frente de trabajo")).toHaveValue("Cantera");
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("Elige la clasificación");
  await d.getByRole("button", { name: "No rutinaria" }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("requiere PETAR");
  await d.getByLabel("PETS (si aplica)").fill("PETS-OP-12");
  await d
    .getByRole("group", { name: "¿Requiere PETAR?" })
    .getByRole("button", { name: "No" })
    .click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();

  // Cada peligro muestra su riesgo inicial y residual con la matriz de la mina: B-3 → 9 (MEDIO) y D-4 → 21 (BAJO).
  await expect(d.getByText("Inicial MEDIO · 9")).toBeVisible();
  await expect(d.getByText("Residual BAJO · 21")).toBeVisible();
  // Con un peligro sin responder no se avanza.
  await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("Falta un peligro por responder");
  await d.getByRole("button", { name: "Comprendo y cumpliré: Vía resbaladiza" }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();

  // Verificaciones (riesgos críticos, EPP, orden y limpieza, herramientas y equipos): todas responden Sí o No; nada viene premarcado.
  await expect(d.getByRole("heading", { name: "Verificaciones" })).toBeVisible();
  await expect(d.getByText("0 de 39 respondidas")).toBeVisible();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("Faltan 39 verificaciones por responder");
  for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
  // Un No también es una respuesta: queda registrado.
  await d.getByRole("button", { name: "Arnés: No" }).click();
  await expect(d.getByText("39 de 39 respondidas")).toBeVisible();
  // «Otros:» del papel es opcional: sin escribir cuál no hay Sí/No; al escribirlo, pide su respuesta.
  await expect(d.getByRole("button", { name: "Otros (Orden y limpieza): Sí" })).toHaveCount(0);
  await d.getByLabel("Otros (Orden y limpieza): escribe cuál").fill("Luz del pasadizo");
  await expect(d.getByText("39 de 40 respondidas")).toBeVisible();
  await d.getByRole("button", { name: "Otros (Orden y limpieza): No" }).click();
  await expect(d.getByText("40 de 40 respondidas")).toBeVisible();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("heading", { name: "Revisa y envía" })).toBeVisible();
  // El resumen avisa lo que quedó en No.
  await expect(d.getByText("Verificación del EPP: Arnés · No")).toBeVisible();
  await expect(d.getByText("Orden y limpieza: Otros (Luz del pasadizo) · No")).toBeVisible();
}

test("el conductor llena su IPERC desde una línea base aprobada, responde cada peligro y firma @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const empresa = await empresaConTarea(page, request, "ipercel");
  const persona = await crearPersonaDeMina(page, "conductor_mina", "91");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  try {
    await irAIperc(pagina);
    await expect(pagina.getByRole("heading", { name: "IPERC", exact: true })).toBeVisible();
    await expect(pagina.getByText("Todavía no llenaste ninguno.")).toBeVisible();
    // No es la pantalla de escritorio: no hay líneas base ni aprobación.
    await expect(pagina.getByText("Línea Base")).toHaveCount(0);

    await llenarHastaRevisar(pagina);
    const d = dialogo(pagina);
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("heading", { name: "IPERC enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await dibujarFirma(pagina);
    await d.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(d.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
    await d.getByRole("button", { name: "Terminar" }).click();

    await expect(pagina.getByText("Esperando aprobación")).toBeVisible({ timeout: 20_000 });

    // Vista previa del PDF en el celular: las dos hojas del formato, pintadas, y de ahí se descarga el mismo archivo.
    await pagina.getByRole("button", { name: /Ver el PDF del IPERC/ }).click();
    const vista = pagina.getByRole("dialog", { name: /Vista previa: IPERC/ });
    await expect(vista.locator("canvas")).toHaveCount(2, { timeout: 30_000 });
    // Una hoja pintada trae tinta; en blanco, no. (El formato tiene cabecera naranja y renglones.)
    await expect
      .poll(
        () =>
          vista
            .locator("canvas")
            .first()
            .evaluate((c: HTMLCanvasElement) => {
              const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
              let tinta = 0;
              for (let k = 0; k < d.length; k += 4 * 97) if (d[k] < 200 || d[k + 1] < 200) tinta++;
              return tinta > 50;
            }),
        { timeout: 30_000 }
      )
      .toBe(true);
    // El formato es horizontal: cada hoja es más ancha que alta.
    expect(
      await vista
        .locator("canvas")
        .first()
        .evaluate((c: HTMLCanvasElement) => c.width > c.height)
    ).toBe(true);
    // No se sale de la pantalla del teléfono: la ventana es de 393 px.
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
    // El zoom agranda la hoja (para leerla en el teléfono).
    const antes = await vista
      .locator("canvas")
      .first()
      .evaluate((c) => c.getBoundingClientRect().width);
    await vista.getByRole("button", { name: "Acercar" }).click();
    await expect
      .poll(() =>
        vista
          .locator("canvas")
          .first()
          .evaluate((c) => c.getBoundingClientRect().width)
      )
      .toBeGreaterThan(antes * 1.4);
    // Girar el teléfono o cambiar el tamaño mientras se está dibujando no rompe la vista previa: pdf.js no deja dibujar
    // dos veces a la vez en el mismo lienzo, así que cada pasada cancela la anterior (antes salía «No se pudo dibujar
    // la vista previa»). Con el zoom al máximo cada hoja es grande y tarda en pintarse: el cambio llega a mitad de dibujo.
    for (let k = 0; k < 3; k++) await vista.getByRole("button", { name: "Acercar" }).click();
    for (const ancho of [380, 393, 370, 393, 385, 393]) {
      await pagina.setViewportSize({ width: ancho, height: 852 });
    }
    await expect
      .poll(
        () =>
          vista
            .locator("canvas")
            .nth(1)
            .evaluate((c: HTMLCanvasElement) => {
              const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
              let tinta = 0;
              for (let k = 0; k < d.length; k += 4 * 97) if (d[k] < 200 || d[k + 1] < 200) tinta++;
              return tinta > 50;
            }),
        { timeout: 30_000 }
      )
      .toBe(true);
    await expect(vista.getByRole("alert")).toHaveCount(0);
    for (let k = 0; k < 4; k++) await vista.getByRole("button", { name: "Alejar" }).click();
    const descarga = pagina.waitForEvent("download");
    await vista.getByRole("button", { name: "Descargar PDF" }).click();
    expect((await descarga).suggestedFilename()).toMatch(/^iperc-\d+\.pdf$/);
    await vista.getByRole("button", { name: "Cerrar la vista previa" }).click();
    await expect(vista).toHaveCount(0);

    // En el servidor: de origen «celular», con los textos de la línea base y cada peligro comprendido.
    const lista = await page.request.get("/api/erp/iperc?pageSize=10");
    const fila = ((await lista.json()).data as { id: number; origen: string }[])[0];
    expect(fila.origen).toBe("celular");
    const detalle = await (await page.request.get(`/api/erp/iperc/${fila.id}`)).json();
    expect(detalle.items.map((i: { peligro: string }) => i.peligro)).toEqual([
      "Caída de rocas",
      "Vía resbaladiza",
    ]);
    expect(detalle.items.every((i: { comprendido: boolean }) => i.comprendido)).toBe(true);
    // La cabecera y las verificaciones del formato llegaron completas.
    expect(detalle).toMatchObject({
      lugar: "Cantera",
      clasificacion: "no_rutinaria",
      pets: "PETS-OP-12",
      requiere_petar: false,
    });
    expect(detalle.verificacion.epp).toMatchObject({ casco: true, arnes: false });
    expect(Object.keys(detalle.verificacion.riesgos_criticos)).toHaveLength(16);
    expect(detalle.verificacion.orden_limpieza).toMatchObject({
      pisos_sin_charcos: true,
      otros: false,
    });
    expect(detalle.verificacion_otros).toEqual({ orden_limpieza: "Luz del pasadizo" });
    expect(Object.keys(detalle.verificacion)).not.toContain("petar");
  } finally {
    await contexto.close();
  }
});

test("sin señal el IPERC queda en el teléfono, llega al volver la red y la firma queda pendiente @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const empresa = await empresaConTarea(page, request, "ipercof");
  const persona = await crearPersonaDeMina(page, "conductor_mina", "90");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  try {
    await irAIperc(pagina);
    // Con señal se guardan las tareas en el teléfono: es lo que permite llenar sin ella.
    await expect(pagina.getByRole("button", { name: "Llenar IPERC" })).toBeEnabled({
      timeout: 20_000,
    });
    await contexto.setOffline(true);
    await llenarHastaRevisar(pagina);
    const d = dialogo(pagina);
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("heading", { name: "Guardado en tu teléfono" })).toBeVisible({
      timeout: 20_000,
    });
    await contexto.setOffline(false);
    await d.getByRole("button", { name: "Terminar" }).click();

    // Al volver la red llega al servidor, una sola vez, sin firma todavía.
    await expect
      .poll(
        async () => {
          const r = await page.request.get("/api/erp/iperc?pageSize=10");
          const c = await r.json();
          return (c.data ?? []).filter((x: { origen: string }) => x.origen === "celular").length;
        },
        { timeout: 60_000 }
      )
      .toBe(1);
    await expect(pagina.getByText("Falta tu firma")).toBeVisible({ timeout: 30_000 });
    await pagina.getByRole("button", { name: "Firmar" }).click();
    await dibujarFirma(pagina);
    await pagina.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(pagina.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
  } finally {
    await contexto.close();
  }
});

test("el líder tiene su llenado y «Por aprobar» @celular", async ({ page, request, browser }) => {
  test.setTimeout(240_000);
  const empresa = await empresaConTarea(page, request, "ipercli");
  const persona = await crearPersonaDeMina(page, "leader_mina", "89");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  try {
    await irAIperc(pagina);
    await expect(pagina.getByRole("tab", { name: "Mi IPERC" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(pagina.getByRole("button", { name: "Llenar IPERC" })).toBeVisible();
    await llenarHastaRevisar(pagina);
    await dialogo(pagina).getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(dialogo(pagina).getByRole("heading", { name: "IPERC enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await dialogo(pagina).getByRole("button", { name: "Terminar" }).click();

    await pagina.getByRole("tab", { name: "Por aprobar" }).click();
    await expect(pagina.getByRole("tab", { name: "Por aprobar" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(pagina.getByRole("button", { name: "Llenar IPERC" })).toHaveCount(0);
  } finally {
    await contexto.close();
  }
});

test("si la tarea requiere PETAR, la verificación pide también cuáles de los 9 tipos @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const empresa = await empresaConTarea(page, request, "ipercpetar");
  const persona = await crearPersonaDeMina(page, "conductor_mina", "92");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  try {
    await irAIperc(pagina);
    const d = dialogo(pagina);
    await pagina.getByRole("button", { name: "Llenar IPERC" }).click();
    await d.getByRole("button", { name: /Carguío y transporte/ }).click();
    await d.getByRole("button", { name: "Siguiente", exact: true }).click();
    await d.getByRole("button", { name: "Crítica" }).click();
    await d
      .getByRole("group", { name: "¿Requiere PETAR?" })
      .getByRole("button", { name: "Sí" })
      .click();
    await d.getByRole("button", { name: "Siguiente", exact: true }).click();
    await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
    await d.getByRole("button", { name: "Comprendo y cumpliré: Vía resbaladiza" }).click();
    await d.getByRole("button", { name: "Siguiente", exact: true }).click();

    // 39 de siempre + 8 de PETAR (su «Otros:» es opcional)
    await expect(d.getByText("0 de 47 respondidas")).toBeVisible();
    await expect(
      d.getByRole("region", { name: "PETAR requerido" }).getByRole("listitem")
    ).toHaveCount(9);
    for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
    await expect(d.getByText("47 de 47 respondidas")).toBeVisible();
    // El «Otros:» de PETAR también es opcional y se escribe: queda guardado con su texto.
    await d.getByLabel("Otros (PETAR requerido): escribe cuál").fill("Trabajo en techo");
    await d.getByRole("button", { name: "Otros (PETAR requerido): Sí" }).click();
    await expect(d.getByText("48 de 48 respondidas")).toBeVisible();
    await d.getByRole("button", { name: "Siguiente", exact: true }).click();
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("heading", { name: "IPERC enviado" })).toBeVisible({
      timeout: 20_000,
    });

    const lista = await page.request.get("/api/erp/iperc?pageSize=10");
    const fila = ((await lista.json()).data as { id: number }[])[0];
    const detalle = await (await page.request.get(`/api/erp/iperc/${fila.id}`)).json();
    expect(detalle).toMatchObject({ clasificacion: "critica", requiere_petar: true });
    expect(Object.keys(detalle.verificacion.petar)).toHaveLength(9);
    expect(detalle.verificacion_otros).toEqual({ petar: "Trabajo en techo" });
  } finally {
    await contexto.close();
  }
});
