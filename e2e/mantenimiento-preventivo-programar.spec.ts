/** e2e/mantenimiento-preventivo-programar.spec.ts
 *
 * Programar un servicio de preventivo desde el calendario (M10, PR 3), en el navegador:
 *
 * 1. Desde un día libre: se abre con ese día, programa, la orden nace con las tareas del plan y el foco vuelve;
 *    tocar una etiqueta no abre la ventana.
 * 2. Desde el botón y desde «Por programar»: abre con el equipo y su día estimado; avisa que se programó.
 * 3. Lo que falta o es absurdo se dice antes de pedir nada; las fechas pasadas no tienen «+».
 * 4. Doble clic, otra persona que programó antes, sin señal con el mismo código y respuesta tardía.
 * 5. Mecánicos: con su carga, se guarda el elegido y, si la lista no llega, se puede programar sin él.
 * 6. Sin Órdenes de trabajo y con Lectura no hay forma de programar.
 * 7. Cabe en celular y el teclado no se escapa de la ventana.
 *
 * Cada test crea su propia empresa (no hay API para borrarlas: la base de los e2e es efímera en CI).
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page, type Request } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import {
  alEcosistema,
  API,
  crear,
  dni,
  entradaDelMenu,
  equipo,
  marca,
  panel,
  pestana,
  sembrar,
  servicio,
  vigilar,
} from "./fixtures/preventivo";

const PROGRAMAR = /\/preventivo\/programaciones$/;
const MECANICOS = /\/ordenes_trabajo\/mecanicos$/;
const MODULOS = ["mantenimiento", "ordenes_trabajo"];

const dia = (mas = 0) =>
  new Date(Date.now() + mas * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });

/** Hoy es lunes en Lima (el día en que el calendario no muestra ningún día pasado). */
const esLunesEnLima = () => new Date(`${dia()}T12:00:00Z`).getUTCDay() === 1;

const region = (page: Page) => page.getByRole("region", { name: "Calendario del preventivo" });
const celda = (page: Page, fecha: string) => page.getByRole("gridcell", { name: fecha });
const mas = (page: Page, fecha: string) =>
  page.getByRole("button", { name: `Programar un servicio el ${fecha}` });
const botonDeEncabezado = (page: Page) =>
  region(page).getByRole("button", { name: /^Programar MP/ });
const lista = (page: Page) => page.getByRole("region", { name: "Por programar" });
const filaDeLista = (page: Page, placa: string) =>
  lista(page).getByRole("listitem").filter({ hasText: placa });
const ventana = (page: Page) => page.getByRole("dialog", { name: "Programar MP" });
const selector = (page: Page, nombre: "Equipo" | "Mecánico (opcional)") =>
  ventana(page).getByLabel(nombre, { exact: true });
const opcion = (page: Page, texto: RegExp | string) => page.getByRole("option", { name: texto });
const fecha = (page: Page) => ventana(page).getByLabel("Fecha", { exact: true });
const hora = (page: Page) => ventana(page).getByLabel("Hora", { exact: true });
const lugar = (page: Page) => ventana(page).getByLabel("Lugar", { exact: true });
const duracion = (page: Page) => ventana(page).getByLabel(/^Duración/);
const guardar = (page: Page) =>
  ventana(page).getByRole("button", { name: /^Programar$|^Programando/ });
const alerta = (page: Page) => ventana(page).getByRole("alert");

const alCalendario = async (page: Page) => {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Calendario").click();
  await expect(region(page)).toBeVisible();
  await expect(celda(page, dia())).toBeVisible();
};

/** Un volquete con plan y un servicio a 1000 h. */
async function volquete(page: Page, placa: string, lectura: number) {
  const id = await equipo(page, { placa_codigo: placa, tipo: "Volquete", lectura });
  await servicio(page, id, 1000);
  return id;
}
const programarPorApi = (page: Page, equipo_id: number, f: string, extra = {}) =>
  page.request.post(`${API}/preventivo/programaciones`, {
    data: {
      cliente_uuid: randomUUID(),
      equipo_id,
      fecha: f,
      hora: "07:30",
      lugar: "Taller",
      duracion_horas: 4,
      ...extra,
    },
  });
const ordenes = async (page: Page, equipoId?: number) => {
  const r = await page.request.get(
    `/api/erp/ordenes_trabajo${equipoId ? `?equipo_id=${equipoId}` : ""}`
  );
  expect(r.status()).toBe(200);
  return (await r.json()).data as { id: number; equipo_id: number }[];
};
const programaciones = async (page: Page) => {
  const hoy = dia();
  const r = await page.request.get(`${API}/preventivo/calendario?desde=${hoy}&hasta=${dia(60)}`);
  expect(r.status()).toBe(200);
  return (await r.json()) as {
    programados: { equipo_id: number; fecha: string; hora: string; mecanico: string | null }[];
    por_programar: { equipo_id: number }[];
  };
};
const envios = (page: Page) => {
  const lista: Record<string, unknown>[] = [];
  page.on("request", (r: Request) => {
    if (r.method() === "POST" && PROGRAMAR.test(r.url())) lista.push(r.postDataJSON());
  });
  return lista;
};

test("desde un día libre: se abre con ese día, programa, la orden lleva las tareas y el foco vuelve", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-dia");
  let ids = { vencido: 0, alDia: 0 };
  await alEcosistema(page, empresa, async () => {
    const s = await sembrar(page);
    ids = { vencido: s.vencido, alDia: s.alDia };
  });
  const fallos = vigilar(page);
  const enviados = envios(page);
  await alCalendario(page);

  // Los días que ya pasaron no tienen «+»; hoy y los que vienen, sí. El calendario empieza el lunes de esta
  // semana: un lunes no se ve ningún día pasado y esa parte no se puede probar (antes se colgaba 4 min esperando
  // la celda de ayer).
  await expect(mas(page, dia())).toBeVisible();
  if (esLunesEnLima()) {
    await expect(celda(page, dia(-1))).toHaveCount(0);
  } else {
    await expect(mas(page, dia(-1))).toHaveCount(0);
    await celda(page, dia(-1)).click({ position: { x: 20, y: 40 } });
    await expect(ventana(page)).toHaveCount(0);
  }

  // Tocar una etiqueta abre el panel del equipo, no la ventana de programar.
  await celda(page, dia())
    .getByRole("button", { name: /VENCIDO/ })
    .click();
  await expect(panel(page)).toBeVisible();
  await expect(ventana(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);

  // El «+» abre con ese día y el foco entra a la ventana.
  await mas(page, dia(3)).click();
  await expect(ventana(page)).toBeVisible();
  await expect(fecha(page)).toHaveValue(dia(3));
  await expect(fecha(page)).toBeFocused();
  await expect(hora(page)).toHaveValue("07:00");
  await expect(lugar(page)).toHaveValue("Taller");
  await expect(duracion(page)).toHaveValue("4");
  // Escape cierra y el foco vuelve al «+» que la abrió.
  await page.keyboard.press("Escape");
  await expect(ventana(page)).toHaveCount(0);
  await expect(mas(page, dia(3))).toBeFocused();

  // Tocar el fondo de la celda también abre con ese día.
  await celda(page, dia(4)).click({ position: { x: 40, y: 60 } });
  await expect(fecha(page)).toHaveValue(dia(4));
  await page.keyboard.press("Escape");

  // Programa el vencido el día 3 a las 9:15.
  await mas(page, dia(3)).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^VENCIDO · MP2 · vencido/).click();
  await expect(selector(page, "Equipo")).toContainText("VENCIDO");
  await hora(page).fill("09:15");
  await lugar(page).fill("  Cantera Sur  ");
  await duracion(page).fill("6");
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  expect(enviados).toHaveLength(1);
  expect(enviados[0]).toMatchObject({
    equipo_id: ids.vencido,
    fecha: dia(3),
    hora: "09:15",
    lugar: "Cantera Sur",
    duracion_horas: 6,
  });
  expect(enviados[0]).not.toHaveProperty("nivel");
  expect(enviados[0]).not.toHaveProperty("asignado_a");

  // Aparece en su día, sale de «Por programar» y la orden nació con las tareas del plan.
  await expect(
    celda(page, dia(3)).getByRole("button", { name: /^VENCIDO · MP2 · 09:15/ })
  ).toBeVisible();
  await expect(celda(page, dia()).getByRole("button", { name: /VENCIDO/ })).toHaveCount(0);
  await expect(filaDeLista(page, "VENCIDO")).toHaveCount(0);
  const orden = (await ordenes(page, ids.vencido))[0];
  const detalle = await (await page.request.get(`/api/erp/ordenes_trabajo/${orden.id}`)).json();
  expect(detalle).toMatchObject({ tipo: "preventivo", equipo_id: ids.vencido });
  expect(detalle.tareas.map((t: { descripcion: string }) => t.descripcion)).toEqual(["a", "b"]);

  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("desde el botón y desde «Por programar»: abre con el equipo y su día; al guardar avisa", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-lista");
  const ids: Record<string, number> = {};
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    ids.lejos = await volquete(page, "LEJOS-1", 1100); // vence en ~15 días
    ids.cerca = await volquete(page, "CERCA-1", 1235); // próximo, vence en ~2 días
  });
  await alCalendario(page);

  // Por programar: lo vencido y lo próximo, no lo que está al día.
  await expect(filaDeLista(page, "VENCIDO")).toContainText("vencido: pasó 150 h");
  await expect(filaDeLista(page, "CERCA-1")).toContainText(
    /vence aprox\. el \d\d\/\d\d · en 2 días/
  );
  await expect(filaDeLista(page, "LEJOS-1")).toHaveCount(0);

  // El botón del encabezado abre sin equipo y con el día de hoy.
  await botonDeEncabezado(page).click();
  await expect(selector(page, "Equipo")).toContainText("Elige un equipo");
  await expect(fecha(page)).toHaveValue(dia());
  // Las opciones traen también lo que está al día, con su estado.
  await selector(page, "Equipo").click();
  await expect(opcion(page, /^LEJOS-1 · MP2 · al día/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(ventana(page)).toHaveCount(0);

  // Una fila de la lista abre con ese equipo y su día estimado.
  await filaDeLista(page, "CERCA-1")
    .getByRole("button", { name: /Programar el servicio de CERCA-1/ })
    .click();
  await expect(selector(page, "Equipo")).toContainText("CERCA-1");
  await expect(fecha(page)).toHaveValue(dia(2));
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  await expect(celda(page, dia(2)).getByRole("button", { name: /^CERCA-1 · MP2/ })).toBeVisible();
  await expect(filaDeLista(page, "CERCA-1")).toHaveCount(0);
  // La fila que abrió la ventana desapareció: el foco no cae a la página de atrás.
  await expect.soft(page.locator("body"), "el foco cayó al cuerpo de la página").not.toBeFocused();

  // Un servicio programado lejos del calendario que se está mirando: debe avisar que se programó.
  await botonDeEncabezado(page).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^LEJOS-1/).click();
  await fecha(page).fill(dia(50));
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  await expect(celda(page, dia(50))).toHaveCount(0);
  await expect
    .soft(
      page.getByRole("status").filter({ hasText: /programado/i }),
      "sin avisar que se programó (el día no se ve en estas cinco semanas)"
    )
    .toBeVisible({ timeout: 3_000 });
  // Y el aviso lleva a ese día.
  await page.getByRole("button", { name: "Ir a ese día" }).click();
  await expect(celda(page, dia(50)).getByRole("button", { name: /^LEJOS-1/ })).toBeVisible();
});

test("lo que falta o es absurdo se dice antes de pedir nada", async ({ page, request }) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-validar");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
  });
  const enviados = envios(page);
  await alCalendario(page);
  await mas(page, dia(2)).click();

  await guardar(page).click();
  await expect(alerta(page)).toHaveText("Elige el equipo.");
  await selector(page, "Equipo").click();
  await opcion(page, /^VENCIDO/).click();

  const prueba = async (campo: ReturnType<typeof fecha>, valor: string, mensaje: string) => {
    const antes = await campo.inputValue();
    await campo.fill(valor);
    await guardar(page).click();
    await expect(alerta(page), `con «${valor}»`).toHaveText(mensaje);
    await campo.fill(antes);
  };
  await prueba(fecha(page), dia(-1), "La fecha ya pasó.");
  await prueba(fecha(page), dia(401), "La fecha está demasiado lejos.");
  await prueba(lugar(page), "   ", "Escribe el lugar.");
  // El campo no deja escribir más de 100 letras.
  await expect(lugar(page)).toHaveAttribute("maxlength", "100");
  for (const malo of ["0", "73", "4.5", "cuatro", ""]) {
    await prueba(duracion(page), malo, "La duración es de 1 a 72 horas, en números enteros.");
  }
  await hora(page).fill("");
  await guardar(page).click();
  await expect(alerta(page)).toBeVisible();
  expect(enviados, "no se pidió nada con datos malos").toHaveLength(0);

  // La fecha máxima que deja elegir el calendario del navegador es la del servidor.
  await expect(fecha(page)).toHaveAttribute("max", dia(400));
  await expect(fecha(page)).toHaveAttribute("min", dia());
  // Con todo bien, sí.
  await hora(page).fill("08:00");
  await fecha(page).fill(dia(400));
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  expect(enviados).toHaveLength(1);
});

test("doble clic, otra persona que programó antes, sin señal con el mismo código y respuesta tardía", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-red");
  const ids: Record<string, number> = {};
  await alEcosistema(page, empresa, async () => {
    const s = await sembrar(page);
    ids.vencido = s.vencido;
    ids.alDia = s.alDia;
    ids.otro = await volquete(page, "OTRO-1", 1235);
  });
  const enviados = envios(page);
  await alCalendario(page);

  // Doble clic: una sola orden.
  await mas(page, dia(2)).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^VENCIDO/).click();
  await guardar(page).dblclick();
  await expect(ventana(page)).toHaveCount(0);
  expect(enviados).toHaveLength(1);
  expect(await ordenes(page, ids.vencido)).toHaveLength(1);

  // Otra persona programa a OTRO-1 mientras la ventana está abierta: avisa, se queda y deja elegir otro.
  await mas(page, dia(3)).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^OTRO-1/).click();
  expect((await programarPorApi(page, ids.otro, dia(5))).status()).toBe(201);
  await guardar(page).click();
  await expect(alerta(page)).toContainText("ya tiene un servicio programado");
  await expect(ventana(page)).toBeVisible();
  await expect(celda(page, dia(5)).getByRole("button", { name: /^OTRO-1/ })).toBeVisible();
  await selector(page, "Equipo").click();
  await opcion(page, /^AL-DIA/).click();
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  expect(await ordenes(page, ids.otro)).toHaveLength(1);

  // Sin señal: avisa, no pierde lo escrito y al reintentar manda el MISMO código (no duplica).
  const codigos: string[] = [];
  await page.route(PROGRAMAR, async (r) => {
    codigos.push(r.request().postDataJSON().cliente_uuid);
    if (codigos.length === 1) return r.abort("failed");
    await r.continue();
  });
  const sin = await volquete(page, "SIN-RED", 1235);
  // Se sale y se vuelve a entrar para que el equipo nuevo esté en la lista.
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await alCalendario(page);
  await mas(page, dia(6)).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^SIN-RED/).click();
  await lugar(page).fill("Planta");
  await guardar(page).click();
  await expect(alerta(page)).toContainText("necesita señal");
  await expect(lugar(page)).toHaveValue("Planta");
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  expect(codigos).toHaveLength(2);
  expect(codigos[0]).toBe(codigos[1]);
  expect(await ordenes(page, sin)).toHaveLength(1);
  await page.unroute(PROGRAMAR);
});

test("una respuesta tardía no cierra la ventana que se abrió después", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-tarde");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    await volquete(page, "SEGUNDO", 1235);
  });
  await alCalendario(page);

  let soltar = () => {};
  const retenida = new Promise<void>((r) => (soltar = r));
  await page.route(PROGRAMAR, async (r) => {
    await retenida;
    await r.continue();
  });
  await mas(page, dia(2)).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^VENCIDO/).click();
  await guardar(page).click();
  await expect(guardar(page)).toHaveText("Programando…");
  // Se cierra con la respuesta en camino y se abre otra ventana, con otro equipo escrito.
  await page.keyboard.press("Escape");
  await expect(ventana(page)).toHaveCount(0);
  await mas(page, dia(4)).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^SEGUNDO/).click();
  soltar();
  await page.waitForTimeout(1_500);
  await expect(ventana(page), "la respuesta vieja cerró la ventana nueva").toBeVisible();
  await expect(selector(page, "Equipo")).toContainText("SEGUNDO");
  await page.unroute(PROGRAMAR);
});

test("mecánicos: con su carga, se guarda el elegido y sin lista se puede programar igual", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-mecanico");
  const ids: Record<string, number> = {};
  await alEcosistema(page, empresa, async () => {
    const s = await sembrar(page);
    ids.vencido = s.vencido;
    ids.alDia = s.alDia;
    for (const nombre of [`Zeta ${m}`, `Alfa ${m}`]) {
      const alta = await page.request.post("/api/erp/usuarios", {
        data: { nombre, dni: dni(), password: `Mecanico-${m}-9x`, rol: "mecanico" },
      });
      expect(alta.status(), await alta.text()).toBe(201);
    }
  });
  await alCalendario(page);

  await mas(page, dia(2)).click();
  await selector(page, "Equipo").click();
  await opcion(page, /^VENCIDO/).click();
  await selector(page, "Mecánico (opcional)").click();
  const nombres = await page.getByRole("option").allInnerTexts();
  expect(nombres[0]).toContain("Sin asignar");
  expect(nombres.slice(1).map((n) => n.split(" · ")[0].trim())).toEqual([`Alfa ${m}`, `Zeta ${m}`]);
  expect(nombres[1]).toContain("Libre");
  await opcion(page, new RegExp(`^Zeta ${m}`)).click();
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  const hecho = (await programaciones(page)).programados.find((p) => p.equipo_id === ids.vencido);
  expect(hecho?.mecanico).toBe(`Zeta ${m}`);

  // Ahora Zeta ya tiene una orden: lo dice en la lista.
  await mas(page, dia(3)).click();
  await selector(page, "Mecánico (opcional)").click();
  await expect(opcion(page, new RegExp(`^Zeta ${m} · 1 orden abierta`))).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // Si la lista no llega, avisa, deja programar sin mecánico y se puede reintentar.
  await page.route(MECANICOS, (r) => r.abort("failed"));
  await mas(page, dia(3)).click();
  await expect(ventana(page).getByRole("status")).toContainText(
    "No se pudo cargar la lista de mecánicos"
  );
  await selector(page, "Equipo").click();
  await opcion(page, /^AL-DIA/).click();
  await page.unroute(MECANICOS);
  await ventana(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(ventana(page).getByRole("status")).toHaveCount(0);
  await guardar(page).click();
  await expect(ventana(page)).toHaveCount(0);
  const sin = (await programaciones(page)).programados.find((p) => p.equipo_id === ids.alDia);
  expect(sin?.mecanico).toBeNull();
});

test("sin Órdenes de trabajo y con Lectura no hay forma de programar", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  // Solo Mantenimiento: ni botón, ni «+», y «Por programar» ofrece ver el equipo.
  const solo = await crearEmpresaSola(request, "mantenimiento", "pm-prog-solo");
  await alEcosistema(page, solo, async () => {
    await sembrar(page);
  });
  await alCalendario(page);
  await expect(botonDeEncabezado(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Programar un servicio el/ })).toHaveCount(0);
  await expect(lista(page).getByRole("button", { name: /^Programar/ })).toHaveCount(0);
  await filaDeLista(page, "VENCIDO").getByRole("button", { name: "Ver el equipo VENCIDO" }).click();
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  // El servidor tampoco la acepta.
  const vencido = (await (await page.request.get(`${API}/equipos?q=VENCIDO`)).json()).equipos[0].id;
  expect((await programarPorApi(page, vencido, dia(3))).status()).toBe(409);

  // Con Órdenes de trabajo pero con perfil Lectura: se ve, no se programa.
  const con = await crearEmpresaSola(request, MODULOS, "pm-prog-lectura");
  // Otra sesión aparte: la de arriba sigue abierta con la otra empresa.
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const hoja = await contexto.newPage();
  await alEcosistema(hoja, con, async () => {
    await sembrar(hoja);
  });
  const documento = dni();
  const password = `Lectura-${m}-9x`;
  const alta = await hoja.request.post("/api/erp/usuarios", {
    data: { nombre: `Lectura ${m}`, dni: documento, password, rol: "lectura" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  await hoja.request.post("/api/auth/logout");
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
  await expect(region(hoja)).toBeVisible();
  await expect(botonDeEncabezado(hoja)).toHaveCount(0);
  await expect(hoja.getByRole("button", { name: /^Programar un servicio el/ })).toHaveCount(0);
  await expect(lista(hoja).getByRole("button", { name: /^Programar/ })).toHaveCount(0);
  await expect(filaDeLista(hoja, "VENCIDO")).toBeVisible();
  await contexto.close();
});

test("cabe en celular, es táctil y el teclado no se escapa de la ventana", async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-celular");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    await volquete(page, "PLACA-LARGUISIMA-SIN-ESPACIOS-0123456789", 1235);
  });
  await alCalendario(page);

  await page.setViewportSize({ width: 393, height: 851 });
  await page.waitForTimeout(300);
  const sinDesborde = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(await sinDesborde()).toBe(true);
  for (const b of [botonDeEncabezado(page), ...(await lista(page).getByRole("button").all())]) {
    const caja = await b.boundingBox();
    expect(caja!.height, "un botón se ve chico en el celular").toBeGreaterThanOrEqual(43);
  }
  await expect(lista(page).getByText("PLACA-LARGUISIMA-SIN-ESPACIOS-0123456789")).toBeVisible();

  await botonDeEncabezado(page).click();
  await expect(ventana(page)).toBeVisible();
  expect(await sinDesborde()).toBe(true);
  const caja = await ventana(page).boundingBox();
  expect(caja!.x).toBeGreaterThanOrEqual(0);
  expect(caja!.x + caja!.width).toBeLessThanOrEqual(393);
  // Los botones de abajo se alcanzan sin salir de la pantalla.
  const pie = await guardar(page).boundingBox();
  expect(pie!.y + pie!.height).toBeLessThanOrEqual(851);

  // Tab y Mayús+Tab dan vueltas dentro de la ventana.
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press(i % 4 === 3 ? "Shift+Tab" : "Tab");
    expect(
      await ventana(page).evaluate((d) => d.contains(document.activeElement)),
      `Tab ${i}`
    ).toBe(true);
  }
  // Escape cierra primero la lista del selector y recién después la ventana.
  await selector(page, "Equipo").click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(ventana(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ventana(page)).toHaveCount(0);
  await expect(botonDeEncabezado(page)).toBeFocused();
});

test("muchos equipos: el selector se acorta al escribir", async ({ page, request }) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, MODULOS, "pm-prog-muchos");
  await alEcosistema(page, empresa, async () => {
    await sembrar(page);
    await crear(page, "/planes", {
      tipo_equipo: "Camioneta",
      medida: "horometro",
      intervalo: 250,
      ciclo: [1],
      niveles: { "1": { tareas: ["a"] } },
    });
    for (let i = 1; i <= 40; i++) {
      const id = await equipo(page, {
        placa_codigo: `CAM-${String(i).padStart(3, "0")}`,
        tipo: "Camioneta",
        lectura: 100,
      });
      await servicio(page, id, 100);
    }
  });
  await alCalendario(page);
  await botonDeEncabezado(page).click();
  await selector(page, "Equipo").click();
  expect(await page.getByRole("option").count()).toBeGreaterThan(40);
  await page.getByRole("textbox", { name: "Buscar equipo" }).fill("cam-03");
  await expect(page.getByRole("option")).toHaveCount(10);
  await page.getByRole("textbox", { name: "Buscar equipo" }).press("Enter");
  await expect(selector(page, "Equipo")).toContainText("CAM-030");
});
