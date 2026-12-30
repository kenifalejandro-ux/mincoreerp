/** e2e/iperc-salida-conductor.spec.ts
 *
 * ¿El conductor de mina puede empezar la tarea? (#803, 393 px), con el conductor y su líder conectados a la vez:
 *  1. Marca «Trabajos en altura»: espera. El líder lo ve sin recargar, lo rechaza con el motivo, el conductor lo corrige
 *     sobre sus respuestas (los peligros y la firma, otra vez), el líder lo confirma y el conductor puede empezar.
 *  2. Herramientas en mal estado: no sale. El líder no puede aprobarlo, solo rechazarlo.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const EN_VIVO = { timeout: 15_000 };

async function firmar(page: Page) {
  const lienzo = page.locator("canvas#firma-dibujada");
  await lienzo.scrollIntoViewIfNeeded();
  const caja = await lienzo.boundingBox();
  if (!caja) throw new Error("No se ve el área de la firma");
  await page.mouse.move(caja.x + caja.width * 0.2, caja.y + caja.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(caja.x + caja.width * 0.5, caja.y + caja.height * 0.2, { steps: 6 });
  await page.mouse.move(caja.x + caja.width * 0.8, caja.y + caja.height * 0.7, { steps: 6 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Guardar firma dibujada" }).click();
}

async function irAIperc(page: Page) {
  const mostrar = page.getByRole("button", { name: "Mostrar menú" });
  await mostrar.waitFor({ state: "visible", timeout: 30_000 });
  await mostrar.click();
  await page.getByRole("navigation").getByRole("button", { name: "IPERC" }).click();
}

const sinDesborde = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);

/** Un conductor y su líder, cada uno en su celular, en una empresa con una tarea aprobada. */
async function escena(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Browser,
  etiqueta: string
) {
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento", "firmas"], etiqueta);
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
      ],
    },
  });
  expect(base.status(), await base.text()).toBe(201);
  const { id } = (await base.json()) as { id: number };
  const ok = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(ok.status(), await ok.text()).toBe(200);

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "71");
  const lider = await crearPersonaDeMina(page, "leader_mina", "72");
  const usuarios = (await (await page.request.get("/api/erp/usuarios")).json()).data as {
    id: string;
    dni: string;
  }[];
  const idDe = (dni: string) => usuarios.find((u) => u.dni === dni)!.id;
  const alcance = await page.request.put(
    `/api/erp/mantenimiento/lideres/${idDe(lider.dni)}/alcance`,
    { data: { reglas: [{ tipo: "persona", id: idDe(conductor.dni) }] } }
  );
  expect(alcance.status(), await alcance.text()).toBe(200);

  const abrir = (p: typeof conductor) =>
    entrarEnVentanaAparte(browser, empresa.tenantSlug, p, { viewport: VIEWPORT });
  const [vc, vl] = [await abrir(conductor), await abrir(lider)];
  await irAIperc(vc.pagina);
  await irAIperc(vl.pagina);
  return { conductor, lider, c: vc.pagina, l: vl.pagina, contextos: [vc.contexto, vl.contexto] };
}

const dialogo = (page: Page) => page.getByRole("dialog", { name: "IPERC continuo" });
/** El cartel que dice si puede empezar, con ese texto. */
const cartel = (page: Page, texto: string) =>
  dialogo(page).getByRole("status").filter({ hasText: texto });
const seguir = (page: Page) =>
  dialogo(page).getByRole("button", { name: "Siguiente", exact: true }).click();

async function llenar(page: Page, riesgo: string, herramientasBien = true) {
  const d = dialogo(page);
  await page.getByRole("button", { name: "Llenar IPERC" }).click();
  await d.getByRole("button", { name: /Carguío y transporte/ }).click();
  await seguir(page);
  await d.getByLabel("Lugar", { exact: true }).fill("Cantera Norte");
  await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
  const petar = d.getByRole("group", { name: "¿Requiere PETAR?" });
  await petar.getByRole("button", { name: "No" }).click();
  await seguir(page);
  await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
  await seguir(page);
  const riesgos = d.getByRole("region", { name: "Riesgos críticos" });
  await riesgos.getByRole("button", { name: riesgo }).click();
  await seguir(page);
  const epp = d.getByRole("region", { name: "Verificación del EPP" });
  await epp.getByRole("button", { name: "Casco" }).click();
  await seguir(page);
  for (const bloque of ["Orden y limpieza", "Herramientas y equipos"]) {
    await expect(d.getByRole("heading", { name: bloque })).toBeVisible();
    for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
    if (bloque === "Herramientas y equipos" && !herramientasBien) {
      await d.getByRole("button", { name: "En perfecto estado: No" }).click();
    }
    await seguir(page);
  }
  await d.getByRole("button", { name: "Enviar IPERC" }).click();
  await expect(d.getByRole("heading", { name: "IPERC enviado" })).toBeVisible({ timeout: 20_000 });
}

test("lo delicado espera al líder: rechazo con motivo, corrección y confirmación, en vivo @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const { conductor, lider, c, l, contextos } = await escena(page, request, browser, "ipsalida");
  const foto = async (p: Page, nombre: string) =>
    info.attach(nombre, { body: await p.screenshot(), contentType: "image/png" });
  try {
    await llenar(c, "Trabajos en altura");
    const d = dialogo(c);
    await expect(cartel(c, "Falta tu firma para empezar")).toBeVisible();
    await firmar(c);
    await expect(cartel(c, "Espera la confirmación de tu líder")).toBeVisible();
    await expect(cartel(c, "Trabajos en altura")).toBeVisible();
    await d.getByRole("button", { name: "Terminar" }).click();
    await expect(c.getByText("Espera la confirmación de tu líder")).toBeVisible();
    await foto(c, "1-conductor-espera");

    // El líder se entera sin recargar ni cambiar de pestaña, y lo rechaza: sin motivo no se puede.
    const porAprobar = l.getByRole("tab", { name: /Por aprobar/ });
    await expect(porAprobar).toContainText("1", EN_VIVO);
    await porAprobar.click();
    const pendientes = l.getByRole("region", { name: /Esperan tu respuesta/ });
    await expect(pendientes).toContainText(conductor.nombre);
    await expect(pendientes).toContainText("Trabajos en altura");
    await sinDesborde(l);
    await foto(l, "2-lider-por-responder");
    await pendientes.getByRole("button", { name: /Rechazar el IPERC/ }).click();
    const rechazo = l.getByRole("dialog", { name: "Rechazar el IPERC" });
    await rechazo.getByRole("button", { name: "Rechazar IPERC" }).click();
    await expect(rechazo.getByRole("alert")).toContainText("Escribe el motivo");
    await rechazo.getByLabel("Motivo").fill("Falta marcar el arnés");
    await foto(l, "3-lider-rechaza");
    await rechazo.getByRole("button", { name: "Rechazar IPERC" }).click();
    await expect(rechazo).toHaveCount(0);
    await expect(pendientes).toHaveCount(0);

    // El conductor lo lee sin recargar: qué, quién y por qué.
    await expect(c.getByText("No empieces la tarea")).toBeVisible(EN_VIVO);
    await expect(c.getByText(`Lo rechazó ${lider.nombre}`)).toBeVisible();
    await expect(c.getByText("Falta marcar el arnés")).toBeVisible();
    await sinDesborde(c);
    await foto(c, "4-conductor-rechazado");

    // Corrige sobre sus respuestas; los peligros los marca otra vez.
    await c.getByRole("button", { name: /Corregir y volver a llenar/ }).click();
    await expect(d.getByText("Qué corregir")).toBeVisible();
    await expect(d.getByText("Falta marcar el arnés")).toBeVisible();
    await expect(d.getByLabel("Lugar", { exact: true })).toHaveValue("Cantera Norte");
    await foto(c, "5-conductor-corrige");
    await seguir(c);
    await seguir(c);
    await expect(d.getByRole("alert")).toContainText("Toca «Comprendo y cumpliré»");
    await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
    await seguir(c);
    await expect(
      d
        .getByRole("region", { name: "Riesgos críticos" })
        .getByRole("button", { name: "Trabajos en altura", pressed: true })
    ).toBeVisible();
    await seguir(c);
    await d
      .getByRole("region", { name: "Verificación del EPP" })
      .getByRole("button", { name: "Arnés" })
      .click();
    // EPP, orden y limpieza, herramientas: lo demás ya viene respondido.
    await seguir(c);
    await seguir(c);
    await seguir(c);
    await expect(d.getByText("Verificación del EPP: Casco, Arnés")).toBeVisible();
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("heading", { name: "IPERC enviado" })).toBeVisible({
      timeout: 20_000,
    });
    await firmar(c);
    await expect(cartel(c, "Espera la confirmación de tu líder")).toBeVisible();
    await d.getByRole("button", { name: "Terminar" }).click();
    // El rechazado queda en su historial, con su motivo, y ya no manda parar.
    await expect(c.getByText("Espera la confirmación de tu líder")).toBeVisible();
    await expect(c.getByText("No empieces la tarea")).toHaveCount(0);
    await expect(c.getByText(/Falta marcar el arnés/)).toBeVisible();

    // El líder confirma firmando y el conductor puede empezar.
    await pendientes.getByRole("button", { name: /Confirmar la salida/ }).click(EN_VIVO);
    const confirmar = l.getByRole("dialog", { name: "Aprobar y firmar el IPERC" });
    await expect(confirmar).toContainText("espera tu confirmación para empezar");
    await firmar(l);
    await expect(confirmar.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    await confirmar.getByRole("button", { name: /Aprobar$/ }).click();
    await expect(confirmar).toHaveCount(0, { timeout: 20_000 });
    await expect(c.getByText("Puedes empezar la tarea")).toBeVisible(EN_VIVO);
    await expect(c.getByText(`Lo confirmó ${lider.nombre}`)).toBeVisible();
    await foto(c, "6-conductor-puede-empezar");
  } finally {
    for (const x of contextos) await x.close();
  }
});

test("con herramientas en mal estado no sale, y el líder solo puede rechazarlo @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const { c, l, contextos } = await escena(page, request, browser, "ipnosale");
  try {
    await llenar(c, "Operación de equipos móviles pesados", false);
    const d = dialogo(c);
    await expect(cartel(c, "No empieces la tarea")).toBeVisible();
    await expect(cartel(c, "no están en perfecto estado")).toBeVisible();
    await firmar(c);
    await expect(d.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    await d.getByRole("button", { name: "Terminar" }).click();
    await expect(c.getByText("No sale", { exact: true })).toBeVisible();
    await expect(c.getByRole("button", { name: /Corregir y volver a llenar/ })).toBeVisible();
    await sinDesborde(c);
    await info.attach("7-conductor-no-sale", {
      body: await c.screenshot(),
      contentType: "image/png",
    });

    await expect(l.getByRole("tab", { name: /Por aprobar/ })).toContainText("1", EN_VIVO);
    await l.getByRole("tab", { name: /Por aprobar/ }).click();
    const pendientes = l.getByRole("region", { name: /Esperan tu respuesta/ });
    await expect(pendientes.getByText("No sale", { exact: true })).toBeVisible();
    await expect(pendientes.getByRole("button", { name: /Confirmar/ })).toHaveCount(0);
    await expect(l.getByRole("button", { name: "Aprobar", exact: true })).toHaveCount(0);
  } finally {
    for (const x of contextos) await x.close();
  }
});
