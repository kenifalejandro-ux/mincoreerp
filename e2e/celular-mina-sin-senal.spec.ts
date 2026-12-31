/** e2e/celular-mina-sin-senal.spec.ts
 *
 * La jornada del conductor de mina cuando se queda sin señal (393 px), en una empresa con Flota, Checklists, Fatiga,
 * IPERC y Firmas:
 *  1. Recién entró y se queda sin señal: llena fatiga, checklist e IPERC sin haberlos abierto antes. Al salir, volver y
 *     recargar siguen hechos, no se ofrecen otra vez, llegan una sola vez y la fatiga se firma después.
 *  2. «Hoy no conduces» sin señal: sigue así al salir y volver, no dice que se avisó al líder hasta que se envía, y el
 *     IPERC no le dice que puede empezar.
 *  3. La salida por autorizar y rechazada: el IPERC lo dice, y cambia solo cuando la deciden.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";

import { abrirChecklist, checklist, responder, revisarYEnviar } from "./fixtures/checklistPorPasos";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const PLACA = "VQ-101";

async function conductor(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Browser
) {
  const empresa = await crearEmpresaSola(
    request,
    ["flota", "checklists", "fatiga", "iperc", "firmas"],
    "sinsenal"
  );
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const crear = async (ruta: string, data: object) => {
    const r = await page.request.post(`/api/erp/${ruta}`, { data });
    expect(r.status(), await r.text()).toBe(201);
    return (await r.json()) as { id: number };
  };
  await crear("checklists/plantillas", {
    nombre: "Pre-uso volquete",
    items: [
      { descripcion: "Frenos", critica: true },
      { descripcion: "Espejos", critica: false },
    ],
  });
  const { id } = await crear("iperc/lineas-base", {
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
    ],
  });
  const ok = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(ok.status(), await ok.text()).toBe(200);
  const persona = await crearPersonaDeMina(page, "conductor_mina", "94");
  await crear("equipos", {
    placa_codigo: PLACA,
    tipo: "VOLQUETE",
    tipo_medidor: "horometro",
    conductor_nombre: persona.nombre,
    conductor_dni: persona.dni,
  });
  return entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, { viewport: VIEWPORT });
}

async function irA(p: Page, entrada: "Mi jornada" | "IPERC") {
  await p.getByRole("button", { name: "Mostrar menú" }).click();
  await p.locator("[data-menu-lateral] nav").getByRole("button", { name: entrada }).click();
  await expect(
    entrada === "IPERC"
      ? p.getByRole("button", { name: "Llenar IPERC" })
      : p.getByRole("heading", { name: "Tu jornada, en este orden" })
  ).toBeVisible({ timeout: 20_000 });
}

const fatiga = (p: Page) => p.getByRole("dialog", { name: "Fatiga y somnolencia" });

/** El test completo, con la unidad asignada ya puesta. Deja la pantalla en el resultado. */
async function llenarFatiga(p: Page, conSueno = false) {
  await p.getByRole("button", { name: "Empezar fatiga" }).click({ timeout: 30_000 });
  const f = fatiga(p);
  await expect(f.getByText(`Es tu unidad asignada: ${PLACA}`)).toBeVisible({ timeout: 20_000 });
  await f.getByRole("button", { name: "Empezar", exact: true }).click();
  for (let n = 1; n <= 8; n++) {
    await expect(f.getByText(`Pregunta ${n} de 8`)).toBeVisible();
    const si = n === 1 || (n === 2 && conSueno);
    await f.getByRole("button", { name: si ? "Sí" : "No", exact: true }).click();
    if (n === 8) await f.getByRole("button", { name: "Revisar", exact: true }).click();
  }
  await f.getByRole("button", { name: "Enviar test" }).click();
  await expect(f.getByRole("button", { name: "Terminar" })).toBeVisible({ timeout: 20_000 });
}

async function llenarChecklist(p: Page, espejos: "Bien" | "Malo") {
  await abrirChecklist(p);
  const c = checklist(p);
  await expect(c.getByText(`Es tu unidad asignada: ${PLACA}`)).toBeVisible({ timeout: 20_000 });
  await c.getByRole("button", { name: "Empezar", exact: true }).click();
  await expect(c.getByRole("heading", { name: "Preguntas" })).toBeVisible({ timeout: 20_000 });
  await responder(p, "Frenos", "Bien");
  await responder(p, "Espejos", espejos);
  await revisarYEnviar(p);
  await c.getByRole("button", { name: "Terminar" }).click({ timeout: 20_000 });
}

const iperc = (p: Page) => p.getByRole("dialog", { name: "IPERC continuo" });

/** Todo en regla: solo le falta firmar. Deja la pantalla en «enviado». */
async function llenarIperc(p: Page) {
  await p.getByRole("button", { name: "Llenar IPERC" }).click({ timeout: 20_000 });
  const d = iperc(p);
  const seguir = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await d.getByRole("button", { name: /Carguío y transporte/ }).click();
  await seguir();
  await d.getByLabel("Lugar", { exact: true }).fill("Cantera Norte");
  await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
  await d
    .getByRole("group", { name: "¿Requiere PETAR?" })
    .getByRole("button", { name: "No" })
    .click();
  await seguir();
  await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
  await seguir();
  await d
    .getByRole("region", { name: "Riesgos críticos" })
    .getByRole("button", { name: "Equipos móviles pesados" })
    .click();
  await seguir();
  await d
    .getByRole("region", { name: "Verificación del EPP" })
    .getByRole("button", { name: "Casco" })
    .click();
  await seguir();
  for (const bloque of ["Orden y limpieza", "Herramientas y equipos"]) {
    await expect(d.getByRole("heading", { name: bloque })).toBeVisible();
    for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
    await seguir();
  }
  await d.getByRole("button", { name: "Enviar IPERC" }).click();
  await expect(d.getByRole("button", { name: "Terminar" })).toBeVisible({ timeout: 20_000 });
}

async function firmar(p: Page) {
  const lienzo = p.locator("canvas#firma-dibujada");
  await lienzo.scrollIntoViewIfNeeded();
  const caja = await lienzo.boundingBox();
  if (!caja) throw new Error("No se ve el área de la firma");
  await p.mouse.move(caja.x + caja.width * 0.2, caja.y + caja.height * 0.5);
  await p.mouse.down();
  await p.mouse.move(caja.x + caja.width * 0.5, caja.y + caja.height * 0.2, { steps: 6 });
  await p.mouse.move(caja.x + caja.width * 0.8, caja.y + caja.height * 0.7, { steps: 6 });
  await p.mouse.up();
  await p.getByRole("button", { name: "Guardar firma dibujada" }).click();
}

const cuantos = async (p: Page, ruta: string) => {
  const r = await p.request.get(`/api/erp/${ruta}?pageSize=10`);
  return ((await r.json()).data ?? []).length as number;
};
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);

test("sin haber abierto nada antes, llena su jornada sin señal, no se le pide otra vez y llega una sola vez @celular", async ({
  page,
  request,
  browser,
  browserName,
}, info) => {
  // El WebKit de las pruebas corre sin service worker (ver playwright.config.ts), y aquí se prueba lo que él guarda.
  test.skip(browserName === "webkit", "sin service worker no hay formatos ni tareas guardados");
  test.setTimeout(300_000);
  const { contexto, pagina } = await conductor(page, request, browser);
  const foto = async (nombre: string) =>
    info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
  try {
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(
        () =>
          pagina.evaluate(async () => {
            const cache = await caches.open("erp-catalogos-v1");
            const rutas = (await cache.keys()).map((r) => new URL(r.url).pathname);
            return (
              rutas.some((r) => /\/checklists\/plantillas\/\d+$/.test(r)) &&
              rutas.includes("/api/erp/checklists/unidades") &&
              rutas.includes("/api/erp/iperc/para-llenar") &&
              Object.keys(localStorage).some((k) => k.startsWith("mincore.reglasSalida."))
            );
          }),
        { timeout: 60_000 }
      )
      .toBe(true);

    await contexto.setOffline(true);
    await llenarFatiga(pagina);
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    await llenarChecklist(pagina, "Bien");
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toContainText(
      "Falta enviar"
    );

    // Sale, vuelve y hasta recarga la app: lo que llenó sigue hecho y no se le ofrece de nuevo.
    await irA(pagina, "IPERC");
    await llenarIperc(pagina);
    await iperc(pagina).getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("Falta enviar", { exact: true })).toBeVisible();
    await expect(pagina.getByText("Cargando…")).toHaveCount(0);
    await sinDesborde(pagina);
    await foto("1-mis-iperc-sin-senal");
    await pagina.reload();
    await irA(pagina, "Mi jornada");
    await expect(pagina.getByRole("button", { name: "Fatiga y somnolencia" })).toContainText(
      "falta enviar"
    );
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toContainText(
      "Guardado en tu teléfono"
    );
    await expect(pagina.getByRole("button", { name: /^Empezar/ })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: /^Firmar/ })).toHaveCount(0);
    await sinDesborde(pagina);
    await foto("2-mi-jornada-sin-senal");

    await contexto.setOffline(false);
    // Tras recargar sin red, el Firefox de las pruebas no avisa que volvió la señal: la app lo nota en su repaso de cada
    // minuto (useEnVivo), y recién ahí envía.
    for (const ruta of ["fatiga", "checklists", "iperc"]) {
      await expect.poll(() => cuantos(pagina, ruta), { timeout: 120_000 }).toBe(1);
    }
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 60_000 });

    // La fatiga que no se pudo firmar sin señal se firma desde aquí.
    await pagina.getByRole("button", { name: /^Firmar la fatiga/ }).click();
    await foto("3-firmar-la-fatiga");
    await firmar(pagina);
    await expect(pagina.getByText("Falta tu firma en la fatiga")).toHaveCount(0, {
      timeout: 20_000,
    });
    for (const ruta of ["fatiga", "checklists", "iperc"]) {
      expect(await cuantos(pagina, ruta), ruta).toBe(1);
    }
  } finally {
    await contexto.close();
  }
});

test("«Hoy no conduces» sin señal sigue mandando al salir y volver, y el IPERC no dice que puede empezar @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const { contexto, pagina } = await conductor(page, request, browser);
  const foto = async (nombre: string) =>
    info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
  try {
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    // Las dos pantallas abiertas una vez con señal: en WebKit no hay service worker que las guarde.
    await irA(pagina, "IPERC");
    await irA(pagina, "Mi jornada");

    await contexto.setOffline(true);
    await llenarFatiga(pagina, true);
    const aviso = pagina.getByRole("alert").filter({ hasText: "Hoy no conduces" });
    await expect(fatiga(pagina).getByText(/Avísale tú a tu líder/)).toBeVisible();
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    await expect(aviso).toContainText("Avísale tú a tu líder");

    await irA(pagina, "IPERC");
    await irA(pagina, "Mi jornada");
    await expect(aviso).toBeVisible();
    await expect(aviso).not.toContainText("Se avisó");
    await expect(pagina.getByRole("button", { name: /^Empezar/ })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toBeDisabled();
    await sinDesborde(pagina);
    await foto("1-no-conduce-sin-senal");

    await contexto.setOffline(false);
    await expect.poll(() => cuantos(pagina, "fatiga"), { timeout: 60_000 }).toBe(1);
    await expect(aviso).toContainText("Se avisó a tu líder", { timeout: 60_000 });

    await irA(pagina, "IPERC");
    await llenarIperc(pagina);
    const d = iperc(pagina);
    await expect(d.getByText("No empieces la tarea")).toBeVisible();
    await expect(d.getByText("Tu test de fatiga: hoy no conduces")).toBeVisible();
    await firmar(pagina);
    await expect(d.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    await d.getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("No empieces la tarea")).toBeVisible();
    await expect(pagina.getByText("Puedes empezar la tarea")).toHaveCount(0);
    await sinDesborde(pagina);
    await foto("2-iperc-no-conduce");
  } finally {
    await contexto.close();
  }
});

test("con la salida por autorizar o rechazada el IPERC no dice que puede empezar, y cambia solo @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const { contexto, pagina } = await conductor(page, request, browser);
  try {
    await llenarFatiga(pagina);
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    await llenarChecklist(pagina, "Malo");
    await expect(pagina.getByText("Esperando autorización").first()).toBeVisible({
      timeout: 20_000,
    });

    await irA(pagina, "IPERC");
    await llenarIperc(pagina);
    const d = iperc(pagina);
    await firmar(pagina);
    await expect(d.getByText("Todavía no empieces la tarea")).toBeVisible({ timeout: 20_000 });
    await expect(d.getByText(`Falta que autoricen la salida de ${PLACA}`)).toBeVisible();
    await d.getByRole("button", { name: "Terminar" }).click();

    const { data } = await (await page.request.get("/api/erp/checklists?pageSize=5")).json();
    const decidir = await page.request.patch(`/api/erp/checklists/${data[0].id}/salida`, {
      data: { autoriza: false, motivo: "Falta el espejo derecho" },
    });
    expect(decidir.status(), await decidir.text()).toBe(200);
    await expect(pagina.getByText(`No autorizaron la salida de ${PLACA}`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(pagina.getByText("Puedes empezar la tarea")).toHaveCount(0);
    await sinDesborde(pagina);
    await info.attach("1-salida-rechazada", {
      body: await pagina.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contexto.close();
  }
});
