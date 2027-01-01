/** e2e/hora-de-llenado-sin-senal.spec.ts
 *
 * Lo que se llena sin señal conserva su hora (393 px). La señal «vuelve» tres horas después: se atrasa lo que está en la cola
 * del teléfono, que es lo mismo que haber esperado.
 *  1. Conductor de mina: fatiga, checklist e IPERC llegan con la hora en que los llenó; «Mi jornada» la sigue mostrando, y
 *     su líder ve en «Por confirmar» cuándo se llenó y cuándo llegó.
 *  2. Líder de mina: lo suyo, igual.
 */
import { expect, test, type Page } from "@playwright/test";

import {
  cuantos,
  esperarPrecarga,
  fatiga,
  iperc,
  irA,
  llenarChecklist,
  llenarFatiga,
  llenarIperc,
  personaConJornada,
  sinDesborde,
} from "./fixtures/jornadaDeMina";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const HORAS = 3;
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

/** Como si lo que está en la cola se hubiera llenado hace `HORAS`. Devuelve cuántos registros atrasó. */
const atrasarLaCola = (p: Page) =>
  p.evaluate(
    (ms) =>
      new Promise<number>((listo, falla) => {
        const abrir = indexedDB.open("mincore-offline");
        abrir.onerror = () => falla(abrir.error);
        abrir.onsuccess = () => {
          const tx = abrir.result.transaction("cola", "readwrite");
          const cola = tx.objectStore("cola");
          const todas = cola.getAll();
          todas.onsuccess = () => {
            for (const e of todas.result) cola.put({ ...e, creadoEn: e.creadoEn - ms });
          };
          tx.oncomplete = () => {
            abrir.result.close();
            listo(todas.result.length);
          };
          tx.onerror = () => falla(tx.error);
        };
      }),
    HORAS * 3_600_000
  );

type Fila = { id: number; creado_en: string; recibido_en: string | null };
const unico = async (p: Page, ruta: string): Promise<Fila> => {
  const filas = (await (await p.request.get(`/api/erp/${ruta}?pageSize=10`)).json()).data as Fila[];
  expect(filas, ruta).toHaveLength(1);
  return filas[0];
};
/** Entre que se llenó y que llegó pasaron las tres horas (y lo que tardó la prueba). */
const conSuHora = async (p: Page, ruta: string) => {
  const f = await unico(p, ruta);
  expect(f.recibido_en, ruta).not.toBeNull();
  const horas = (Date.parse(f.recibido_en!) - Date.parse(f.creado_en)) / 3_600_000;
  expect(horas, ruta).toBeGreaterThanOrEqual(HORAS);
  expect(horas, ruta).toBeLessThan(HORAS + 0.2);
  return f;
};
const horaDe = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-PE", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

test("el conductor llena su jornada sin señal y todo llega con la hora en que lo llenó; su líder ve las dos horas @celular", async ({
  page,
  request,
  browser,
  browserName,
}, info) => {
  // El WebKit de las pruebas corre sin service worker (ver playwright.config.ts): sin él no hay formatos guardados.
  test.skip(browserName === "webkit", "sin service worker no hay formatos ni tareas guardados");
  test.setTimeout(300_000);
  const { contexto, pagina, persona, tenantSlug } = await personaConJornada(
    page,
    request,
    browser,
    "conductor_mina",
    ["mantenimiento"]
  );
  const lider = await crearPersonaDeMina(page, "leader_mina", "53");
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
    data: { reglas: [{ tipo: "persona", id: persona.id }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);
  let delLider: Awaited<ReturnType<typeof entrarEnVentanaAparte>> | undefined;
  try {
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    await esperarPrecarga(pagina);
    await contexto.setOffline(true);
    await llenarFatiga(pagina);
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    await llenarChecklist(pagina, "Bien");
    await irA(pagina, "IPERC");
    await llenarIperc(pagina);
    await iperc(pagina).getByRole("button", { name: "Terminar" }).click();
    expect(await atrasarLaCola(pagina)).toBe(3);

    await contexto.setOffline(false);
    for (const ruta of ["fatiga", "checklists", "iperc"]) {
      await expect.poll(() => cuantos(pagina, ruta), { timeout: 120_000 }).toBe(1);
    }
    const f = await conSuHora(pagina, "fatiga");
    const c = await conSuHora(pagina, "checklists");
    const i = await conSuHora(pagina, "iperc");
    await irA(pagina, "Mi jornada");
    await expect(pagina.getByRole("button", { name: /Checklist pre-uso/ })).toContainText(
      horaDe(c.creado_en),
      { timeout: 60_000 }
    );
    await sinDesborde(pagina);
    await info.attach("1-mi-jornada", {
      body: await pagina.screenshot(),
      contentType: "image/png",
    });

    for (const [tipo, id] of [
      ["fatiga", f.id],
      ["iperc", i.id],
    ] as const) {
      const r = await pagina.request.post(`/api/erp/firmas/registros/${tipo}/${id}/dibujada`, {
        data: { firmaPng: PNG },
        headers: { Origin: new URL(pagina.url()).origin },
        maxRetries: 2,
      });
      expect(r.status(), await r.text()).toBe(201);
    }
    delLider = await entrarEnVentanaAparte(browser, tenantSlug, lider, {
      viewport: { width: 393, height: 852 },
    });
    const l = delLider.pagina;
    await l.getByRole("button", { name: "Por confirmar de tu equipo" }).click({ timeout: 30_000 });
    const ventana = l.getByRole("dialog", { name: "Por confirmar", exact: true });
    for (const fila of [f, c, i]) {
      await expect(
        ventana
          .getByText(
            new RegExp(
              `${horaDe(fila.creado_en)} \\(sin señal, llegó .*${horaDe(fila.recibido_en!)}\\)`
            )
          )
          .first()
      ).toBeVisible({ timeout: 20_000 });
    }
    await sinDesborde(l);
    await info.attach("2-por-confirmar", { body: await l.screenshot(), contentType: "image/png" });
  } finally {
    await delLider?.contexto.close();
    await contexto.close();
  }
});

test("la fatiga que el líder llena sin señal llega con la hora en que la llenó @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const { contexto, pagina } = await personaConJornada(page, request, browser, "leader_mina");
  try {
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    await contexto.setOffline(true);
    await llenarFatiga(pagina);
    await fatiga(pagina).getByRole("button", { name: "Terminar" }).click();
    expect(await atrasarLaCola(pagina)).toBe(1);
    await contexto.setOffline(false);
    await expect.poll(() => cuantos(pagina, "fatiga"), { timeout: 120_000 }).toBe(1);
    await conSuHora(pagina, "fatiga");
  } finally {
    await contexto.close();
  }
});
