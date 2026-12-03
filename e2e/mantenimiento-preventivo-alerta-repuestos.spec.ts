/** e2e/mantenimiento-preventivo-alerta-repuestos.spec.ts
 *
 * QA del PR3 del cierre de M10: la alerta de falta de repuestos en «Próximos 7 días» y «Por programar», con empresas
 * que tienen Mantenimiento, Órdenes de trabajo y Almacén.
 *
 * 1. «Listo» exige mecánico Y repuestos; la falta se dice con cuánto hay y cuánto se necesita; hay aviso de reserva.
 * 2. El stock cambia fuera de la pantalla (justo alcanza, luego no) y al volver se ve.
 * 3. Con la regla apagada no se alerta y la pantalla lo dice; al encenderla vuelve.
 * 4. Almacén apagado a mitad: no se alerta y la pantalla lo dice.
 * 5. Lectura ve la alerta sin botones de escribir.
 * 6. En celular, con muchos repuestos faltando, nada se sale ni se corta.
 *
 * Cada test crea su propia empresa (la base de los e2e es efímera en CI).
 */
import { randomUUID } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { leerEnv } from "./fixtures/entorno";
import {
  alEcosistema,
  API,
  crear,
  dni,
  entradaDelMenu,
  equipo,
  marca,
  menu,
  pestana,
  servicio,
  vigilar,
} from "./fixtures/preventivo";

const CON = ["mantenimiento", "ordenes_trabajo", "repuestos"];
const dia = (mas = 0) =>
  new Date(Date.now() + mas * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });

const region = (page: Page) => page.getByRole("region", { name: "Calendario del preventivo" });
const preparacion = (page: Page) => page.getByRole("region", { name: "Próximos 7 días" });
const porProgramar = (page: Page) => page.getByRole("region", { name: "Por programar" });
const delEquipo = (placa: string) => new RegExp(`(?<![A-Z-])${placa}(?![A-Z0-9-])`);
const filaPrep = (page: Page, placa: string) =>
  preparacion(page)
    .getByRole("listitem")
    .filter({ hasText: delEquipo(placa) });

const alCalendario = async (page: Page) => {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await entradaDelMenu(page, "Mantenimiento preventivo").click();
  await pestana(page, "Calendario").click();
  await expect(region(page)).toBeVisible();
  await expect(page.getByRole("gridcell", { name: dia() })).toBeVisible();
};
/** Sale y vuelve a entrar: el calendario se lee de nuevo. */
const releer = async (page: Page) => {
  await entradaDelMenu(page, "Centro de mantenimiento").click();
  await alCalendario(page);
};

async function repuesto(page: Page, codigo: string, nombre: string, stock: number) {
  const r = await page.request.post("/api/erp/repuestos", {
    data: { codigo, nombre, stock, precio: 10 },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()).id as number;
}
/** El stock solo cambia con movimientos (el PUT del catálogo no lo toca). */
const moverStock = async (page: Page, id: number, tipo: "entrada" | "salida", cantidad: number) => {
  const r = await page.request.post("/api/erp/repuestos/movimientos", {
    data: { cliente_uuid: randomUUID(), repuesto_id: id, tipo, cantidad, motivo: "QA" },
  });
  expect(r.status(), await r.text()).toBeLessThan(300);
};
const configurar = async (page: Page, cuerpo: object) => {
  const r = await page.request.put(`${API}/config`, { data: cuerpo });
  expect(r.status(), await r.text()).toBe(200);
};
const planConKit = (page: Page, tipo_equipo: string, kit: { codigo: string; cantidad: number }[]) =>
  crear(page, "/planes", {
    tipo_equipo,
    medida: "horometro",
    intervalo: 250,
    ciclo: [1, 2, 1, 3],
    niveles: {
      "1": { tareas: ["a"], ...(kit.length > 0 ? { kit } : {}) },
      "2": { tareas: ["b"] },
      "3": { tareas: ["c"] },
    },
  });
/** Un equipo del tipo que ya toca el MP2 (el servicio de 1000 h y 1100 de lectura). */
async function unidad(page: Page, placa: string, tipo: string, lectura = 1100) {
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
};
const mecanico = async (page: Page, m: string) => {
  const r = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `mecanico ${m}`, dni: dni(), password: `Clave-${m}-9x`, rol: "mecanico" },
  });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()).id as string;
};

/** Tres tipos: «Hay» (kit con stock), «Falta» (kit sin stock) y «Libre» (sin kit). */
async function sembrarAlerta(page: Page, m: string) {
  const ok = await repuesto(page, "FIL-OK", "Filtro con stock", 5);
  const sin = await repuesto(page, "FIL-SIN", "Filtro sin stock", 0);
  await planConKit(page, "Hay", [{ codigo: "FIL-OK", cantidad: 2 }]);
  await planConKit(page, "Falta", [{ codigo: "FIL-SIN", cantidad: 1 }]);
  await planConKit(page, "Libre", []);
  const mec = await mecanico(page, m);
  await programar(page, await unidad(page, "HAY-1", "Hay"), dia(2), { asignado_a: mec });
  await programar(page, await unidad(page, "FALTA-1", "Falta"), dia(3), { asignado_a: mec });
  await programar(page, await unidad(page, "FALTA-2", "Falta"), dia(4));
  await programar(page, await unidad(page, "LIBRE-1", "Libre"), dia(5), { asignado_a: mec });
  await unidad(page, "FALTA-3", "Falta", 1235); // sin programar y ya próximo
  return { ok, sin };
}

test("«Listo» exige mecánico y repuestos; la falta se dice con cuánto hay y cuánto se necesita", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "alerta-base");
  await alEcosistema(page, empresa, async () => void (await sembrarAlerta(page, m)));
  const fallos = vigilar(page);
  await alCalendario(page);

  await expect(preparacion(page)).toContainText("los repuestos de su kit en stock");
  await expect(filaPrep(page, "HAY-1")).toContainText("Listo");
  await expect(filaPrep(page, "HAY-1")).not.toContainText("faltan repuestos");
  await expect(filaPrep(page, "LIBRE-1")).toContainText("Listo"); // sin kit no puede faltar nada
  await expect(filaPrep(page, "FALTA-1")).toContainText("Con restricción");
  await expect(filaPrep(page, "FALTA-1")).toContainText(
    `mecanico ${m} · faltan repuestos: FIL-SIN (hay 0, se necesitan 1)`
  );
  // Sin mecánico y sin repuestos: las dos cosas.
  await expect(filaPrep(page, "FALTA-2")).toContainText(
    /falta mecánico · faltan repuestos: FIL-SIN/
  );
  // Sin programar también dice qué repuestos faltan.
  await expect(filaPrep(page, "FALTA-3")).toContainText(/sin fecha ni mecánico · faltan repuestos/);
  await expect(porProgramar(page)).toContainText(
    "Faltan repuestos: FIL-SIN (hay 0, se necesitan 1)"
  );
  // El aviso cuenta los servicios con repuestos faltantes: FALTA-1, FALTA-2 y FALTA-3.
  await expect(preparacion(page).getByRole("status")).toHaveText(
    "3 servicios necesitan reservar repuestos."
  );
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("el stock cambia fuera de la pantalla: justo alcanza y luego no, y al volver se ve", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "alerta-stock");
  let sin = 0;
  await alEcosistema(page, empresa, async () => {
    sin = (await sembrarAlerta(page, m)).sin;
  });
  await alCalendario(page);
  await expect(filaPrep(page, "FALTA-1")).toContainText("Con restricción");
  await expect(preparacion(page).getByRole("status")).toBeVisible();

  // Llega 1 filtro: alcanza justo (necesita 1) y el aviso de reserva desaparece.
  await moverStock(page, sin, "entrada", 1);
  await releer(page);
  await expect(filaPrep(page, "FALTA-1")).toContainText("Listo");
  await expect(filaPrep(page, "FALTA-3")).not.toContainText("faltan repuestos");
  await expect(filaPrep(page, "FALTA-2")).toContainText("falta mecánico");
  await expect(filaPrep(page, "FALTA-2")).not.toContainText("faltan repuestos");
  await expect(preparacion(page).getByRole("status")).toHaveCount(0);
  await expect(porProgramar(page)).not.toContainText("Faltan repuestos");

  // Se gasta: vuelve a faltar.
  await moverStock(page, sin, "salida", 1);
  await releer(page);
  await expect(filaPrep(page, "FALTA-1")).toContainText("Con restricción");
  await expect(preparacion(page).getByRole("status")).toContainText("3 servicios");
});

test("con la regla apagada no se alerta y la pantalla lo dice; al encenderla vuelve", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "alerta-regla");
  await alEcosistema(page, empresa, async () => void (await sembrarAlerta(page, m)));
  await configurar(page, { alerta_repuestos: false });
  await alCalendario(page);

  await expect(preparacion(page)).toContainText(
    "La alerta de repuestos está apagada en Configuración"
  );
  await expect(filaPrep(page, "FALTA-1")).toContainText("Listo");
  await expect(filaPrep(page, "FALTA-1")).not.toContainText("faltan repuestos");
  await expect(preparacion(page).getByRole("status")).toHaveCount(0);
  await expect(porProgramar(page)).not.toContainText("Faltan repuestos");

  await configurar(page, { alerta_repuestos: true });
  await releer(page);
  await expect(filaPrep(page, "FALTA-1")).toContainText("Con restricción");
  await expect(preparacion(page)).toContainText("los repuestos de su kit en stock");
});

test("con Almacén apagado a mitad no se alerta, se dice, y el kit sigue guardado", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "alerta-sin-almacen");
  await alEcosistema(page, empresa, async () => void (await sembrarAlerta(page, m)));
  await alCalendario(page);
  await expect(filaPrep(page, "FALTA-1")).toContainText("Con restricción");

  const BEARER = { Authorization: `Bearer ${leerEnv("PLATFORM_ADMIN_TOKEN")}` };
  const actuales = await request.get(`/api/platform/tenants/${empresa.tenantId}/modulos`, {
    headers: BEARER,
  });
  const todos = (await actuales.json()).modulos as { modulo: string }[];
  const apagar = await request.put(`/api/platform/tenants/${empresa.tenantId}/modulos`, {
    headers: BEARER,
    data: {
      configuraciones: todos.map((x) => ({
        modulo: x.modulo,
        estado: x.modulo === "repuestos" ? "deshabilitado" : "habilitado",
      })),
    },
  });
  expect(apagar.ok(), await apagar.text()).toBeTruthy();
  await releer(page);
  await expect(preparacion(page)).toContainText("Sin Almacén no se revisan los repuestos");
  await expect(filaPrep(page, "FALTA-1")).toContainText("Listo");
  await expect(filaPrep(page, "FALTA-1")).not.toContainText("faltan repuestos");
  await expect(preparacion(page).getByRole("status")).toHaveCount(0);
  const planes = (await (await page.request.get(`${API}/planes`)).json()) as {
    planes: { tipo_equipo: string; niveles: Record<string, { kit?: unknown[] }> }[];
  };
  expect(planes.planes.find((p) => p.tipo_equipo === "Falta")!.niveles["1"].kit).toHaveLength(1);
});

test("Lectura ve la alerta y ningún botón para escribir", async ({ page, request }) => {
  test.setTimeout(300_000);
  const m = marca();
  const empresa = await crearEmpresaSola(request, CON, "alerta-lectura");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page
      .getByRole("button", { name: /^Gestión de mantenimiento/ })
      .or(menu(page))
      .first()
  );
  await sembrarAlerta(page, m);
  const documento = dni();
  const password = `Lectura-${m}-9x`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `Lectura ${m}`, dni: documento, password, rol: "lectura" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: documento, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  const fallos = vigilar(page);
  await page.goto("/mantenimiento/preventivo");
  await page.getByLabel("Contraseña temporal").fill(password);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(`Nueva-${m}-7y`);
  await page.getByLabel("Confirmar nueva contraseña").fill(`Nueva-${m}-7y`);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await page.getByRole("tab", { name: /^Calendario/ }).click({ timeout: 20_000 });
  await expect(filaPrep(page, "FALTA-1")).toContainText("faltan repuestos: FIL-SIN");
  await expect(preparacion(page).getByRole("status")).toContainText("3 servicios");
  await expect(
    page.getByRole("button", { name: /Programar|Registrar el servicio|Nuevo plan|Editar/ })
  ).toHaveCount(0);
  expect(fallos, "peticiones rechazadas").toEqual([]);
});

test("en celular, con muchos repuestos faltando, nada se sale ni se corta", async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, CON, "alerta-celular");
  await alEcosistema(page, empresa, async () => {
    const largo = "Z".repeat(45);
    const kit = [];
    for (let i = 0; i < 5; i++) {
      const codigo = i === 0 ? largo : `FALTA-${i}`;
      await repuesto(page, codigo, `Repuesto ${i}`, 0);
      kit.push({ codigo, cantidad: 3 });
    }
    await planConKit(page, "Muchos", kit);
    await programar(page, await unidad(page, "MUCHOS-1", "Muchos"), dia(2));
    await unidad(page, "MUCHOS-2", "Muchos", 1235);
  });
  await alCalendario(page);
  await page.setViewportSize({ width: 393, height: 851 });

  // Hasta tres repuestos y «y 2 más»: la fila no se desborda.
  await expect(filaPrep(page, "MUCHOS-1")).toContainText("y 2 más");
  await expect(porProgramar(page)).toContainText("y 2 más");
  const sobra = (el: Element) => el.scrollWidth - el.clientWidth;
  expect(
    await preparacion(page).evaluate(sobra),
    "la preparación se corta de lado"
  ).toBeLessThanOrEqual(0);
  expect(
    await porProgramar(page).evaluate(sobra),
    "Por programar se corta de lado"
  ).toBeLessThanOrEqual(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    "la página se desborda de lado"
  ).toBeLessThanOrEqual(0);
  for (const f of await preparacion(page).getByRole("listitem").all()) {
    expect((await f.boundingBox())!.height, "fila muy baja").toBeGreaterThanOrEqual(43);
  }
});
