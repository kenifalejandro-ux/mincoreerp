/** e2e/celular-mina-resumen-jornada.spec.ts
 *
 * El resumen de la jornada (#774):
 *  1. El conductor (393 px) no puede abrirlo hasta llenar todo; al registrar el IPERC se habilita sin recargar, lo ve
 *     en pantalla y baja el PDF. Sin señal lo ve igual y el PDF espera.
 *  2. SSOMA ve su jornada en «Jornadas» y baja el mismo PDF.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { cabeceraDelCelular } from "../tests/iperc-cabecera-fixture";

const VIEWPORT = { width: 393, height: 852 };
const EN_VIVO = { timeout: 20_000 };
const SANO = ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({ respuesta }));

test("el conductor baja el resumen de su jornada al llenar todo, y SSOMA lo ve en Jornadas @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(
    request,
    ["checklists", "fatiga", "iperc", "mantenimiento", "firmas"],
    "resumen"
  );
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());

  const plantilla = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: false }] },
  });
  expect(plantilla.status(), await plantilla.text()).toBe(201);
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
  const { id: lineaId } = (await base.json()) as { id: number };
  const aprobada = await page.request.patch(`/api/erp/iperc/lineas-base/${lineaId}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(aprobada.status(), await aprobada.text()).toBe(200);
  const detalle = await (await page.request.get(`/api/erp/iperc/lineas-base/${lineaId}`)).json();
  const peligroId = (detalle.items as { id: number }[])[0].id;

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "73");
  const ssoma = await crearPersonaDeMina(page, "supervisor_ssoma", "74");
  const vc = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const vs = await entrarEnVentanaAparte(browser, empresa.tenantSlug, ssoma);
  const c = vc.pagina;
  try {
    const fatiga = await c.request.post("/api/erp/fatiga", {
      data: { licencia: "A-IIb", respuestas: SANO },
    });
    expect(fatiga.status(), await fatiga.text()).toBe(201);
    const checklist = await c.request.post("/api/erp/checklists", {
      data: {
        activo_texto: "Volquete VQ-900",
        plantilla_id: Number((await plantilla.json()).id),
        turno: "dia",
        items: [{ descripcion: "Frenos", estado: "bien" }],
      },
    });
    expect(checklist.status(), await checklist.text()).toBe(201);
    await c.reload();

    const fila = c.getByRole("button", { name: "Resumen del día" });
    await expect(fila).toContainText("Al terminar", EN_VIVO);
    await expect(fila).toContainText("Nuevo");
    await expect(fila).toBeDisabled();
    await expect(c.getByRole("button", { name: "Ir al IPERC" })).toBeVisible();

    // Registra el IPERC: «Mi jornada» se entera sola.
    const iperc = await c.request.post("/api/erp/iperc", {
      data: {
        origen: "celular",
        area_frente: "Cantera",
        ...cabeceraDelCelular(),
        linea_base_id: lineaId,
        items: [{ linea_base_item_id: peligroId, comprendido: true }],
      },
    });
    expect(iperc.status(), await iperc.text()).toBe(201);
    await expect(fila).toBeEnabled(EN_VIVO);
    await expect(
      c.getByRole("button", { name: "IPERC", exact: true }).filter({ hasText: "tarea de hoy" })
    ).toContainText("Falta tu firma");

    await c.getByRole("button", { name: "Ver mi resumen" }).click();
    const resumen = c.getByRole("dialog", { name: "Resumen del día" });
    for (const texto of [
      "Fatiga y somnolencia",
      "Checklist pre-uso",
      "Autorización de la salida",
    ]) {
      await expect(resumen).toContainText(texto);
    }
    await expect(resumen).toContainText("Sin fallas");
    expect(await c.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
    await info.attach("1-resumen", { body: await c.screenshot(), contentType: "image/png" });
    const [bajada] = await Promise.all([
      c.waitForEvent("download"),
      resumen.getByRole("button", { name: "Descargar PDF" }).click(),
    ]);
    expect(bajada.suggestedFilename()).toMatch(/^jornada-\d{4}-\d{2}-\d{2}\.pdf$/);
    await resumen.getByRole("button", { name: "Cerrar" }).click();
    await info.attach("2-mi-jornada", {
      body: await c.screenshot({ fullPage: true }),
      contentType: "image/png",
    });

    // Sin señal se sigue viendo lo del día y el PDF espera.
    await vc.contexto.setOffline(true);
    await c.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await c.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await fila.click();
    await expect(resumen).toContainText("Sin fallas");
    await expect(resumen).toContainText("El PDF se descarga cuando vuelva la señal", EN_VIVO);
    await expect(resumen.getByRole("button", { name: "Descargar PDF" })).toBeDisabled();
    await info.attach("3-sin-senal", { body: await c.screenshot(), contentType: "image/png" });
    await vc.contexto.setOffline(false);

    // SSOMA, desde la computadora.
    const s = vs.pagina;
    await s.goto("/mantenimiento/jornadas");
    const persona = s.getByRole("listitem", { name: conductor.nombre });
    await expect(persona).toContainText("Fatiga y somnolencia: Apto", EN_VIVO);
    await expect(persona).toContainText("IPERC: Falta su firma");
    await info.attach("4-jornadas-ssoma", {
      body: await s.screenshot(),
      contentType: "image/png",
    });
    const [deSsoma] = await Promise.all([
      s.waitForEvent("download"),
      persona.getByRole("button", { name: "Resumen en PDF" }).click(),
    ]);
    // WebKit cambia los espacios del nombre del archivo por «_».
    expect(deSsoma.suggestedFilename().replaceAll("_", " ")).toContain(conductor.nombre);
  } finally {
    await vc.contexto.close();
    await vs.contexto.close();
  }
});
