/** e2e/celular-mina-sin-senal.spec.ts
 *
 * La jornada del conductor de mina cuando se queda sin señal (393 px), en una empresa con Flota, Checklists, Fatiga,
 * IPERC y Firmas:
 *  1. Recién entró y se queda sin señal: llena fatiga, checklist e IPERC sin haberlos abierto antes. Al salir, volver y
 *     recargar siguen hechos, no se ofrecen otra vez, llegan una sola vez y la fatiga se firma después.
 *  2. «Hoy no conduces» sin señal: sigue así al salir y volver, no dice que se avisó al líder hasta que se envía, y el
 *     IPERC no le dice que puede empezar.
 *  3. La salida por autorizar y rechazada: el IPERC lo dice, y cambia solo cuando la deciden.
 */
import { test, expect } from "@playwright/test";

import {
  PLACA,
  cuantos,
  esperarPrecarga,
  fatiga,
  firmar,
  iperc,
  irA,
  llenarChecklist,
  llenarFatiga,
  llenarIperc,
  personaConJornada,
  sinDesborde,
} from "./fixtures/jornadaDeMina";

test("sin haber abierto nada antes, llena su jornada sin señal, no se le pide otra vez y llega una sola vez @celular", async ({
  page,
  request,
  browser,
  browserName,
}, info) => {
  // El WebKit de las pruebas corre sin service worker (ver playwright.config.ts), y aquí se prueba lo que él guarda.
  test.skip(browserName === "webkit", "sin service worker no hay formatos ni tareas guardados");
  test.setTimeout(300_000);
  const { contexto, pagina } = await personaConJornada(page, request, browser, "conductor_mina");
  const foto = async (nombre: string) =>
    info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
  try {
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    await esperarPrecarga(pagina);

    await contexto.setOffline(true);
    await llenarFatiga(pagina);
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    await llenarChecklist(pagina, "Bien");
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toContainText(
      "Falta enviar"
    );

    // Sale, vuelve y hasta recarga la app: lo que llenó sigue hecho y no se le ofrece de nuevo.
    await irA(pagina, "IPERC");
    await llenarIperc(pagina);
    await iperc(pagina).getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("Falta enviar", { exact: true })).toBeVisible();
    await expect(pagina.getByText("Cargando…")).toHaveCount(0);
    await sinDesborde(pagina);
    await foto("1-mis-iperc-sin-senal");
    await pagina.reload();
    await irA(pagina, "Mi jornada");
    await expect(pagina.getByRole("button", { name: "Fatiga y somnolencia" })).toContainText(
      "falta enviar"
    );
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toContainText(
      "Guardado en tu teléfono"
    );
    await expect(pagina.getByRole("button", { name: /^Empezar/ })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: /^Firmar/ })).toHaveCount(0);
    await sinDesborde(pagina);
    await foto("2-mi-jornada-sin-senal");

    await contexto.setOffline(false);
    // Tras recargar sin red, el Firefox de las pruebas no avisa que volvió la señal: la app lo nota en su repaso de cada
    // minuto (useEnVivo), y recién ahí envía.
    for (const ruta of ["fatiga", "checklists", "iperc"]) {
      await expect.poll(() => cuantos(pagina, ruta), { timeout: 120_000 }).toBe(1);
    }
    await expect(pagina.getByText("Apta: puede salir").first()).toBeVisible({ timeout: 60_000 });

    // La fatiga que no se pudo firmar sin señal se firma desde aquí.
    await pagina.getByRole("button", { name: /^Firmar la fatiga/ }).click();
    await foto("3-firmar-la-fatiga");
    await firmar(pagina);
    await expect(pagina.getByText("Falta tu firma en la fatiga")).toHaveCount(0, {
      timeout: 20_000,
    });
    for (const ruta of ["fatiga", "checklists", "iperc"]) {
      expect(await cuantos(pagina, ruta), ruta).toBe(1);
    }
  } finally {
    await contexto.close();
  }
});

test("«Hoy no conduces» sin señal sigue mandando al salir y volver, y el IPERC no dice que puede empezar @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const { contexto, pagina } = await personaConJornada(page, request, browser, "conductor_mina");
  const foto = async (nombre: string) =>
    info.attach(nombre, { body: await pagina.screenshot(), contentType: "image/png" });
  try {
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    // Las dos pantallas abiertas una vez con señal: en WebKit no hay service worker que las guarde.
    await irA(pagina, "IPERC");
    await irA(pagina, "Mi jornada");

    await contexto.setOffline(true);
    await llenarFatiga(pagina, true);
    const aviso = pagina.getByRole("alert").filter({ hasText: "Hoy no conduces" });
    await expect(fatiga(pagina).getByText(/Avísale tú a tu líder/)).toBeVisible();
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    await expect(aviso).toContainText("Avísale tú a tu líder");

    await irA(pagina, "IPERC");
    await irA(pagina, "Mi jornada");
    await expect(aviso).toBeVisible();
    await expect(aviso).not.toContainText("Se avisó");
    await expect(pagina.getByRole("button", { name: /^Empezar/ })).toHaveCount(0);
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toBeDisabled();
    await sinDesborde(pagina);
    await foto("1-no-conduce-sin-senal");

    await contexto.setOffline(false);
    await expect.poll(() => cuantos(pagina, "fatiga"), { timeout: 60_000 }).toBe(1);
    await expect(aviso).toContainText("Se avisó a tu líder", { timeout: 60_000 });

    await irA(pagina, "IPERC");
    await llenarIperc(pagina);
    const d = iperc(pagina);
    await expect(d.getByText("No empieces la tarea")).toBeVisible();
    await expect(d.getByText("Tu test de fatiga: hoy no conduces")).toBeVisible();
    await firmar(pagina);
    await expect(d.getByText("La firma quedó guardada.")).toBeVisible({ timeout: 20_000 });
    await d.getByRole("button", { name: "Terminar" }).click();
    await expect(pagina.getByText("No empieces la tarea")).toBeVisible();
    await expect(pagina.getByText("Puedes empezar la tarea")).toHaveCount(0);
    await sinDesborde(pagina);
    await foto("2-iperc-no-conduce");
  } finally {
    await contexto.close();
  }
});

test("con la salida por autorizar o rechazada el IPERC no dice que puede empezar, y cambia solo @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const { contexto, pagina } = await personaConJornada(page, request, browser, "conductor_mina");
  try {
    await llenarFatiga(pagina);
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    await llenarChecklist(pagina, "Malo");
    await expect(pagina.getByText("Esperando autorización").first()).toBeVisible({
      timeout: 20_000,
    });

    await irA(pagina, "IPERC");
    await llenarIperc(pagina);
    const d = iperc(pagina);
    await firmar(pagina);
    await expect(d.getByText("Todavía no empieces la tarea")).toBeVisible({ timeout: 20_000 });
    await expect(d.getByText(`Falta que autoricen la salida de ${PLACA}`)).toBeVisible();
    await d.getByRole("button", { name: "Terminar" }).click();

    const { data } = await (await page.request.get("/api/erp/checklists?pageSize=5")).json();
    const decidir = await page.request.patch(`/api/erp/checklists/${data[0].id}/salida`, {
      data: { autoriza: false, motivo: "Falta el espejo derecho" },
    });
    expect(decidir.status(), await decidir.text()).toBe(200);
    await expect(pagina.getByText(`No autorizaron la salida de ${PLACA}`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(pagina.getByText("Puedes empezar la tarea")).toHaveCount(0);
    await sinDesborde(pagina);
    await info.attach("1-salida-rechazada", {
      body: await pagina.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contexto.close();
  }
});
