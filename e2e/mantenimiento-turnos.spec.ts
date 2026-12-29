/** e2e/mantenimiento-turnos.spec.ts
 *
 * F2b-1b: los paneles «Turnos» y «Personal y turnos» de Configuración, con una empresa que tiene SOLO el módulo
 * `mantenimiento`.
 *
 * 1. El administrador crea turnos; uno repetido avisa y no se guarda.
 * 2. Elige el turno de un conductor de mina; sigue ahí al volver y el turno cuenta una persona.
 * 3. Un turno con personas no se puede quitar (no tiene botón); vacío, sí.
 * 4. Si el guardado falla, la persona vuelve a su turno anterior.
 * 5. Pone la hora de entrada y de salida de un turno (#813), queda guardada, se quita, y entra en 393 px.
 */
import { randomBytes } from "node:crypto";

import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

// Sin service worker: así `page.route` puede simular los fallos del servidor.
test.use({ serviceWorkers: "block" });

const menuDe = (page: Page) =>
  page.getByRole("complementary", { name: "Menú de Gestión de mantenimiento" });

test("el administrador crea turnos y se los asigna a un conductor de mina", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "turnos");
  await entrarPorPrimeraVez(page, empresa, menuDe(page));

  // Un conductor de mina para asignarle turno (por la API, con la sesión del administrador).
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const nombre = `Conductor Turnos ${marca}`;
  const dni = `95${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre, dni, password: `Clave-${marca}-9x`, rol: "conductor_mina" },
  });
  expect(alta.status(), await alta.text()).toBe(201);

  await menuDe(page)
    .getByRole("button", { name: /^Configuración/ })
    .click();
  const turnos = page.getByRole("region", { name: "Turnos", exact: true });
  const personal = page.getByRole("region", { name: "Personal y turnos" });
  await expect(turnos).toBeVisible();
  await expect(turnos.getByText("Todavía no hay turnos.")).toBeVisible();

  // ── 1. Crear turnos; uno repetido avisa ──────────────────────────────
  const nuevoTurno = turnos.getByRole("textbox", { name: "Nombre del turno" });
  for (const t of ["Turno A", "Turno B"]) {
    await nuevoTurno.fill(t);
    await turnos.getByRole("button", { name: "Agregar" }).click();
    await expect(turnos.getByRole("listitem").filter({ hasText: t })).toBeVisible();
  }
  await nuevoTurno.fill("turno a");
  await turnos.getByRole("button", { name: "Agregar" }).click();
  await expect(turnos.getByRole("alert")).toContainText("Ya hay un turno");

  // ── 2. Elegir el turno del conductor ─────────────────────────────────
  await expect(personal.getByText(nombre, { exact: true })).toBeVisible();
  const selector = personal.getByRole("combobox", { name: `Turno de ${nombre}` });
  await expect(selector).toHaveValue("");
  await expect(personal.getByText("1 persona sin turno")).toBeVisible();
  await selector.selectOption({ label: "Turno A" });
  await expect(selector).toBeEnabled();
  await expect(personal.getByText("Todos tienen turno")).toBeVisible();
  await expect(turnos.getByText("1 persona")).toBeVisible();

  // Sigue ahí: el servidor lo guardó, y al salir de la pantalla y volver se ve el mismo turno.
  const guardado = await page.request.get("/api/erp/mantenimiento/personas");
  const personas = (await guardado.json()) as { nombre: string; turno_id: number | null }[];
  expect(personas.find((p) => p.nombre === nombre)?.turno_id).not.toBeNull();
  await menuDe(page)
    .getByRole("button", { name: /^Equipos/ })
    .click();
  await menuDe(page)
    .getByRole("button", { name: /^Configuración/ })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Personal y turnos" })
      .getByRole("combobox", { name: `Turno de ${nombre}` })
      .locator("option:checked")
  ).toHaveText("Turno A");

  // ── 3. Con personas no se puede quitar; vacío, sí ─────────────────────
  await expect(page.getByRole("button", { name: "Quitar el turno Turno A" })).toHaveCount(0);
  await page.getByRole("button", { name: "Quitar el turno Turno B" }).click();
  await expect(
    page.getByRole("region", { name: "Turnos", exact: true }).getByText("Turno B")
  ).toHaveCount(0);
});

test("si guardar el turno falla, la persona vuelve a su turno anterior", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "turnos-falla");
  await entrarPorPrimeraVez(page, empresa, menuDe(page));
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const nombre = `Líder Turnos ${marca}`;
  const dni = `94${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre, dni, password: `Clave-${marca}-9x`, rol: "leader_mina" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  const turno = await page.request.post("/api/erp/mantenimiento/turnos", {
    data: { nombre: "Noche" },
  });
  expect(turno.status()).toBe(201);

  await menuDe(page)
    .getByRole("button", { name: /^Configuración/ })
    .click();
  const selector = page
    .getByRole("region", { name: "Personal y turnos" })
    .getByRole("combobox", { name: `Turno de ${nombre}` });
  await expect(selector).toHaveValue("");

  await page.route("**/api/erp/mantenimiento/personas/*/turno", (ruta) =>
    ruta.fulfill({ status: 500, json: { message: "No se pudo guardar el turno (prueba)" } })
  );
  await selector.selectOption({ label: "Noche" });
  await expect(page.getByRole("alert")).toContainText("No se pudo guardar el turno");
  await expect(selector).toHaveValue("");
});

test("el administrador pone el horario de un turno", async ({ page, request }) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "turnos-horario");
  await entrarPorPrimeraVez(page, empresa, menuDe(page));
  const turno = await page.request.post("/api/erp/mantenimiento/turnos", {
    data: { nombre: "Noche" },
  });
  expect(turno.status()).toBe(201);

  const configuracion = menuDe(page).getByRole("button", { name: /^Configuración/ });
  await configuracion.click();
  const turnos = page.getByRole("region", { name: "Turnos", exact: true });
  await expect(turnos.getByRole("heading", { name: /Turnos/ })).toContainText("Nuevo");
  const entrada = turnos.getByLabel("Entrada de Noche");
  const salida = turnos.getByLabel("Salida de Noche");
  const guardar = turnos.getByRole("button", { name: "Guardar el horario de Noche" });
  await expect(entrada).toHaveValue("");
  await expect(guardar).toHaveCount(0);

  // Solo una de las dos horas: avisa y no guarda.
  await entrada.fill("18:00");
  await guardar.click();
  await expect(turnos.getByRole("alert")).toContainText("Pon la hora de entrada y la de salida");

  await salida.fill("06:00");
  await expect(turnos.getByText("Termina al día siguiente.")).toBeVisible();
  await guardar.click();
  await expect(guardar).toHaveCount(0);

  // Queda guardado: al salir y volver está.
  await menuDe(page)
    .getByRole("button", { name: /^Equipos/ })
    .click();
  await configuracion.click();
  await expect(entrada).toHaveValue("18:00");
  await expect(salida).toHaveValue("06:00");

  // Tamaño de teléfono.
  await page.setViewportSize({ width: 393, height: 851 });
  const desborde = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(desborde, "desborde horizontal a 393 px").toBeLessThanOrEqual(0);
  await turnos.screenshot({
    path: "test-results/turnos-horario-393.png",
    animations: "disabled",
  });

  // Borrar las dos horas le quita el horario.
  await entrada.fill("");
  await salida.fill("");
  await guardar.click();
  await expect(guardar).toHaveCount(0);
  const leidos = await page.request.get("/api/erp/jornada/turnos");
  expect(((await leidos.json()) as { data: unknown[] }).data).toEqual([]);
});
