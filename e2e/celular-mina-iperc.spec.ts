/** e2e/celular-mina-iperc.spec.ts
 *
 * El IPERC en el celular del conductor y del líder de mina (#771, 393 px), en una empresa con IPERC, Checklists y Firmas:
 *  1. El conductor entra por «IPERC» (su llenado corto: solo lo que le corresponde, con lugar y unidad puestos), elige la
 *     tarea de una línea base aprobada, responde cada peligro, envía y firma. No se envía con algo sin responder.
 *  2. Sin señal: el IPERC queda en el teléfono, se envía al volver la red y la firma queda pendiente en «Mis IPERC».
 *  3. El líder tiene su llenado (el completo). «Por aprobar» sale solo si la empresa no tiene Gestión de mantenimiento:
 *     con ella, lo de su gente está en «Por confirmar» y no se repite aquí.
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
  etiqueta: string,
  otrosModulos: string[] = []
) {
  const empresa = await crearEmpresaSola(
    request,
    ["iperc", "checklists", "firmas", ...otrosModulos],
    etiqueta
  );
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

/** El llenado completo: el del líder. */
async function llenarComoLider(page: Page) {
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
  // Un peligro por pantalla: sin tocarlo no se pasa al siguiente.
  await expect(d.getByText("peligro 1 de 2")).toBeVisible();
  await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByText("peligro 2 de 2")).toBeVisible();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("Toca «Comprendo y cumpliré»");
  await d.getByRole("button", { name: "Comprendo y cumpliré: Vía resbaladiza" }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();

  // Un bloque por pantalla, igual que el conductor: en riesgos críticos y EPP toca los que aplican.
  const siguiente = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("heading", { name: "Riesgos críticos" })).toBeVisible();
  await siguiente();
  await expect(d.getByRole("heading", { name: "Verificación del EPP" })).toBeVisible();
  await d.getByRole("button", { name: "Casco" }).click();
  await siguiente();
  await expect(d.getByRole("heading", { name: "Orden y limpieza" })).toBeVisible();
  await siguiente();
  await expect(d.getByRole("alert")).toContainText("Faltan 5 verificaciones por responder");
  for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
  // «Otros:» del papel es opcional: sin escribir cuál no hay Sí/No; al escribirlo, pide su respuesta.
  await expect(d.getByRole("button", { name: "Otros (Orden y limpieza): Sí" })).toHaveCount(0);
  await d.getByLabel("Otros (Orden y limpieza): escribe cuál").fill("Luz del pasadizo");
  await siguiente();
  await expect(d.getByRole("alert")).toContainText("Falta una verificación por responder");
  await d.getByRole("button", { name: "Otros (Orden y limpieza): No" }).click();
  await siguiente();
  await expect(d.getByRole("heading", { name: "Herramientas y equipos" })).toBeVisible();
  for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
  await siguiente();
  await expect(d.getByRole("heading", { name: "Revisa y envía" })).toBeVisible();
  // El resumen avisa lo que quedó en No.
  await expect(d.getByText("Verificación del EPP: Casco")).toBeVisible();
  await expect(d.getByText("Orden y limpieza: Otros (Luz del pasadizo) · No")).toBeVisible();
}

/** El llenado corto: el conductor de mina llena solo lo que le corresponde. */
async function llenarComoConductor(page: Page, unidad = "") {
  const d = dialogo(page);
  await page.getByRole("button", { name: "Llenar IPERC" }).click();
  await d.getByRole("button", { name: /Carguío y transporte/ }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();

  // Lugar y unidad salen puestos y se pueden cambiar; PETS, orden de trabajo, herramientas y materiales no son suyos.
  await expect(d.getByRole("heading", { name: "Datos del trabajo" })).toBeVisible();
  await expect(d.getByLabel("Lugar", { exact: true })).toHaveValue("Cantera");
  await expect(d.getByLabel("Unidad", { exact: true })).toHaveValue(unidad);
  await expect(d.getByRole("textbox")).toHaveCount(2);
  await d.getByLabel("Lugar", { exact: true }).fill("Cantera Norte");
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("Elige la clasificación");
  await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("requiere PETAR");
  await d
    .getByRole("group", { name: "¿Requiere PETAR?" })
    .getByRole("button", { name: "No" })
    .click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();

  // Los peligros se responden siempre, uno por uno.
  // Un peligro por pantalla: sin tocarlo no se pasa al siguiente.
  await expect(d.getByText("peligro 1 de 2")).toBeVisible();
  await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByText("peligro 2 de 2")).toBeVisible();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("alert")).toContainText("Toca «Comprendo y cumpliré»");
  await d.getByRole("button", { name: "Comprendo y cumpliré: Vía resbaladiza" }).click();
  await d.getByRole("button", { name: "Siguiente", exact: true }).click();

  // Un bloque por pantalla. En riesgos críticos y EPP toca solo los que aplican y sigue: lo demás queda en No.
  const siguiente = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(d.getByRole("heading", { name: "Riesgos críticos" })).toBeVisible();
  await expect(d.getByRole("region", { name: "Verificación del EPP" })).toHaveCount(0);
  await expect(d.getByRole("button", { pressed: true })).toHaveCount(0);
  await d.getByRole("button", { name: "Operación de equipos móviles pesados" }).click();
  await siguiente();
  await expect(d.getByRole("heading", { name: "Verificación del EPP" })).toBeVisible();
  await d.getByRole("button", { name: "Casco" }).click();
  await d.getByRole("button", { name: "Lentes de seguridad" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  await siguiente();

  // Orden y limpieza, herramientas y equipos: Sí o No, cada uno en su pantalla.
  await expect(d.getByRole("heading", { name: "Orden y limpieza" })).toBeVisible();
  await siguiente();
  await expect(d.getByRole("alert")).toContainText("Faltan 5 verificaciones por responder");
  for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
  await d.getByRole("button", { name: "Tachos de basura: No" }).click();
  await siguiente();
  await expect(d.getByRole("heading", { name: "Herramientas y equipos" })).toBeVisible();
  for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
  await siguiente();

  await expect(d.getByRole("heading", { name: "Revisa y envía" })).toBeVisible();
  await expect(d.getByText("Verificación del EPP: Casco, Lentes de seguridad")).toBeVisible();
  await expect(d.getByText("Orden y limpieza: Tachos de basura · No")).toBeVisible();
}

/** Registra en Flota una unidad a nombre de la persona (solo ahí se asigna conductor): es la que le sale puesta. */
async function asignarUnidad(page: Page, persona: { dni: string; nombre: string }, placa: string) {
  const r = await page.request.post("/api/erp/equipos", {
    data: {
      placa_codigo: placa,
      tipo: "VOLQUETE",
      tipo_medidor: "horometro",
      conductor_nombre: persona.nombre,
      conductor_dni: persona.dni,
    },
  });
  expect(r.status(), await r.text()).toBe(201);
}

test("el conductor llena su IPERC desde una línea base aprobada, responde cada peligro y firma @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const empresa = await empresaConTarea(page, request, "ipercel", ["flota"]);
  const persona = await crearPersonaDeMina(page, "conductor_mina", "91");
  await asignarUnidad(page, persona, "VQ-901");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  try {
    await irAIperc(pagina);
    await expect(pagina.getByRole("heading", { name: "IPERC", exact: true })).toBeVisible();
    await expect(pagina.getByText("Todavía no llenaste ninguno.")).toBeVisible();
    // No es la pantalla de escritorio: no hay líneas base ni aprobación.
    await expect(pagina.getByText("Línea Base")).toHaveCount(0);

    // En la oficina, la lista de IPERC está abierta desde antes y todavía vacía.
    await page.getByRole("button", { name: "IPERC" }).first().click();
    await expect(page.getByRole("button", { name: "Nuevo IPERC" })).toBeVisible();
    await expect(page.getByText("Cantera")).toHaveCount(0);

    await llenarComoConductor(pagina, "VQ-901");
    const d = dialogo(pagina);
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("heading", { name: "IPERC enviado" })).toBeVisible({
      timeout: 20_000,
    });
    // En vivo: aparece en la oficina sin recargar (15 s: antes del repaso de cada minuto).
    await expect(page.getByText("Cantera").first()).toBeVisible({ timeout: 15_000 });
    await dibujarFirma(pagina);
    await d.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(d.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    // Nada delicado: empieza al firmar, sin esperar a nadie (#803).
    await expect(d.getByText("Puedes empezar la tarea")).toBeVisible();
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      393
    );
    await d.getByRole("button", { name: "Terminar" }).click();

    await expect(pagina.getByText("Puedes empezar la tarea")).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText("Firmado", { exact: true })).toBeVisible();
    // Cada conductor llena y firma el suyo: no elige a nadie más.
    await expect(pagina.getByRole("button", { name: /¿Quién firma\?/ })).toHaveCount(0);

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
      lugar: "Cantera Norte",
      clasificacion: "rutinaria",
      equipos_usados: "VQ-901",
      pets: null,
      orden_trabajo: null,
      requiere_petar: false,
    });
    expect(detalle.verificacion.epp).toMatchObject({ casco: true, lentes: true, arnes: false });
    expect(Object.keys(detalle.verificacion.epp)).toHaveLength(15);
    expect(Object.keys(detalle.verificacion.riesgos_criticos)).toHaveLength(16);
    expect(detalle.verificacion.orden_limpieza).toMatchObject({
      pisos_sin_charcos: true,
      tachos_basura: false,
    });
    expect(Object.keys(detalle.verificacion)).not.toContain("petar");

    // En vivo: lo rechazan y el conductor lo ve en su lista sin recargar la página.
    const rechazo = await page.request.patch(`/api/erp/iperc/${fila.id}/estado`, {
      data: { estado: "rechazado", motivo: "Falta el cono de seguridad" },
    });
    expect(rechazo.status(), await rechazo.text()).toBe(200);
    await expect(pagina.getByText("Rechazado", { exact: true })).toBeVisible({ timeout: 15_000 });
    // Ya podía salir: el rechazo le dice que pare, y por qué.
    await expect(pagina.getByText("Detén la tarea")).toBeVisible();
    await expect(pagina.getByText("Falta el cono de seguridad")).toBeVisible();
    await expect(pagina.getByText("Puedes empezar la tarea")).toHaveCount(0);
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
  const empresa = await empresaConTarea(page, request, "ipercof", ["flota"]);
  const persona = await crearPersonaDeMina(page, "conductor_mina", "90");
  await asignarUnidad(page, persona, "VQ-900");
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
    await llenarComoConductor(pagina, "VQ-900");
    const d = dialogo(pagina);
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("heading", { name: "Guardado en tu teléfono" })).toBeVisible({
      timeout: 20_000,
    });
    // Sin señal también sabe en qué está: le falta firmar.
    await expect(d.getByText("Falta tu firma para empezar")).toBeVisible();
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
    await expect(pagina.getByText("Falta tu firma", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await pagina.getByRole("button", { name: "Firmar" }).click();
    await dibujarFirma(pagina);
    await pagina.getByRole("button", { name: "Guardar firma dibujada" }).click();
    // Al firmar, el estado cambia solo.
    await expect(pagina.getByText("Puedes empezar la tarea")).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText("Falta tu firma")).toHaveCount(0);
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
    await llenarComoLider(pagina);
    await dialogo(pagina).getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(dialogo(pagina).getByRole("heading", { name: "IPERC enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await dialogo(pagina).getByRole("button", { name: "Terminar" }).click();
    const lista = await page.request.get("/api/erp/iperc?pageSize=10");
    const fila = ((await lista.json()).data as { id: number }[])[0];
    const detalle = await (await page.request.get(`/api/erp/iperc/${fila.id}`)).json();
    expect(detalle).toMatchObject({ clasificacion: "no_rutinaria", pets: "PETS-OP-12" });
    expect(detalle.verificacion_otros).toEqual({ orden_limpieza: "Luz del pasadizo" });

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

test("con Gestión de mantenimiento, el IPERC del líder abre solo lo suyo @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const empresa = await empresaConTarea(page, request, "iperclm", ["mantenimiento"]);
  const persona = await crearPersonaDeMina(page, "leader_mina2", "88");
  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  try {
    // Lo de su gente se responde desde «Mi jornada».
    await expect(pagina.getByRole("button", { name: "Por confirmar de tu equipo" })).toBeVisible({
      timeout: 30_000,
    });
    await irAIperc(pagina);
    await expect(pagina.getByRole("button", { name: "Llenar IPERC" })).toBeVisible();
    await expect(pagina.getByRole("tab")).toHaveCount(0);
    await info.attach("lider-iperc", { body: await pagina.screenshot(), contentType: "image/png" });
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
    await d.getByRole("button", { name: "Siguiente", exact: true }).click();
    await d.getByRole("button", { name: "Comprendo y cumpliré: Vía resbaladiza" }).click();
    await d.getByRole("button", { name: "Siguiente", exact: true }).click();

    // Riesgos críticos y EPP sin tocar nada; luego orden y limpieza, herramientas y PETAR, uno por pantalla.
    const siguiente = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
    await siguiente();
    await siguiente();
    for (const bloque of ["Orden y limpieza", "Herramientas y equipos"]) {
      await expect(d.getByRole("heading", { name: bloque })).toBeVisible();
      for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
      await siguiente();
    }
    await siguiente();
    // 8 de PETAR (su «Otros:» es opcional)
    await expect(d.getByRole("alert")).toContainText("Faltan 8 verificaciones por responder");
    await expect(
      d.getByRole("region", { name: "PETAR requerido" }).getByRole("listitem")
    ).toHaveCount(9);
    for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
    // El «Otros:» de PETAR también es opcional y se escribe: queda guardado con su texto.
    await d.getByLabel("Otros (PETAR requerido): escribe cuál").fill("Trabajo en techo");
    await d.getByRole("button", { name: "Otros (PETAR requerido): Sí" }).click();
    await siguiente();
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

test("el líder que llenó el IPERC elige quién firma y el compañero lo firma desde su celular @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const empresa = await empresaConTarea(page, request, "ipercfi");
  const autor = await crearPersonaDeMina(page, "leader_mina", "93");
  const companero = await crearPersonaDeMina(page, "conductor_mina", "94");
  const ventanaAutor = await entrarEnVentanaAparte(browser, empresa.tenantSlug, autor, {
    viewport: VIEWPORT,
  });
  const ventanaCompanero = await entrarEnVentanaAparte(browser, empresa.tenantSlug, companero, {
    viewport: VIEWPORT,
  });
  const a = ventanaAutor.pagina;
  const c = ventanaCompanero.pagina;
  try {
    // El compañero todavía no tiene nada por firmar.
    await irAIperc(c);
    await expect(c.getByRole("heading", { name: "IPERC", exact: true })).toBeVisible();
    await expect(c.getByRole("heading", { name: "Por firmar" })).toHaveCount(0);

    // El autor llena, envía y firma el suyo.
    await irAIperc(a);
    await llenarComoLider(a);
    const d = dialogo(a);
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("heading", { name: "IPERC enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await dibujarFirma(a);
    await d.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(d.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    await d.getByRole("button", { name: "Terminar" }).click();
    await expect(a.getByText("Esperando aprobación")).toBeVisible({ timeout: 20_000 });

    // Elige a su compañero (no se ofrece a sí mismo).
    await a.getByRole("button", { name: /¿Quién firma\?/ }).click();
    const eleccion = a.getByRole("dialog", { name: "¿Quién firma el IPERC?" });
    await expect(eleccion.getByRole("checkbox", { name: companero.nombre })).toBeVisible({
      timeout: 20_000,
    });
    await expect(eleccion.getByRole("checkbox", { name: autor.nombre })).toHaveCount(0);
    await eleccion.getByRole("checkbox", { name: companero.nombre }).click();
    await expect(eleccion.getByRole("checkbox", { name: companero.nombre })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    await expect(eleccion.getByText("1 de 19 elegidos")).toBeVisible();
    expect(await a.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
    await eleccion.getByRole("button", { name: "Guardar" }).click();
    await expect(eleccion).toHaveCount(0);

    // El compañero lo ve en «Por firmar» (al entrar de nuevo, la lista se lee otra vez).
    await c.reload();
    await irAIperc(c);
    await expect(c.getByRole("heading", { name: "Por firmar" })).toBeVisible({ timeout: 30_000 });
    await expect(c.getByText(new RegExp(`Lo llenó ${autor.nombre}`))).toBeVisible();
    expect(await c.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);

    // Antes de firmar, abre el PDF del IPERC (aunque no sea suyo): las dos hojas del formato.
    await c.getByRole("button", { name: /Ver el PDF del IPERC/ }).click();
    const vista = c.getByRole("dialog", { name: /Vista previa: IPERC/ });
    await expect(vista.locator("canvas")).toHaveCount(2, { timeout: 30_000 });
    await vista.getByRole("button", { name: "Cerrar la vista previa" }).click();

    // Firma con su propia cuenta: ya no le queda nada por firmar.
    await c.getByRole("button", { name: /^Firmar/ }).click();
    await dibujarFirma(c);
    await c.getByRole("button", { name: "Guardar firma dibujada" }).click();
    await expect(c.getByRole("heading", { name: "Por firmar" })).toHaveCount(0, {
      timeout: 20_000,
    });

    // El autor ve quién firmó: al abrir la lista, su compañero aparece con «Ya firmó».
    await a.reload();
    await irAIperc(a);
    await a.getByRole("button", { name: /¿Quién firma\?/ }).click();
    await expect(
      a
        .getByRole("dialog", { name: "¿Quién firma el IPERC?" })
        .getByRole("checkbox", { name: companero.nombre })
    ).toBeDisabled({ timeout: 20_000 });
    await expect(
      a.getByRole("dialog", { name: "¿Quién firma el IPERC?" }).getByText("Ya firmó")
    ).toBeVisible();
  } finally {
    await ventanaAutor.contexto.close();
    await ventanaCompanero.contexto.close();
  }
});
