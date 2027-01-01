/** e2e/lider-mina-recorrido.spec.ts
 *
 * Lo que salió al recorrer el ERP como líder de mina:
 *  1. Celular (393 px): sin equipo asignado la pantalla lo dice, y cuando el administrador se lo asigna cambia sola. Lo que
 *     llena él lo ve SSOMA: no se le habla de «tu líder».
 *  2. Laptop (1366 px), con los dos perfiles de líder: con solo personas asignadas, el Centro muestra las unidades de
 *     ellas; el nombre va a la derecha de la barra; la alerta de fatiga habla de la otra persona; y el IPERC firmado dice
 *     «Por aprobar», con su número y su hora.
 *  3. Al reabrir la app sin señal, el logo se ve.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import {
  esperarPrecarga,
  fatiga,
  iperc,
  irA,
  llenarFatiga,
  llenarIperc,
  personaConJornada,
  PLACA,
  sinDesborde,
} from "./fixtures/jornadaDeMina";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { entradaDelMenu, menu } from "./fixtures/preventivo";
import { cabeceraDelCelular } from "../tests/iperc-cabecera-fixture";

const EN_VIVO = { timeout: 20_000 };
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

/** La empresa con una tarea de IPERC aprobada, un líder todavía sin equipo y su conductor. */
async function escena(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  rol: "leader_mina" | "leader_mina2"
) {
  const empresa = await crearEmpresaSola(
    request,
    ["flota", "mantenimiento", "checklists", "fatiga", "iperc", "firmas"],
    "liderreco"
  );
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const enviar = async (p: Page, ruta: string, data: object) => {
    const r = await p.request.post(`/api/erp/${ruta}`, {
      data,
      headers: { Origin: new URL(p.url()).origin },
      maxRetries: 2,
    });
    expect(r.status(), await r.text()).toBe(201);
    return (await r.json()) as { id: number };
  };
  const linea = await enviar(page, "iperc/lineas-base", {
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
  const ok = await page.request.patch(`/api/erp/iperc/lineas-base/${linea.id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(ok.status(), await ok.text()).toBe(200);
  const detalle = await (await page.request.get(`/api/erp/iperc/lineas-base/${linea.id}`)).json();
  const peligro = (detalle.items as { id: number }[])[0].id;

  const lider = await crearPersonaDeMina(page, rol, "51");
  const conductor = await crearPersonaDeMina(page, "conductor_mina", "52");
  return {
    lider,
    conductor,
    enviar,
    unidad: (placa: string, persona: typeof lider) =>
      enviar(page, "equipos", {
        placa_codigo: placa,
        tipo: "VOLQUETE",
        tipo_medidor: "horometro",
        conductor_nombre: persona.nombre,
        conductor_dni: persona.dni,
      }),
    asignar: async (personas: string[]) => {
      const r = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
        data: { reglas: personas.map((id) => ({ tipo: "persona", id })) },
      });
      expect(r.status(), await r.text()).toBe(200);
    },
    /** Un IPERC de la persona, con su firma o sin ella. */
    iperc: async (p: Page, lugar: string, firmado: boolean) => {
      const { id } = await enviar(p, "iperc", {
        origen: "celular",
        area_frente: lugar,
        ...cabeceraDelCelular({ lugar }),
        linea_base_id: linea.id,
        items: [{ linea_base_item_id: peligro, comprendido: true }],
      });
      if (firmado) await enviar(p, `firmas/registros/iperc/${id}/dibujada`, { firmaPng: PNG });
      return id;
    },
    abrir: (b: Browser, persona: typeof lider, width: number, height: number) =>
      entrarEnVentanaAparte(b, empresa.tenantSlug, persona, { viewport: { width, height } }),
  };
}

test("el líder sin equipo lo lee, se lo asignan y cambia solo; lo suyo lo ve SSOMA @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const e = await escena(page, request, "leader_mina");
  await e.unidad(PLACA, e.lider);
  const { contexto, pagina: l } = await e.abrir(browser, e.lider, 393, 852);
  const foto = async (nombre: string) =>
    info.attach(nombre, { body: await l.screenshot(), contentType: "image/png" });
  try {
    const aviso = l.getByRole("button", { name: "Por confirmar de tu equipo" });
    await expect(aviso).toContainText("Todavía no tienes equipo asignado", { timeout: 30_000 });
    await expect(aviso).not.toContainText("al día");
    await sinDesborde(l);
    await foto("1-sin-equipo");
    await aviso.click();
    const ventana = l.getByRole("dialog", { name: "Por confirmar", exact: true });
    await expect(ventana).toContainText("Pide al administrador");
    await sinDesborde(l);
    await foto("2-sin-equipo-abierto");

    await e.asignar([e.conductor.id]);
    await expect(ventana).toContainText("Nada por confirmar", EN_VIVO);
    await ventana.getByRole("button", { name: "Cerrar" }).click();
    await expect(aviso).toContainText("Tu equipo está al día");
    await foto("3-con-equipo");

    // Lo que llena el líder.
    await llenarFatiga(l, true);
    await expect(fatiga(l).getByText(/Se avisó a SSOMA/)).toBeVisible();
    await expect(fatiga(l).getByText(/tu líder/i)).toHaveCount(0);
    await foto("4-fatiga-avisa-a-ssoma");
    await fatiga(l).getByRole("button", { name: "Terminar" }).click();
    await expect(l.getByRole("alert").filter({ hasText: "Hoy no conduces" })).toContainText(
      "Se avisó a SSOMA"
    );
    await irA(l, "IPERC");
    await llenarIperc(l);
    await expect(iperc(l).getByText("SSOMA lo aprueba cuando lo firmes.")).toBeVisible();
    await expect(iperc(l).getByText(/tu líder/i)).toHaveCount(0);
    await foto("5-iperc-lo-aprueba-ssoma");
  } finally {
    await contexto.close();
  }
});

for (const [rol, ancho, alto] of [
  ["leader_mina", 1366, 768],
  ["leader_mina2", 1920, 1080],
] as const) {
  test(`${rol} en la laptop (${ancho} px): las unidades de su gente, la barra, la fatiga y el IPERC`, async ({
    page,
    request,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const e = await escena(page, request, rol);
    await e.unidad("VQ-501", e.conductor);
    const vc = await e.abrir(browser, e.conductor, 393, 852);
    const { contexto, pagina: l } = await e.abrir(browser, e.lider, ancho, alto);
    const foto = async (nombre: string) =>
      info.attach(`${nombre}-${ancho}`, { body: await l.screenshot(), contentType: "image/png" });
    try {
      // ── El Centro: vacío dice por qué; con su conductor, la unidad de él ──
      await l
        .getByRole("button", { name: /^Gestión de mantenimiento/ })
        .first()
        .click();
      if (!(await menu(l).isVisible())) {
        await l.getByRole("button", { name: "Centro de mantenimiento", exact: true }).click();
      }
      await expect(menu(l)).toBeVisible(EN_VIVO);
      const vacio = l.getByRole("region", { name: "Sin unidades en tu equipo" });
      await expect(vacio).toBeVisible(EN_VIVO);
      await foto("6-centro-vacio");

      await e.asignar([e.conductor.id]);
      await l.reload();
      const resumen = l.getByRole("region", { name: "Resumen del mantenimiento" });
      await expect(resumen).toContainText("1 de 1", { timeout: 30_000 });
      await expect(vacio).toHaveCount(0);

      // ── La persona y la campana, pegadas a la derecha ──
      const salir = l.locator("header").getByRole("button").last();
      const caja = (await salir.boundingBox())!;
      expect(ancho - (caja.x + caja.width)).toBeLessThan(40);
      await foto("7-centro-con-su-gente");

      // ── La alerta de fatiga ──
      await e.enviar(vc.pagina, "fatiga", {
        licencia: "A-IIb",
        activo_texto: "VQ-501",
        respuestas: ["si", "si", "no", "no", "no", "no", "no", "no"].map((respuesta) => ({
          respuesta,
        })),
      });
      await entradaDelMenu(l, "Fatiga").click();
      const alertas = l.getByRole("region", { name: "Alertas de hoy" });
      await expect(alertas).toContainText(`${e.conductor.nombre}: hoy no conduce`, EN_VIVO);
      await expect(alertas).not.toContainText("conduces");
      await foto("8-fatiga");

      // ── La lista de IPERC ──
      const sinFirma = await e.iperc(vc.pagina, "Frente Sur", false);
      const firmado = await e.iperc(vc.pagina, "Frente Norte", true);
      await entradaDelMenu(l, "Seguridad").click();
      const fila = (id: number) =>
        l.getByRole("region", { name: "IPERC continuos" }).getByRole("row", {
          name: new RegExp(`#${id}\\b`),
        });
      await expect(fila(firmado)).toContainText("Por aprobar", EN_VIVO);
      await expect(fila(firmado)).toContainText(/Hoy \d\d:\d\d/);
      await expect(fila(sinFirma)).toContainText("Falta su firma");
      await expect(l.getByText(/borrador/i)).toHaveCount(0);
      await foto("9-iperc");
    } finally {
      await contexto.close();
      await vc.contexto.close();
    }
  });
}

test("al reabrir la app sin señal, el logo se ve @celular", async ({
  page,
  request,
  browser,
  browserName,
}, info) => {
  // El WebKit de las pruebas corre sin service worker (ver playwright.config.ts), y aquí se prueba lo que él guarda.
  test.skip(browserName === "webkit", "sin service worker la app no abre sin señal");
  test.setTimeout(240_000);
  const { contexto, pagina } = await personaConJornada(page, request, browser, "leader_mina");
  try {
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    await esperarPrecarga(pagina);
    const logo = pagina.getByRole("img", { name: "MinCore" }).first();
    const seVe = () => logo.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0);
    await expect.poll(seVe).toBe(true);
    // Está entre lo que se guarda al instalar, no en la memoria del navegador, que el celular borra cuando quiere.
    const guardado = () =>
      pagina.evaluate(async () => {
        const r = await caches.match("/logos/mincore-logo-512-sin-fondo.png", {
          ignoreSearch: true,
        });
        return r?.headers.get("content-type") ?? null;
      });
    await expect.poll(guardado, { timeout: 30_000 }).toContain("image/png");

    await contexto.setOffline(true);
    await pagina.reload();
    await expect(pagina.getByRole("heading", { name: "Tu jornada, en este orden" })).toBeVisible({
      timeout: 30_000,
    });
    await expect.poll(seVe).toBe(true);
    await info.attach("10-logo-sin-senal", {
      body: await pagina.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contexto.close();
  }
});
