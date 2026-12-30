/** e2e/iperc-quien-la-hace.spec.ts
 *
 * «Asignado a» (#832): se marca al crear la línea base y se cambia después. En el celular cada perfil ve solo las
 * suyas, en vivo y sin señal, y lo que se llenó sin señal antes de un cambio no se pierde.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const PESADOS = "Operación de equipos móviles pesados";

const llenado = (p: Page) => p.getByRole("dialog", { name: "IPERC continuo" });

async function abrirIperc(p: Page) {
  await p.getByRole("button", { name: "Mostrar menú" }).click({ timeout: 30_000 });
  await p.getByRole("navigation").getByRole("button", { name: "IPERC" }).click();
}

/** Abre el llenado y comprueba qué tareas ofrece, reintentando mientras llega el cambio en vivo. */
async function esperarTareas(p: Page, si: RegExp[], no: RegExp[]) {
  await expect(async () => {
    await p.getByRole("button", { name: "Llenar IPERC" }).click({ timeout: 2_000 });
    try {
      for (const t of si)
        await expect(llenado(p).getByRole("button", { name: t })).toBeVisible({ timeout: 2_000 });
      for (const t of no)
        await expect(llenado(p).getByRole("button", { name: t })).toHaveCount(0, {
          timeout: 1_000,
        });
    } finally {
      await llenado(p).getByRole("button", { name: "Cerrar" }).click();
    }
  }).toPass({ timeout: 40_000 });
}

test("cada perfil ve solo las tareas que hace @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const foto = async (nombre: string, de = page) =>
    info.attach(nombre, { body: await de.screenshot(), contentType: "image/png" });
  const fotoDeOficina = async (nombre: string) => {
    for (const [ancho, alto] of [
      [1920, 1080],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width: ancho, height: alto });
      const sobra = await page.locator("main").evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(sobra, `${nombre}: desborde a ${ancho} px`).toBeLessThanOrEqual(0);
      await foto(`${nombre}-${ancho}`);
    }
  };
  await page.setViewportSize({ width: 1366, height: 768 });
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento"], "ipquien");
  const enMenu = page.getByRole("button", { name: "IPERC" }).first();
  await entrarPorPrimeraVez(page, empresa, enMenu);

  // Una que ya existía, sin nadie marcado: la ven todos.
  const vieja = await page.request.post("/api/erp/iperc/lineas-base", {
    data: {
      proceso_actividad: "Inspección del frente",
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "Recorrido",
          peligro: "Caída de rocas",
          riesgo: "Golpe",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Casco y distancia",
        },
      ],
    },
  });
  expect(vieja.status(), await vieja.text()).toBe(201);
  const { id } = (await vieja.json()) as { id: number };
  const ok = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(ok.status(), await ok.text()).toBe(200);

  // Las áreas se crean una vez en Mantenimiento y aquí se eligen.
  for (const nombre of ["Mina", "Ruta", "Cantera Norte", "Producción", "Taller"]) {
    const a = await page.request.post("/api/erp/mantenimiento/areas", { data: { nombre } });
    expect(a.status(), await a.text()).toBe(201);
  }

  // ── Al crear, se asigna ──
  await enMenu.click();
  await page.getByRole("tab", { name: "IPERC de línea base" }).click();
  await expect(page.getByRole("columnheader", { name: /Asignado a/ })).toContainText("Nuevo");
  await page.getByRole("button", { name: "+ Nueva línea base" }).click();
  const nueva = page.getByRole("dialog", { name: "Nueva línea base" });
  await nueva.getByLabel("Proceso/actividad").fill("Carguío y transporte");
  await nueva.getByLabel("Área/frente (opcional)").selectOption("Mina");
  const todos = nueva.getByRole("button", { name: "Todos" });
  await expect(todos).toHaveAttribute("aria-pressed", "true");
  await nueva.getByRole("button", { name: "Conductor de mina" }).click();
  await expect(todos).toHaveAttribute("aria-pressed", "false");
  await fotoDeOficina("1-nueva");
  await nueva.getByPlaceholder("Etapa/actividad").fill("Carguío");
  await nueva.getByPlaceholder("Peligro").fill("Vuelco");
  await nueva.getByPlaceholder("Riesgo").fill("Lesión");
  await nueva.getByPlaceholder("Medidas de control").fill("Cinturón");
  await nueva.getByLabel("Riesgo inicial: probabilidad").selectOption("B");
  await nueva.getByLabel("Riesgo inicial: severidad").selectOption("2");
  await nueva.getByLabel("Riesgo residual: probabilidad").selectOption("D");
  await nueva.getByLabel("Riesgo residual: severidad").selectOption("3");
  await nueva.getByRole("button", { name: "Crear línea base" }).click();
  const fila = page.getByRole("row").filter({ hasText: "Carguío y transporte" });
  await fila.getByRole("button", { name: "Aprobar" }).click();
  await expect(fila).toContainText("aprobado");
  const quien = page.getByRole("button", { name: "Asignar: Carguío y transporte" });
  await expect(quien).toHaveText("Conductor de mina");
  await expect(page.getByRole("button", { name: "Asignar: Inspección del frente" })).toHaveText(
    "Todos"
  );

  // ── En el celular: el conductor ve las dos; el líder, solo la de todos ──
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "78");
  const lider = await crearPersonaDeMina(page, "leader_mina", "79");
  const vc = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const vl = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider, {
    viewport: VIEWPORT,
  });
  const c = vc.pagina;
  const l = vl.pagina;
  const elegir = async (...perfiles: string[]) => {
    await quien.click();
    const d = page.getByRole("dialog", { name: "Asignar tarea" });
    await d.getByRole("button", { name: "Todos" }).click();
    for (const p of perfiles) await d.getByRole("button", { name: p, exact: true }).click();
    return d;
  };
  try {
    await abrirIperc(c);
    await abrirIperc(l);
    await esperarTareas(c, [/Carguío y transporte/, /Inspección del frente/], []);
    await esperarTareas(l, [/Inspección del frente/], [/Carguío y transporte/]);
    await c.getByRole("button", { name: "Llenar IPERC" }).click();
    await foto("2-conductor", c);
    await llenado(c).getByRole("button", { name: "Cerrar" }).click();
    await l.getByRole("button", { name: "Llenar IPERC" }).click();
    await foto("3-lider", l);
    await llenado(l).getByRole("button", { name: "Cerrar" }).click();

    // Se suma el líder: le aparece sin recargar.
    const ventana = await elegir("Conductor de mina", "Líder de mina");
    await fotoDeOficina("4-cambiar");
    await ventana.getByRole("button", { name: "Guardar" }).click();
    await expect(quien).toHaveText(/Conductor de mina\s*Líder de mina/);
    await fotoDeOficina("5-lista");
    await esperarTareas(l, [/Inspección del frente/, /Carguío y transporte/], []);

    // Se corrige el nombre y el área: el líder lo ve sin recargar.
    await page.getByRole("button", { name: "Corregir: Inspección del frente" }).click();
    const corregir = page.getByRole("dialog", { name: "Corregir tarea" });
    await expect(corregir.getByLabel("Área/frente (opcional)")).toHaveValue("Cantera");
    await corregir.getByLabel("Proceso/actividad").fill("Inspección del frente norte");
    // La que se escribió antes no está en la lista: se ve igual, y se cambia por una que sí.
    await expect(corregir.getByRole("option", { name: /no está en la lista/ })).toHaveText(
      "Cantera (no está en la lista)"
    );
    await corregir.getByLabel("Área/frente (opcional)").selectOption("Cantera Norte");
    await fotoDeOficina("7-corregir");
    await corregir.getByRole("button", { name: "Guardar" }).click();
    await expect(
      page.getByRole("button", { name: "Corregir: Inspección del frente norte" })
    ).toHaveText("Cantera Norte");
    await fotoDeOficina("8-corregida");
    await esperarTareas(l, [/Inspección del frente norte.*Cantera Norte/], []);

    // ── Sin señal: el conductor llena con lo que tenía, y mientras tanto la tarea deja de ser suya ──
    await vc.contexto.setOffline(true);
    await esperarTareas(c, [/Carguío y transporte/, /Inspección del frente/], []);
    await (await elegir("Mecánico")).getByRole("button", { name: "Guardar" }).click();
    await expect(quien).toHaveText("Mecánico");
    await esperarTareas(l, [/Inspección del frente/], [/Carguío y transporte/]);

    const d = llenado(c);
    const seguir = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
    await c.getByRole("button", { name: "Llenar IPERC" }).click();
    await d.getByRole("button", { name: /Carguío y transporte/ }).click();
    await seguir();
    await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
    await d
      .getByRole("group", { name: "¿Requiere PETAR?" })
      .getByRole("button", { name: "No" })
      .click();
    await seguir();
    await d.getByRole("button", { name: "Comprendo y cumpliré: Vuelco" }).click();
    await seguir();
    await d.getByRole("button", { name: PESADOS }).click();
    await seguir();
    await d.getByRole("button", { name: "Casco" }).click();
    await seguir();
    for (let i = 0; i < 2; i++) {
      for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
      await seguir();
    }
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await d.getByRole("button", { name: "Terminar" }).click({ timeout: 20_000 });

    // Vuelve la señal: lo que llenó llega, y la tarea ya no le sale.
    await vc.contexto.setOffline(false);
    const losSuyos = async () =>
      (await (await c.request.get("/api/erp/iperc?pageSize=20")).json()).data.length;
    await expect.poll(losSuyos, { timeout: 60_000 }).toBe(1);
    await esperarTareas(c, [/Inspección del frente/], [/Carguío y transporte/]);

    // Si no queda ninguna suya, se le dice.
    const sinNada = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/quien-la-hace`, {
      data: { perfiles: ["operario"] },
    });
    expect(sinNada.status(), await sinNada.text()).toBe(200);
    await expect(c.getByText("Todavía no hay tareas aprobadas para tu perfil.")).toBeVisible({
      timeout: 40_000,
    });
    await expect(c.getByRole("button", { name: "Llenar IPERC" })).toBeDisabled();
    await foto("6-sin-tareas", c);
    expect(await c.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
  } finally {
    await vc.contexto.close();
    await vl.contexto.close();
  }
});
