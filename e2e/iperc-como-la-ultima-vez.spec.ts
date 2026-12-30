/** e2e/iperc-como-la-ultima-vez.spec.ts
 *
 * «Usar lo de la última vez» (#836): apagado se llena todo; el administrador lo enciende por tarea y el conductor, con el
 * celular ya abierto, puede enviar con «Todo igual» (también sin señal) o corregir con «Hay un cambio».
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };

test("SSOMA o el administrador lo encienden y el conductor envía con «Todo igual» @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento"], "ipultima");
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

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "74");
  const vc = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const c = vc.pagina;
  const d = c.getByRole("dialog", { name: "IPERC continuo" });
  const seguir = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
  const titulo = (nombre: string) => d.getByRole("heading", { name: nombre });
  const elegirTarea = async () => {
    await c.getByRole("button", { name: "Llenar IPERC" }).click();
    await d.getByRole("button", { name: /Carguío y transporte/ }).click();
    await seguir();
  };
  const comprender = async () => {
    await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
    await seguir();
  };
  const enviar = async () => {
    await d.getByRole("button", { name: "Enviar IPERC" }).click();
    await expect(d.getByRole("button", { name: "Terminar" })).toBeVisible({ timeout: 20_000 });
    await d.getByRole("button", { name: "Terminar" }).click();
  };
  const losSuyos = async () =>
    (
      (await (await c.request.get("/api/erp/iperc?pageSize=20")).json()).data as { id: number }[]
    ).map((i) => i.id);
  const detalle = async (ipercId: number) =>
    (await c.request.get(`/api/erp/iperc/${ipercId}`)).json();
  try {
    await c.getByRole("button", { name: "Mostrar menú" }).click({ timeout: 30_000 });
    await c.getByRole("navigation").getByRole("button", { name: "IPERC" }).click();

    // Primera vez, con el interruptor apagado: se llena todo.
    await elegirTarea();
    await d.getByLabel("Lugar", { exact: true }).fill("Cantera Norte");
    await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
    await d
      .getByRole("group", { name: "¿Requiere PETAR?" })
      .getByRole("button", { name: "No" })
      .click();
    await seguir();
    await comprender();
    await d.getByRole("button", { name: "Operación de equipos móviles pesados" }).click();
    await seguir();
    await d.getByRole("button", { name: "Casco" }).click();
    await seguir();
    for (const bloque of ["Orden y limpieza", "Herramientas y equipos"]) {
      await expect(titulo(bloque)).toBeVisible();
      for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
      if (bloque === "Orden y limpieza") {
        await d.getByRole("button", { name: "Tachos de basura: No" }).click();
      }
      await seguir();
    }
    await enviar();

    // Con él apagado, la siguiente vez no se ofrece nada.
    await elegirTarea();
    await expect(titulo("Datos del trabajo")).toBeVisible();
    await d.getByRole("button", { name: "Cerrar" }).click();

    // Se enciende en la pestaña «Llenado del IPERC continuo».
    await page.getByRole("button", { name: "IPERC" }).first().click();
    await page.getByRole("button", { name: "Llenado del IPERC continuo" }).click();
    const interruptor = page.getByRole("switch", {
      name: "Usar lo de la última vez: Carguío y transporte",
    });
    await expect(interruptor).toHaveAttribute("aria-checked", "false");
    await interruptor.click();
    await expect(interruptor).toHaveAttribute("aria-checked", "true");
    await info.attach("1-interruptor", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    // El conductor, sin recargar: «Todo igual» va directo a los peligros, que se confirman cada día.
    await expect(async () => {
      await elegirTarea();
      const esta = await titulo("Como la última vez").isVisible();
      if (!esta) await d.getByRole("button", { name: "Cerrar" }).click();
      expect(esta).toBe(true);
    }).toPass({ timeout: 30_000 });
    // Por bloques, en el orden en que se llena.
    const bloqueDe = (nombre: string) => d.getByRole("region", { name: nombre });
    await expect(bloqueDe("Datos del trabajo")).toContainText("Cantera Norte");
    await expect(bloqueDe("Riesgos críticos")).toContainText("1 de 16 marcados");
    await expect(bloqueDe("Verificación del EPP").getByRole("listitem")).toHaveText(["Casco"]);
    await expect(bloqueDe("Verificación del EPP")).toContainText("Sin marcar: Respirador");
    await expect(bloqueDe("Orden y limpieza")).toContainText("Tachos de basura: No");
    await expect(bloqueDe("Herramientas y equipos")).toContainText("Todo en Sí");
    expect(await c.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);
    await info.attach("2-como-la-ultima-vez", {
      body: await c.screenshot(),
      contentType: "image/png",
    });
    await d.getByRole("button", { name: "Todo igual" }).click();
    await seguir();
    await expect(d.getByRole("alert")).toContainText("Comprendo y cumpliré");
    await comprender();
    await expect(titulo("Revisa y envía")).toBeVisible();
    await enviar();
    await expect.poll(async () => (await losSuyos()).length).toBe(2);
    const [segundo, primero] = await losSuyos();
    const [a, b] = [await detalle(primero), await detalle(segundo)];
    expect(b.verificacion).toEqual(a.verificacion);
    expect(b).toMatchObject({ lugar: "Cantera Norte", clasificacion: "rutinaria" });

    // «Hay un cambio»: las pantallas vienen marcadas y corrige solo lo que cambió.
    await elegirTarea();
    await d.getByRole("button", { name: "Hay un cambio" }).click();
    await expect(d.getByLabel("Lugar", { exact: true })).toHaveValue("Cantera Norte");
    await seguir();
    await comprender();
    await expect(
      d.getByRole("button", { name: "Operación de equipos móviles pesados" })
    ).toHaveAttribute("aria-pressed", "true");
    await seguir();
    await d.getByRole("button", { name: "Guantes" }).click();
    await seguir();
    await seguir();
    await seguir();
    await enviar();
    await expect.poll(async () => (await losSuyos()).length).toBe(3);
    const tercero = await detalle((await losSuyos())[0]);
    expect(tercero.verificacion.epp).toMatchObject({ casco: true, guantes: true });

    // Sin señal: usa lo último guardado en el teléfono y llega al volver la red.
    await vc.contexto.setOffline(true);
    await elegirTarea();
    await expect(bloqueDe("Verificación del EPP").getByRole("listitem")).toHaveText([
      "Casco",
      "Guantes",
    ]);
    await d.getByRole("button", { name: "Todo igual" }).click();
    await comprender();
    await enviar();
    await vc.contexto.setOffline(false);
    await expect.poll(async () => (await losSuyos()).length, { timeout: 60_000 }).toBe(4);
  } finally {
    await vc.contexto.close();
  }
});
