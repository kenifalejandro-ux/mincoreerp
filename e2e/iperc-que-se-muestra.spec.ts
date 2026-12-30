/** e2e/iperc-que-se-muestra.spec.ts
 *
 * «Qué se muestra» (#837): se elige por tarea qué riesgos y qué EPP ve quien llena. El conductor, con el celular ya
 * abierto, ve solo esos (también sin señal) y puede agregar un riesgo o un EPP que no estaba previsto.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const PESADOS = "Operación de equipos móviles pesados";

test("SSOMA elige qué se muestra y el conductor llena solo eso @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const foto = async (nombre: string, de = page) =>
    info.attach(nombre, { body: await de.screenshot(), contentType: "image/png" });
  await page.setViewportSize({ width: 1366, height: 768 });
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento"], "ipmuestra");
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
  const aprobada = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(aprobada.status(), await aprobada.text()).toBe(200);

  const reglas = await page.request.put("/api/erp/iperc/reglas-salida", {
    data: { reglas: { "epp.guantes": "no_sale" } },
  });
  expect(reglas.status(), await reglas.text()).toBe(200);

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "77");
  const vc = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const c = vc.pagina;
  const d = c.getByRole("dialog", { name: "IPERC continuo" });
  const seguir = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
  const bloque = (nombre: string) => d.getByRole("region", { name: nombre });
  const hastaLosRiesgos = async () => {
    await c.getByRole("button", { name: "Llenar IPERC" }).click();
    await d.getByRole("button", { name: /Carguío y transporte/ }).click();
    await seguir();
    await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
    await d
      .getByRole("group", { name: "¿Requiere PETAR?" })
      .getByRole("button", { name: "No" })
      .click();
    await seguir();
    await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
    await seguir();
    await expect(bloque("Riesgos críticos")).toBeVisible();
  };
  try {
    await c.getByRole("button", { name: "Mostrar menú" }).click({ timeout: 30_000 });
    await c.getByRole("navigation").getByRole("button", { name: "IPERC" }).click();

    // Sin elegir nada, se ve todo y no hay nada que agregar.
    await hastaLosRiesgos();
    await expect(bloque("Riesgos críticos").getByRole("button")).toHaveCount(16);
    await expect(d.getByRole("button", { name: "Agregar otro riesgo" })).toHaveCount(0);
    await d.getByRole("button", { name: "Cerrar" }).click();

    // Se elige en su propia pestaña, no en la línea base: primero los riesgos y después el EPP.
    await page.getByRole("button", { name: "IPERC" }).first().click();
    await page.getByRole("tab", { name: "IPERC de línea base" }).click();
    const abrir = page.getByRole("button", { name: "Qué se muestra: Carguío y transporte" });
    await expect(page.getByTitle("Eliminar")).toBeVisible();
    await expect(abrir).toHaveCount(0);
    await foto("0-lineas-base");
    await page.getByRole("tab", { name: "IPERC continuo" }).click();
    await page.getByRole("tab", { name: "Qué se llena" }).click();
    await expect(abrir).toHaveText("Todo");
    await foto("1-lista");
    await abrir.click();
    const elegir = page.getByRole("dialog", { name: "Qué se muestra: Carguío y transporte" });
    await elegir.getByRole("button", { name: "Quitar todos" }).click();
    await elegir.getByRole("button", { name: "Siguiente" }).click();
    await expect(elegir.getByRole("alert")).toContainText("Deja al menos uno");
    await elegir.getByRole("button", { name: PESADOS }).click();
    await elegir.getByRole("button", { name: "Incendios" }).click();
    await foto("2-riesgos");
    await elegir.getByRole("button", { name: "Siguiente" }).click();
    await elegir.getByRole("button", { name: "Quitar todos" }).click();
    // Sin guantes no se sale en esta empresa: ese no se puede quitar.
    const guantes = elegir.getByRole("button", { name: "Guantes" });
    await expect(guantes).toBeDisabled();
    await expect(guantes).toHaveAttribute("aria-pressed", "true");
    await elegir.getByRole("button", { name: "Casco" }).click();
    await foto("3-epp");
    await elegir.getByRole("button", { name: "Guardar" }).click();
    await expect(abrir).toHaveText("2 riesgos · 2 EPP");

    // El conductor, sin recargar, ve solo eso.
    await expect(async () => {
      await hastaLosRiesgos();
      const agregar = await d.getByRole("button", { name: "Agregar otro riesgo" }).isVisible();
      if (!agregar) await d.getByRole("button", { name: "Cerrar" }).click();
      expect(agregar).toBe(true);
    }).toPass({ timeout: 40_000 });
    await expect(bloque("Riesgos críticos").getByRole("button")).toHaveText([
      PESADOS,
      "Incendios (fijos y móviles)",
      "Agregar otro riesgo",
    ]);
    await foto("4-conductor-riesgos", c);
    await d.getByRole("button", { name: "Cerrar" }).click();

    // Sin señal sale igual, y puede agregar uno que hoy apareció.
    await vc.contexto.setOffline(true);
    await hastaLosRiesgos();
    await d.getByRole("button", { name: PESADOS }).click();
    await d.getByRole("button", { name: "Agregar otro riesgo" }).click();
    await expect(bloque("Riesgos críticos").getByRole("button")).toHaveCount(16);
    await d.getByRole("button", { name: "Trabajos en altura" }).click();
    await foto("5-otro-riesgo", c);
    expect(await c.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
    await seguir();
    await expect(bloque("Verificación del EPP").getByRole("button")).toHaveText([
      "Casco",
      "Guantes",
      "Agregar otro EPP",
    ]);
    await foto("6-conductor-epp", c);
    // Al volver, lo que agregó sigue a la vista.
    await d.getByRole("button", { name: "Volver al paso anterior" }).click();
    await expect(d.getByRole("button", { name: "Trabajos en altura" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await seguir();
    await d.getByRole("button", { name: "Casco" }).click();
    await d.getByRole("button", { name: "Guantes" }).click();
    await d.getByRole("button", { name: "Agregar otro EPP" }).click();
    await d.getByRole("button", { name: "Arnés" }).click();
    await foto("7-otro-epp", c);
    await seguir();
    for (let i = 0; i < 2; i++) {
      for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
      await seguir();
    }
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await d.getByRole("button", { name: "Terminar" }).click({ timeout: 20_000 });
    await vc.contexto.setOffline(false);

    // Llega con el formato completo: lo que no se mostró queda en No.
    const losSuyos = async () =>
      (await (await c.request.get("/api/erp/iperc?pageSize=20")).json()).data as { id: number }[];
    await expect.poll(async () => (await losSuyos()).length, { timeout: 60_000 }).toBe(1);
    const [{ id: ipercId }] = await losSuyos();
    const { verificacion } = await (await c.request.get(`/api/erp/iperc/${ipercId}`)).json();
    expect(Object.keys(verificacion.riesgos_criticos)).toHaveLength(16);
    expect(verificacion.riesgos_criticos).toMatchObject({ trabajos_altura: true, rayos: false });
    expect(verificacion.epp).toMatchObject({
      casco: true,
      guantes: true,
      arnes: true,
      respirador: false,
    });
  } finally {
    await vc.contexto.close();
  }
});
