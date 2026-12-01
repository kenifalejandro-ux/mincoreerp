/** e2e/mantenimiento-preventivo-historial.spec.ts
 *
 * El historial de servicios del panel de un equipo (M9), con empresas que tienen SOLO Mantenimiento:
 *
 * 1. Cuenta lo que pasó; anular pide motivo, no se duplica y recalcula el estado.
 * 2. La posición en el ciclo se ofrece solo si el nivel se repite y viaja tal como se eligió.
 * 3. Si no carga, se dice y se reintenta; sin señal no se pierde el motivo.
 * 4. Otra persona, respuestas tardías y cambios mientras hay una ventana abierta.
 * 5. Cabe en celular, tablet y laptop.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page, type Route } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import {
  alEcosistema,
  API,
  aResumen,
  aviso,
  boton,
  crear,
  enviar,
  equipo,
  fila,
  focoEnElPanel,
  formulario,
  lecturaEscrita,
  panel,
  parte,
  pasoMarcado,
  plan,
  sembrar,
  SERVICIOS,
  serviciosDe,
  verEquipo,
  vigilar,
} from "./fixtures/preventivo";

const HISTORIAL = /\/preventivo\/equipos\/\d+\/servicios$/;
const ANULAR = /\/preventivo\/servicios\/\d+\/anular$/;

const historial = (page: Page) => parte(page, "Servicios registrados");
const filas = (page: Page) => historial(page).getByRole("listitem");
const botonesDeAnular = (page: Page) => historial(page).getByRole("button", { name: /^Anular/ });
const anularDe = (page: Page, nivel: number, lectura: string) =>
  historial(page).getByRole("button", { name: `Anular el MP${nivel} a ${lectura}`, exact: true });
const dialogo = (page: Page) => page.getByRole("dialog", { name: "Anular servicio" });
const motivo = (page: Page) => dialogo(page).getByLabel("Motivo");
const confirmar = (page: Page) =>
  dialogo(page).getByRole("button", { name: /^Anular servicio|^Anulando/ });
const posicion = (page: Page) => formulario(page).getByLabel(/^Posición en el ciclo/);
const nivelHecho = (page: Page) => formulario(page).getByLabel("Nivel que se hizo");

const otroServicio = (page: Page, equipo_id: number, datos: Record<string, unknown>) =>
  crear(page, "/preventivo/servicios", {
    cliente_uuid: randomUUID(),
    equipo_id,
    hecho_en: "2026-02-10T12:00:00Z",
    ...datos,
  });
const anularPorApi = async (page: Page, id: number, porQue: string) => {
  const r = await page.request.patch(`${API}/preventivo/servicios/${id}/anular`, {
    data: { motivo: porQue },
  });
  expect(r.status(), await r.text()).toBe(200);
};
const planes = async (page: Page) =>
  (await (await page.request.get(`${API}/planes`)).json()).planes as {
    id: number;
    tipo_equipo: string;
    version: number;
  }[];

/** Retiene las respuestas que calcen hasta llamar a `soltar`. */
async function retener(page: Page, url: RegExp, soloLaPrimera = false) {
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  let vistas = 0;
  await page.route(url, async (r: Route) => {
    if (soloLaPrimera && vistas++ > 0) return r.continue();
    await espera;
    await r.continue();
  });
  return soltar;
}

async function empezar(
  page: Page,
  empresa: Awaited<ReturnType<typeof crearEmpresaSola>>,
  extra: (ids: Awaited<ReturnType<typeof sembrar>>) => Promise<void> = async () => {}
) {
  let ids = { alDia: 0, proximo: 0, vencido: 0, nuevo: 0 };
  await alEcosistema(page, empresa, async () => {
    ids = await sembrar(page);
    await extra(ids);
  });
  await aResumen(page);
  return ids;
}

test("el historial cuenta lo que pasó y anular recalcula, una sola vez", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-historial");
  const ids = await empezar(page, empresa, async (i) => {
    await otroServicio(page, i.vencido, {
      nivel: 2,
      lectura: 1250.5,
      observacion: "Se cambió el filtro de aire",
    });
  });
  const fallos = vigilar(page);
  const envios: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH" && ANULAR.test(r.url())) envios.push(r.url());
  });

  await verEquipo(page, "VENCIDO").click();
  // El más reciente primero.
  await expect(filas(page)).toHaveText([
    /MP2.*a 1,250\.5 h.*10\/02\/2026.*Registrado por .+Se cambió el filtro de aire/,
    /MP1.*a 1,000 h.*10\/01\/2026.*Registrado por /,
  ]);
  await expect(historial(page)).toContainText("Nuevo");

  // Teclado: abre, no sale de la ventana y Escape devuelve el foco sin cerrar el panel.
  await anularDe(page, 2, "1,250.5 h").press("Enter");
  await expect(motivo(page)).toBeFocused();
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press(i % 3 === 2 ? "Shift+Tab" : "Tab");
    expect(
      await dialogo(page).evaluate((d) => d.contains(document.activeElement)),
      `Tab ${i}`
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialogo(page)).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await expect(anularDe(page, 2, "1,250.5 h")).toBeFocused();

  await anularDe(page, 2, "1,250.5 h").click();
  await expect(dialogo(page)).toContainText(/MP2 a 1,250\.5 h.*la lectura que dejó también/);
  for (const corto of ["", "   ", "no"]) {
    await motivo(page).fill(corto);
    await confirmar(page).click();
    await expect(dialogo(page).getByRole("alert"), `«${corto}»`).toContainText("motivo");
  }
  expect(envios).toHaveLength(0);
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(filas(page).first()).not.toContainText("Anulado");

  await anularDe(page, 2, "1,250.5 h").click();
  await motivo(page).fill("  Equipo equivocado  ");
  await confirmar(page).dblclick();
  await expect(dialogo(page)).toHaveCount(0);
  await expect(filas(page).first()).toContainText(/Anulado.*por .+: Equipo equivocado/);
  expect(envios, "una sola anulación").toHaveLength(1);
  await expect(botonesDeAnular(page)).toHaveCount(1);
  await expect(aviso(page)).toContainText("MP2 vencido: pasó 150 h");
  await expect(parte(page, "Lectura actual")).toContainText("Último MP: 1,000");
  await expect.poll(() => focoEnElPanel(page), "el foco sigue en el panel").toBe(true);
  const guardados = (await serviciosDe(page, ids.vencido)) as unknown as {
    lectura: number;
    anulado_en: string | null;
  }[];
  expect(guardados.map((s) => [s.lectura, s.anulado_en !== null])).toEqual([
    [1250.5, true],
    [1000, false],
  ]);

  // Sin ninguno que cuente, el equipo vuelve a quedar sin datos.
  await anularDe(page, 1, "1,000 h").click();
  await motivo(page).fill("Nunca se hizo");
  await confirmar(page).click();
  await expect(aviso(page)).toContainText("Sin un servicio registrado");
  await expect(filas(page).filter({ hasText: "Anulado" })).toHaveCount(2);
  await expect(botonesDeAnular(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(fila(page, "VENCIDO")).toContainText("Sin datos");
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("la posición en el ciclo se ofrece si el nivel se repite y viaja como se eligió", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-posicion");
  const ids = await empezar(page, empresa, async () => {
    await equipo(page, { placa_codigo: "EN-KM", tipo: "Camioneta", medidor: "odometro" });
    await plan(page, "Camioneta", { medida: "odometro", intervalo: 5000 });
  });
  const envios: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && SERVICIOS.test(r.url())) envios.push(r.postDataJSON());
  });

  await boton(page, "NUEVO").click();
  await expect(posicion(page).locator("option")).toHaveText([
    "La que toca",
    "1 de 4 (a las 250 h del ciclo)",
    "3 de 4 (a las 750 h del ciclo)",
  ]);
  await posicion(page).selectOption("2");
  for (const unico of ["2", "3"]) {
    await nivelHecho(page).selectOption(unico);
    await expect(posicion(page)).toHaveCount(0);
  }
  // Al volver a un nivel repetido no queda la posición elegida antes.
  await nivelHecho(page).selectOption("1");
  await expect(posicion(page)).toHaveValue("");
  await posicion(page).selectOption("2");
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  expect(envios.at(-1)).toMatchObject({ nivel: 1, paso: 2 });
  await verEquipo(page, "NUEVO").click();
  await expect.poll(() => pasoMarcado(page), "toca la cuarta").toBe(3);
  await page.keyboard.press("Escape");

  // La primera posición (0) también viaja; sin elegir, no viaja ninguna.
  await boton(page, "NUEVO").click();
  await nivelHecho(page).selectOption("1");
  await posicion(page).selectOption("0");
  await lecturaEscrita(page).fill("300");
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  expect(envios.at(-1)).toHaveProperty("paso", 0);
  await boton(page, "NUEVO").click();
  await lecturaEscrita(page).fill("550");
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  expect(envios.at(-1)).not.toHaveProperty("paso");
  expect(await serviciosDe(page, ids.nuevo)).toHaveLength(3);

  await boton(page, "EN-KM").click();
  await expect(posicion(page).locator("option").nth(1)).toHaveText(
    "1 de 4 (a los 5,000 km del ciclo)"
  );
  await page.keyboard.press("Escape");

  // Otra persona cambia el ciclo con el formulario abierto: se rechaza con motivo y al reabrir está al día.
  await boton(page, "AL-DIA").click();
  await nivelHecho(page).selectOption("1");
  await posicion(page).selectOption("2");
  const suyo = (await planes(page)).find((p) => p.tipo_equipo === "Volquete")!;
  const cambio = await page.request.put(`${API}/planes/${suyo.id}`, {
    data: {
      tipo_equipo: "Volquete",
      medida: "horometro",
      intervalo: 250,
      aviso_antes: 25,
      ciclo: [1, 1, 2, 3],
      niveles: { "1": { tareas: ["a"] }, "2": { tareas: ["b"] }, "3": { tareas: ["c"] } },
      version: suyo.version,
    },
  });
  expect(cambio.status(), await cambio.text()).toBe(200);
  await lecturaEscrita(page).fill("1150");
  await enviar(page).click();
  await expect(formulario(page).getByRole("alert")).toContainText("posición del ciclo");
  await expect(lecturaEscrita(page)).toHaveValue("1150");
  await formulario(page).getByRole("button", { name: "Cancelar" }).click();
  await boton(page, "AL-DIA").click();
  await nivelHecho(page).selectOption("1");
  await expect(posicion(page).locator("option")).toHaveText(["La que toca", /^1 de 4/, /^2 de 4/]);
});

test("si el historial no carga se dice; sin señal no se pierde el motivo", async ({
  page,
  request,
  context,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-hist-fallo");
  const ids = await empezar(page, empresa);

  await page.route(HISTORIAL, (r) => r.abort());
  await verEquipo(page, "VENCIDO").click();
  await expect(historial(page).getByRole("alert")).toContainText("No se pudo cargar el historial");
  await expect(historial(page)).not.toContainText("Todavía no hay");
  await expect(historial(page)).not.toContainText("Cargando");
  await page.unroute(HISTORIAL);
  await historial(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(filas(page)).toHaveCount(1);
  await expect(historial(page).getByRole("alert")).toHaveCount(0);
  await expect.poll(() => focoEnElPanel(page), "tras reintentar").toBe(true);

  await anularDe(page, 1, "1,000 h").click();
  await context.setOffline(true);
  await motivo(page).fill("Dato mal escrito");
  await confirmar(page).click();
  await expect(dialogo(page).getByRole("alert")).toContainText("Sin conexión");
  await expect(motivo(page)).toHaveValue("Dato mal escrito");
  await expect(panel(page).getByText("puede estar atrasado")).toHaveCount(0);
  await context.setOffline(false);
  await confirmar(page).click();
  await expect(dialogo(page)).toHaveCount(0);
  await expect(filas(page).first()).toContainText("Dato mal escrito");
  await page.keyboard.press("Escape");

  // Se anula pero el historial no se puede releer, y reintentar tarda: lo viejo no se puede anular.
  await verEquipo(page, "PROXIMO").click();
  await anularDe(page, 1, "1,000 h").click();
  await page.route(HISTORIAL, (r) => r.abort());
  await motivo(page).fill("Sin releer");
  await confirmar(page).click();
  await expect(historial(page).getByRole("alert")).toContainText("No se pudo cargar");
  await expect(botonesDeAnular(page)).toHaveCount(0);
  await page.unroute(HISTORIAL);
  const soltarReintento = await retener(page, HISTORIAL);
  await historial(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(historial(page).getByRole("status")).toHaveText("Actualizando…");
  await expect(botonesDeAnular(page)).toHaveCount(0);
  soltarReintento();
  await expect(filas(page).first()).toContainText("Sin releer");
  await expect(historial(page).getByRole("status")).toHaveCount(0);
  await page.unroute(HISTORIAL);
  await page.keyboard.press("Escape");

  // La respuesta tardía de un equipo no pisa el historial de otro.
  const soltar = await retener(page, new RegExp(`/equipos/${ids.alDia}/servicios$`));
  await verEquipo(page, "AL-DIA").click();
  await expect(historial(page)).toContainText("Cargando");
  await page.keyboard.press("Escape");
  await verEquipo(page, "VENCIDO").click();
  await expect(filas(page)).toHaveCount(1);
  const tardia = page.waitForResponse((r) => r.url().includes(`/equipos/${ids.alDia}/`));
  soltar();
  await tardia;
  await expect(filas(page).first()).toContainText("Dato mal escrito");
  await page.keyboard.press("Escape");

  // Una lectura anulada desde la ficha de la unidad (otro módulo): se avisa y el servicio se puede anular.
  await page.route(HISTORIAL, async (r) => {
    const respuesta = await r.fetch();
    const cuerpo = await respuesta.json();
    cuerpo.servicios[0].lectura_anulada = true;
    await r.fulfill({ response: respuesta, json: cuerpo });
  });
  await verEquipo(page, "AL-DIA").click();
  await expect(filas(page).first()).toContainText(/Lectura anulada.*no cuenta/);
  await expect(botonesDeAnular(page)).toHaveCount(1);
});

test("otra persona y las respuestas tardías no engañan ni cierran lo que no toca", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-hist-dos");
  const ids = await empezar(page, empresa, async (i) => {
    await otroServicio(page, i.vencido, { nivel: 2, lectura: 1250 });
    await otroServicio(page, i.proximo, { nivel: 2, lectura: 1230 });
    await equipo(page, { placa_codigo: "H-9", tipo: "Horno", lectura: 10 });
    await plan(page, "Horno");
  });

  // Otra persona lo anula con la ventana abierta.
  await verEquipo(page, "VENCIDO").click();
  await anularDe(page, 2, "1,250 h").click();
  const primero = ((await serviciosDe(page, ids.vencido)) as unknown as { id: number }[])[0];
  await anularPorApi(page, primero.id, "Lo anuló otra persona");
  await motivo(page).fill("Yo también");
  await confirmar(page).click();
  await expect(dialogo(page).getByRole("alert")).toContainText("ya está anulado");
  await dialogo(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(filas(page).first()).toContainText("Lo anuló otra persona");
  await expect(aviso(page)).toContainText("MP2 vencido");
  await expect.poll(() => focoEnElPanel(page), "tras el rechazo").toBe(true);

  // Si el historial tarda más que el resto, no se presenta lo viejo como actual.
  const soltarHistorial = await retener(page, HISTORIAL);
  await anularDe(page, 1, "1,000 h").click();
  await motivo(page).fill("Con la red lenta");
  await confirmar(page).click();
  await expect(aviso(page)).toContainText("Sin un servicio registrado");
  await expect
    .soft(historial(page), "avisa que el historial se está leyendo")
    .toContainText(/Actualizando|Cargando/, { timeout: 2_000 });
  soltarHistorial();
  await expect(filas(page).filter({ hasText: "Con la red lenta" })).toHaveCount(1);
  await page.unroute(HISTORIAL);
  await page.keyboard.press("Escape");

  // La respuesta tardía de una anulación no cierra la ventana que se abrió después.
  await verEquipo(page, "PROXIMO").click();
  const soltarAnulacion = await retener(page, ANULAR, true);
  await anularDe(page, 2, "1,230 h").click();
  await motivo(page).fill("La primera");
  await confirmar(page).click();
  await page.keyboard.press("Escape");
  await anularDe(page, 1, "1,000 h").click();
  await motivo(page).fill("Escribiendo la segunda");
  const llego = page.waitForResponse((r) => ANULAR.test(r.url()));
  soltarAnulacion();
  await llego;
  await expect(filas(page).first()).toContainText("La primera");
  await expect.soft(dialogo(page), "la segunda ventana sigue abierta").toBeVisible();
  await page.unroute(ANULAR);
  if (await dialogo(page).isVisible()) await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);

  // Quitan el plan con la ventana abierta: se anula igual y el panel no se reabre solo más tarde.
  await verEquipo(page, "AL-DIA").click();
  await anularDe(page, 1, "1,000 h").click();
  const suyo = (await planes(page)).find((p) => p.tipo_equipo === "Volquete")!;
  expect((await page.request.delete(`${API}/planes/${suyo.id}`)).status()).toBe(200);
  await motivo(page).fill("Sin plan");
  await confirmar(page).click();
  await expect(dialogo(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  await plan(page, "Volquete");
  await boton(page, "H-9").click();
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  await expect(fila(page, "AL-DIA")).toBeVisible();
  await expect.soft(panel(page), "el panel no se abre solo").toHaveCount(0);
});

test("el historial y la ventana de anular caben en celular, tablet y laptop", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "pm-hist-medidas");
  const ids = await empezar(page, empresa, async (i) => {
    await otroServicio(page, i.vencido, {
      nivel: 2,
      lectura: 1250,
      observacion: "o".repeat(300),
    });
  });
  const ultimo = ((await serviciosDe(page, ids.vencido)) as unknown as { id: number }[])[0];
  await anularPorApi(page, ultimo.id, "m".repeat(300));
  for (const [ancho, alto] of [
    [360, 640],
    [393, 851],
    [768, 1024],
    [1024, 600],
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width: 1366, height: 900 });
    await aResumen(page);
    await page.setViewportSize({ width: ancho, height: alto });
    await verEquipo(page, "VENCIDO").click();
    await expect(filas(page)).toHaveCount(2);
    const medidas = await panel(page).evaluate((hoja) => {
      const marco = hoja.lastElementChild as HTMLElement;
      const limite = marco.getBoundingClientRect().right + 1;
      return {
        sobra: marco.scrollWidth - marco.clientWidth,
        fuera: [...marco.querySelectorAll<HTMLElement>("*")].filter(
          (el) => el.getBoundingClientRect().right > limite
        ).length,
      };
    });
    expect.soft(medidas.sobra, `${ancho}: desplazamiento lateral`).toBe(0);
    expect.soft(medidas.fuera, `${ancho}: piezas fuera del panel`).toBe(0);
    const alturas = await botonesDeAnular(page).first().boundingBox();
    if (ancho < 640) expect.soft(alturas!.height, `${ancho}: táctil`).toBeGreaterThanOrEqual(44);
    await botonesDeAnular(page).first().click();
    await motivo(page).fill("n".repeat(300));
    await expect(confirmar(page)).toBeInViewport();
    await expect(dialogo(page).getByRole("button", { name: "Cancelar" })).toBeInViewport();
    expect
      .soft(await dialogo(page).evaluate((d) => d.scrollWidth - d.clientWidth), `${ancho}: ventana`)
      .toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  }
});
