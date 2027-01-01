/** e2e/fixtures/jornadaDeMina.ts
 *
 * La jornada completa de una persona de mina (conductor o líder) a 393 px: crear la empresa con su unidad asignada, su
 * formato y su tarea de IPERC, y llenar fatiga, checklist e IPERC. Lo usan los specs que la prueban sin señal.
 */
import { expect, type Browser, type Page } from "@playwright/test";

import { abrirChecklist, checklist, responder, revisarYEnviar } from "./checklistPorPasos";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./personasMina";

const VIEWPORT = { width: 393, height: 852 };
export const PLACA = "VQ-101";

/** Una persona de mina con su unidad asignada, recién entrada a 393 px. `page` queda con la sesión del administrador. */
export async function personaConJornada(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Browser,
  rol: "conductor_mina" | "leader_mina" | "leader_mina2",
  /** Módulos además de los de la jornada (p. ej. Mantenimiento, donde se asigna el equipo de un líder). */
  ademas: string[] = []
) {
  const empresa = await crearEmpresaSola(
    request,
    ["flota", "checklists", "fatiga", "iperc", "firmas", ...ademas],
    "sinsenal"
  );
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const crear = async (ruta: string, data: object) => {
    const r = await page.request.post(`/api/erp/${ruta}`, { data });
    expect(r.status(), await r.text()).toBe(201);
    return (await r.json()) as { id: number };
  };
  await crear("checklists/plantillas", {
    nombre: "Pre-uso volquete",
    items: [
      { descripcion: "Frenos", critica: true },
      { descripcion: "Espejos", critica: false },
    ],
  });
  const { id } = await crear("iperc/lineas-base", {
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
  const ok = await page.request.patch(`/api/erp/iperc/lineas-base/${id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(ok.status(), await ok.text()).toBe(200);
  const persona = await crearPersonaDeMina(page, rol, "94");
  await crear("equipos", {
    placa_codigo: PLACA,
    tipo: "VOLQUETE",
    tipo_medidor: "horometro",
    conductor_nombre: persona.nombre,
    conductor_dni: persona.dni,
  });
  const ventana = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  return { ...ventana, persona, tenantSlug: empresa.tenantSlug };
}

export async function irA(p: Page, entrada: "Mi jornada" | "IPERC") {
  await p.getByRole("button", { name: "Mostrar menú" }).click();
  await p.locator("[data-menu-lateral] nav").getByRole("button", { name: entrada }).click();
  await expect(
    entrada === "IPERC"
      ? p.getByRole("button", { name: "Llenar IPERC" })
      : p.getByRole("heading", { name: "Tu jornada, en este orden" })
  ).toBeVisible({ timeout: 20_000 });
}

export const fatiga = (p: Page) => p.getByRole("dialog", { name: "Fatiga y somnolencia" });

/** El test completo, con la unidad asignada ya puesta. Deja la pantalla en el resultado. */
export async function llenarFatiga(p: Page, conSueno = false) {
  await p.getByRole("button", { name: "Empezar fatiga" }).click({ timeout: 30_000 });
  const f = fatiga(p);
  await expect(f.getByText(`Es tu unidad asignada: ${PLACA}`)).toBeVisible({ timeout: 20_000 });
  await f.getByRole("button", { name: "Empezar", exact: true }).click();
  for (let n = 1; n <= 8; n++) {
    await expect(f.getByText(`Pregunta ${n} de 8`)).toBeVisible();
    const si = n === 1 || (n === 2 && conSueno);
    await f.getByRole("button", { name: si ? "Sí" : "No", exact: true }).click();
    if (n === 8) await f.getByRole("button", { name: "Revisar", exact: true }).click();
  }
  await f.getByRole("button", { name: "Enviar test" }).click();
  await expect(f.getByRole("button", { name: "Terminar" })).toBeVisible({ timeout: 20_000 });
}

export async function llenarChecklist(p: Page, espejos: "Bien" | "Malo") {
  await abrirChecklist(p);
  const c = checklist(p);
  await expect(c.getByText(`Es tu unidad asignada: ${PLACA}`)).toBeVisible({ timeout: 20_000 });
  await c.getByRole("button", { name: "Empezar", exact: true }).click();
  await expect(c.getByRole("heading", { name: "Preguntas" })).toBeVisible({ timeout: 20_000 });
  await responder(p, "Frenos", "Bien");
  await responder(p, "Espejos", espejos);
  await revisarYEnviar(p);
  await c.getByRole("button", { name: "Terminar" }).click({ timeout: 20_000 });
}

export const iperc = (p: Page) => p.getByRole("dialog", { name: "IPERC continuo" });

/** Todo en regla: solo le falta firmar. Deja la pantalla en «enviado». */
export async function llenarIperc(p: Page) {
  await p.getByRole("button", { name: "Llenar IPERC" }).click({ timeout: 20_000 });
  const d = iperc(p);
  const seguir = () => d.getByRole("button", { name: "Siguiente", exact: true }).click();
  await d.getByRole("button", { name: /Carguío y transporte/ }).click();
  await seguir();
  // Al líder el formato le pide «Lugar o frente de trabajo».
  await d.getByLabel(/^Lugar( o frente de trabajo)?$/).fill("Cantera Norte");
  await d.getByRole("button", { name: "Rutinaria", exact: true }).click();
  await d
    .getByRole("group", { name: "¿Requiere PETAR?" })
    .getByRole("button", { name: "No" })
    .click();
  await seguir();
  await d.getByRole("button", { name: "Comprendo y cumpliré: Caída de rocas" }).click();
  await seguir();
  await d
    .getByRole("region", { name: "Riesgos críticos" })
    .getByRole("button", { name: "Equipos móviles pesados" })
    .click();
  await seguir();
  await d
    .getByRole("region", { name: "Verificación del EPP" })
    .getByRole("button", { name: "Casco" })
    .click();
  await seguir();
  for (const bloque of ["Orden y limpieza", "Herramientas y equipos"]) {
    await expect(d.getByRole("heading", { name: bloque })).toBeVisible();
    for (const boton of await d.getByRole("button", { name: /: Sí$/ }).all()) await boton.click();
    await seguir();
  }
  await d.getByRole("button", { name: "Enviar IPERC" }).click();
  await expect(d.getByRole("button", { name: "Terminar" })).toBeVisible({ timeout: 20_000 });
}

export async function firmar(p: Page) {
  const lienzo = p.locator("canvas#firma-dibujada");
  await lienzo.scrollIntoViewIfNeeded();
  const caja = await lienzo.boundingBox();
  if (!caja) throw new Error("No se ve el área de la firma");
  await p.mouse.move(caja.x + caja.width * 0.2, caja.y + caja.height * 0.5);
  await p.mouse.down();
  await p.mouse.move(caja.x + caja.width * 0.5, caja.y + caja.height * 0.2, { steps: 6 });
  await p.mouse.move(caja.x + caja.width * 0.8, caja.y + caja.height * 0.7, { steps: 6 });
  await p.mouse.up();
  await p.getByRole("button", { name: "Guardar firma dibujada" }).click();
}

export const cuantos = async (p: Page, ruta: string) => {
  const r = await p.request.get(`/api/erp/${ruta}?pageSize=10`);
  return ((await r.json()).data ?? []).length as number;
};
export const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393);

/** Espera a que lo de la precarga esté en el teléfono: los formatos, las unidades, las tareas y las reglas de salida. */
export const esperarPrecarga = (p: Page) =>
  expect
    .poll(
      () =>
        p.evaluate(async () => {
          const cache = await caches.open("erp-catalogos-v1");
          const rutas = (await cache.keys()).map((r) => new URL(r.url).pathname);
          return (
            rutas.some((r) => /\/checklists\/plantillas\/\d+$/.test(r)) &&
            rutas.includes("/api/erp/checklists/unidades") &&
            rutas.includes("/api/erp/iperc/para-llenar") &&
            Object.keys(localStorage).some((k) => k.startsWith("mincore.reglasSalida."))
          );
        }),
      { timeout: 60_000 }
    )
    .toBe(true);
