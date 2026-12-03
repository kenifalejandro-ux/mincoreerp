/** e2e/mantenimiento-preventivo-preparacion.spec.ts
 *
 * «Próximos 7 días» y «Por registrar» del calendario del preventivo (M10, PR 4), en el navegador:
 *
 * 1. La preparación: listo, con restricción, atrasado, vencido y sin programar, en su orden y hasta 7 días.
 * 2. Una orden completada espera su servicio: sale de las demás listas, el formulario abre con lo de la orden y,
 *    al registrar, deja de esperar.
 * 3. Rechazos y sin señal al registrar; lecturas posteriores a la orden.
 * 4. El plan cambia o se quita entre programar y registrar.
 * 5. Lectura, sin Órdenes de trabajo, celular y el día de Lima.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import {
  alEcosistema,
  API,
  crear,
  cuando,
  dni,
  entradaDelMenu,
  enviar,
  equipo,
  formulario,
  lecturaEscrita,
  marca,
  panel,
  pestana,
  plan,
  sembrar,
  servicio,
  SERVICIOS,
  vigilar,
} from "./fixtures/preventivo";

const MODULOS = ["mantenimiento", "ordenes_trabajo"];
const ORDENES = "/api/erp/ordenes_trabajo";

const dia = (mas = 0) =>
  new Date(Date.now() + mas * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });
const ddmm = (fecha: string) => `${fecha.slice(8)}/${fecha.slice(5, 7)}`;

const region = (page: Page) => page.getByRole("region", { name: "Calendario del preventivo" });
const celda = (page: Page, fecha: string) => page.getByRole("gridcell", { name: fecha });
const porRegistrar = (page: Page) => page.getByRole("region", { name: "Por registrar" });
/** La placa con mayúsculas tal cual y sin letras pegadas (el nivel va antes, sin espacio): «RESTR» no es «Con restricción». */
const delEquipo = (placa: string) => new RegExp(`(?<![A-Z-])${placa}(?![A-Z0-9-])`);
const filaPorRegistrar = (page: Page, placa: string) =>
  porRegistrar(page)
    .getByRole("listitem")
    .filter({ hasText: delEquipo(placa) });
const porProgramar = (page: Page) => page.getByRole("region", { name: "Por programar" });
const preparacion = (page: Page) => page.getByRole("region", { name: "Próximos 7 días" });
const filaPrep = (page: Page, placa: string) =>
  preparacion(page)
    .getByRole("listitem")
    .filter({ hasText: delEquipo(placa) });
const botonRegistrar = (page: Page, placa: string) =>
  porRegistrar(page).getByRole("button", { name: `Registrar el servicio de ${placa}` });
const siguiente = (page: Page) => page.getByRole("button", { name: "Semanas siguientes" });
const botonHoy = (page: Page) => region(page).getByRole("button", { name: "Hoy", exact: true });

const alCalendario = async (page: Page) => {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Calendario").click();
  await expect(region(page)).toBeVisible();
  await expect(celda(page, dia())).toBeVisible();
};
/** Sale y vuelve a entrar para leer de nuevo lo que cambió fuera de la pantalla. */
const releer = async (page: Page) => {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await alCalendario(page);
};

async function volquete(page: Page, placa: string, lectura: number, tipo = "Volquete") {
  const id = await equipo(page, { placa_codigo: placa, tipo, lectura });
  await servicio(page, id, 1000);
  return id;
}
const programar = async (page: Page, equipo_id: number, fecha: string, extra = {}) => {
  const r = await page.request.post(`${API}/preventivo/programaciones`, {
    data: {
      cliente_uuid: randomUUID(),
      equipo_id,
      fecha,
      hora: "07:30",
      lugar: "Taller",
      duracion_horas: 4,
      ...extra,
    },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as { orden_trabajo_id: number };
};
const completar = async (page: Page, orden: number) => {
  for (const estado of ["en_progreso", "completada"]) {
    const r = await page.request.patch(`${ORDENES}/${orden}/estado`, { data: { estado } });
    expect(r.status(), await r.text()).toBe(200);
  }
};
/** Un equipo con su orden de preventivo programada para hoy+1 y ya completada. */
async function conOrdenCompletada(page: Page, placa: string, lectura = 1240, tipo = "Volquete") {
  const id = await volquete(page, placa, lectura, tipo);
  const { orden_trabajo_id } = await programar(page, id, dia(1));
  await completar(page, orden_trabajo_id);
  return { id, orden: orden_trabajo_id };
}
const alta = async (page: Page, rol: string, m: string) => {
  const r = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `${rol} ${m}`, dni: dni(), password: `Clave-${m}-9x`, rol },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()).id as string;
};
/** Una hora «AAAA-MM-DDTHH:mm» del navegador, como instante ISO. */
const localAIso = (page: Page, local: string) =>
  page.evaluate((l) => new Date(l).toISOString(), local);

test("la preparación de la semana: listo, con restricción, atrasado, vencido y sin programar", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prep-semana");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    const mecanico = await alta(page, "mecanico", m);
    const listo = await volquete(page, "LISTO", 1100);
    const restr = await volquete(page, "RESTR", 1100);
    const borde = await volquete(page, "BORDE", 1100);
    const fuera = await volquete(page, "FUERA", 1100);
    const atras = await volquete(page, "ATRAS", 1100);
    await volquete(page, "PROXE", 1235);
    await programar(page, listo, dia(2), { asignado_a: mecanico });
    await programar(page, restr, dia(3));
    await programar(page, borde, dia(7));
    await programar(page, fuera, dia(8));
    const { orden_trabajo_id } = await programar(page, atras, dia(1));
    const put = await page.request.put(`${ORDENES}/${orden_trabajo_id}`, {
      data: {
        titulo: "MP2 atrasado",
        tipo: "preventivo",
        prioridad: "media",
        fecha_programada: dia(-5),
      },
    });
    expect(put.status(), await put.text()).toBe(200);
  });
  const fallos = vigilar(page);
  await alCalendario(page);

  // En su orden: lo atrasado primero, y dentro del día lo programado antes que lo sin programar.
  await expect(preparacion(page).getByRole("listitem")).toHaveCount(6);
  const orden = await preparacion(page).getByRole("listitem").allInnerTexts();
  expect(orden.map((t) => /ATRAS|VENCIDO|LISTO|PROXE|RESTR|BORDE/.exec(t)?.[0])).toEqual([
    "ATRAS",
    "VENCIDO",
    "LISTO",
    "PROXE",
    "RESTR",
    "BORDE",
  ]);
  await expect(filaPrep(page, "ATRAS")).toContainText("Atrasado · sigue abierto");
  await expect(filaPrep(page, "VENCIDO")).toContainText("Vencido · sin programar");
  await expect(filaPrep(page, "LISTO")).toContainText("Listo");
  await expect(filaPrep(page, "LISTO")).toContainText(`mecanico ${m}`);
  await expect(filaPrep(page, "LISTO")).toContainText(`${ddmm(dia(2))} · 07:30`);
  await expect(filaPrep(page, "PROXE")).toContainText("Sin programar");
  await expect(filaPrep(page, "RESTR")).toContainText("Con restricción");
  await expect(filaPrep(page, "RESTR")).toContainText("falta mecánico");
  await expect(filaPrep(page, "BORDE")).toContainText("Con restricción");
  // Más allá de 7 días, el alquilado, el que no tiene cálculo y el que está lejos no entran.
  for (const fuera of ["FUERA", "PROXIMO", "NUEVO", "AL-DIA", "H-4"]) {
    await expect(filaPrep(page, fuera), fuera).toHaveCount(0);
  }
  await expect(preparacion(page)).toContainText("Nuevo");
  await expect(preparacion(page)).toContainText("Sin Almacén no se revisan los repuestos");

  // Tocar una fila abre el equipo.
  await filaPrep(page, "LISTO").getByRole("button").click();
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");

  // Con otras semanas a la vista, «Próximos 7 días» no se muestra (no tendría de dónde salir); al volver, sí.
  await siguiente(page).click();
  await expect(preparacion(page)).toHaveCount(0);
  await botonHoy(page).click();
  await expect(filaPrep(page, "LISTO")).toBeVisible();
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("una orden completada espera su servicio: sale de las otras listas, abre con lo suyo y al registrar se va", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prep-registrar");
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    id = (await conOrdenCompletada(page, "HECHO")).id;
  });
  const envios: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && SERVICIOS.test(r.url())) envios.push(r.postDataJSON());
  });
  await alCalendario(page);

  // Espera su servicio, y no se repite como vencido, por programar ni en la semana.
  await expect(filaPorRegistrar(page, "HECHO")).toContainText(`orden cerrada el ${ddmm(dia())}`);
  await expect(porProgramar(page).getByText("HECHO")).toHaveCount(0);
  await expect(filaPrep(page, "HECHO")).toHaveCount(0);
  await expect(region(page).getByRole("button", { name: /^HECHO/ })).toHaveCount(0);

  // Cerrar sin guardar deja todo igual y el foco vuelve al botón.
  await botonRegistrar(page, "HECHO").click();
  await expect(formulario(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(formulario(page)).toHaveCount(0);
  await expect(botonRegistrar(page, "HECHO")).toBeFocused();

  // Abre con el nivel de la orden y la hora de AHORA (la lectura propuesta es la actual: con la hora de cierre se
  // rechazaría si después anotaron lecturas mayores); la observación dice cuándo se cerró la orden.
  const antes = Date.now();
  await botonRegistrar(page, "HECHO").click();
  await expect(formulario(page).getByLabel("Nivel que se hizo")).toHaveValue("2");
  const mostrada = await cuando(page).inputValue();
  expect(Math.abs(Date.parse(await localAIso(page, mostrada)) - antes)).toBeLessThan(120_000);
  await expect(lecturaEscrita(page)).toHaveValue("1240");
  await expect(formulario(page).getByLabel(/^Observación/)).toHaveValue(
    /^Orden de trabajo cerrada el \d{2}\/\d{2}\/\d{4}/
  );
  await expect(formulario(page)).toContainText("Viene de la orden de trabajo que se cerró el");
  await expect(formulario(page)).toContainText("Se registra con la hora de ahora");
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);

  // Se mandó lo de la orden: su nivel y su posición del ciclo, con la hora de ahora.
  expect(envios).toHaveLength(1);
  expect(envios[0]).toMatchObject({ equipo_id: id, nivel: 2, paso: 1, lectura: 1240 });
  expect(Math.abs(Date.parse(envios[0].hecho_en as string) - antes)).toBeLessThan(120_000);
  expect(String(envios[0].observacion)).toMatch(/^Orden de trabajo cerrada el /);
  await expect(filaPorRegistrar(page, "HECHO")).toHaveCount(0);
  await expect(porRegistrar(page)).toHaveCount(0);
  // La fila que abrió el formulario ya no está: el foco no debe caer al cuerpo de la página.
  await expect
    .soft(page.locator("body"), "el foco cayó al cuerpo de la página al desaparecer la fila")
    .not.toBeFocused();
  // Ya cuenta: el equipo vuelve a ser uno al día y su próximo MP aparece en el calendario.
  await expect(
    celda(page, dia(25)).getByRole("button", { name: /^HECHO · MP1 · vence/ })
  ).toBeVisible();
});

test("si otra persona registró antes se avisa, y sin señal el reintento manda el mismo código", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prep-rechazo");
  const ids: Record<string, number> = {};
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    ids.otra = (await conOrdenCompletada(page, "OTRA")).id;
    ids.sin = (await conOrdenCompletada(page, "SINRED", 1245)).id;
  });
  await alCalendario(page);

  // Otra persona registra el mismo servicio mientras el formulario está abierto.
  await botonRegistrar(page, "OTRA").click();
  const otra = await page.request.post(`${API}/preventivo/servicios`, {
    data: {
      cliente_uuid: randomUUID(),
      equipo_id: ids.otra,
      nivel: 2,
      lectura: 1240,
      hecho_en: new Date().toISOString(),
    },
  });
  expect(otra.status(), await otra.text()).toBe(201);
  await enviar(page).click();
  await expect(formulario(page).getByRole("alert")).toContainText("ya está registrado");
  await expect(formulario(page)).toBeVisible();
  // La lista se releyó por detrás: lo que ya está atendido no sigue esperando.
  await formulario(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(filaPorRegistrar(page, "OTRA")).toHaveCount(0);

  // Sin señal: avisa, no pierde lo escrito y el reintento no duplica.
  const codigos: string[] = [];
  await page.route(SERVICIOS, async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    codigos.push(r.request().postDataJSON().cliente_uuid);
    if (codigos.length === 1) return r.abort("failed");
    await r.continue();
  });
  await botonRegistrar(page, "SINRED").click();
  await lecturaEscrita(page).fill("1246");
  await enviar(page).click();
  await expect(formulario(page).getByRole("alert")).toContainText("necesita señal");
  await expect(lecturaEscrita(page)).toHaveValue("1246");
  await enviar(page).click();
  await expect(formulario(page)).toHaveCount(0);
  expect(codigos).toHaveLength(2);
  expect(codigos[0]).toBe(codigos[1]);
  await expect(filaPorRegistrar(page, "SINRED")).toHaveCount(0);
  await page.unroute(SERVICIOS);
});

test("el formulario que abre con la hora de la orden se puede guardar aunque haya lecturas posteriores", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prep-lecturas");
  let id = 0;
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    id = (await conOrdenCompletada(page, "LECTURAS", 1230)).id;
    // Con el correr de los días siguen anotando el medidor, y cada lectura es mayor.
    for (const valor of [1232, 1235]) {
      const r = await page.request.post(`${API}/preventivo/equipos/${id}/lecturas`, {
        data: { valor },
      });
      expect(r.status(), await r.text()).toBe(201);
    }
  });
  await alCalendario(page);
  await botonRegistrar(page, "LECTURAS").click();
  await expect(lecturaEscrita(page)).toHaveValue("1235");
  await enviar(page).click();
  // Debe quedar guardado: quien registra no tiene por qué saber qué lecturas hubo después de cerrar la orden.
  await expect
    .soft(formulario(page), "el formulario precargado no se pudo guardar")
    .toHaveCount(0, { timeout: 5_000 });
});

test("si el plan cambia o se quita entre programar y registrar, no se promete lo que ya no vale", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prep-plan");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    await crear(page, "/planes", {
      tipo_equipo: "Camión",
      medida: "horometro",
      intervalo: 250,
      ciclo: [1, 2, 1, 3],
      niveles: { "1": { tareas: ["a"] }, "2": { tareas: ["b"] }, "3": { tareas: ["c"] } },
    });
    await conOrdenCompletada(page, "CAMBIA", 1240, "Camión");
  });
  const planes = (await (await page.request.get(`${API}/planes`)).json()).planes as {
    id: number;
    tipo_equipo: string;
    version: number;
  }[];
  const plan = planes.find((p) => p.tipo_equipo === "Camión")!;
  const cambiado = await page.request.put(`${API}/planes/${plan.id}`, {
    data: {
      tipo_equipo: "Camión",
      medida: "horometro",
      intervalo: 250,
      ciclo: [1],
      aviso_antes: 25,
      niveles: { "1": { tareas: ["a"] } },
      version: plan.version,
    },
  });
  expect(cambiado.status(), await cambiado.text()).toBe(200);
  await alCalendario(page);

  // El nivel de la orden (MP2) ya no está en el plan: el formulario abre con el que toca, con la hora de ahora,
  // y no puede decir que viene de la orden.
  await botonRegistrar(page, "CAMBIA").click();
  await expect(formulario(page).getByLabel("Nivel que se hizo")).toHaveValue("1");
  await expect
    .soft(formulario(page), "avisa que viene de la orden aunque ya no usa su nivel ni su hora")
    .not.toContainText("Viene de la orden de trabajo");
  await page.keyboard.press("Escape");

  // Sin plan, el equipo no se puede abrir: la fila queda sin botón.
  const quitado = await page.request.delete(`${API}/planes/${plan.id}`);
  expect(quitado.status()).toBe(200);
  await releer(page);
  await expect(filaPorRegistrar(page, "CAMBIA")).toBeVisible();
  await expect(filaPorRegistrar(page, "CAMBIA").getByRole("button")).toHaveCount(0);
});

test("Lectura y sin Órdenes de trabajo: ve lo pendiente sin poder registrar, o no ve nada que no existe", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  // Con Órdenes de trabajo y perfil Lectura: la fila ofrece ver, no registrar.
  const con = await crearEmpresaSola(request, MODULOS, "pm-prep-lectura");
  await alEcosistema(page, con, async () => {
    await sembrar(page);
    await conOrdenCompletada(page, "PENDIENTE");
  });
  const documento = dni();
  const password = `Lectura-${m}-9x`;
  const creada = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `Lectura ${m}`, dni: documento, password, rol: "lectura" },
  });
  expect(creada.status(), await creada.text()).toBe(201);
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const hoja = await contexto.newPage();
  const login = await hoja.request.post("/api/auth/login", {
    data: { identificador: documento, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  await hoja.goto("/mantenimiento/preventivo");
  await hoja.getByLabel("Contraseña temporal").fill(password);
  await hoja.getByLabel("Nueva contraseña", { exact: true }).fill(`Nueva-${m}-7y`);
  await hoja.getByLabel("Confirmar nueva contraseña").fill(`Nueva-${m}-7y`);
  await hoja.getByRole("button", { name: "Guardar y continuar" }).click();
  await pestana(hoja, "Calendario").click({ timeout: 20_000 });
  await expect(filaPorRegistrar(hoja, "PENDIENTE")).toBeVisible();
  await expect(botonRegistrar(hoja, "PENDIENTE")).toHaveCount(0);
  await porRegistrar(hoja).getByRole("button", { name: "Ver el equipo PENDIENTE" }).click();
  await expect(panel(hoja)).toBeVisible();
  await expect(panel(hoja).getByRole("button", { name: /Registrar/ })).toHaveCount(0);
  await contexto.close();

  // Sin Órdenes de trabajo no hay órdenes que esperar, y la semana dice que no hay nada.
  const solo = await crearEmpresaSola(request, "mantenimiento", "pm-prep-sin-ot");
  const pagina = await (
    await browser.newContext({ baseURL: test.info().project.use.baseURL })
  ).newPage();
  await alEcosistema(pagina, solo, async () => {
    await plan(pagina, "Volquete");
    await volquete(pagina, "LEJANO", 1100);
  });
  await alCalendario(pagina);
  await expect(porRegistrar(pagina)).toHaveCount(0);
  await expect(preparacion(pagina)).toContainText("Nada para los próximos 7 días");
  await pagina.context().close();
});

test("cabe en celular y la fecha de cierre es la de Lima", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prep-celular");
  let orden = 0;
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    await conOrdenCompletada(page, "PLACA-LARGUISIMA-SIN-ESPACIOS-0123456789");
    const otra = await conOrdenCompletada(page, "CIERRE-NOCHE");
    orden = otra.orden;
    // Cerrada a las 23:30 de Lima de hace tres días (04:30 UTC del día siguiente).
    const put = await page.request.put(`${ORDENES}/${orden}`, {
      data: {
        titulo: "MP2 cerrada de noche",
        tipo: "preventivo",
        prioridad: "media",
        inicio_en: `${dia(-2)}T03:30:00Z`,
        fecha_cierre: `${dia(-2)}T04:30:00Z`,
      },
    });
    expect(put.status(), await put.text()).toBe(200);
  });
  await alCalendario(page);
  await expect(filaPorRegistrar(page, "CIERRE-NOCHE")).toContainText(
    `orden cerrada el ${ddmm(dia(-3))}`
  );
  await botonRegistrar(page, "CIERRE-NOCHE").click();
  await expect(formulario(page).getByLabel(/^Observación/)).toHaveValue(
    /^Orden de trabajo cerrada el \d{2}\/\d{2}\/\d{4}/
  );
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 393, height: 851 });
  await page.waitForTimeout(300);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  ).toBe(true);
  for (const b of await porRegistrar(page).getByRole("button").all()) {
    const caja = await b.boundingBox();
    expect(caja!.height, "un botón de «Por registrar» se ve chico").toBeGreaterThanOrEqual(43);
  }
  for (const b of await preparacion(page).getByRole("button").all()) {
    const caja = await b.boundingBox();
    expect(caja!.height, "una fila de la preparación se ve chica").toBeGreaterThanOrEqual(43);
  }
  await expect(
    porRegistrar(page).getByText("PLACA-LARGUISIMA-SIN-ESPACIOS-0123456789")
  ).toBeVisible();
  await botonRegistrar(page, "PLACA-LARGUISIMA-SIN-ESPACIOS-0123456789").click();
  const caja = await formulario(page).boundingBox();
  expect(caja!.x).toBeGreaterThanOrEqual(0);
  expect(caja!.x + caja!.width).toBeLessThanOrEqual(393);
});
