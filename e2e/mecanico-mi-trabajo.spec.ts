/** e2e/mecanico-mi-trabajo.spec.ts
 *
 * La pantalla del mecánico («Mi trabajo»): entra con su DNI, ve solo su orden, la empieza (corre el cronómetro),
 * la pausa y reanuda, sube una foto, marca la tarea, anota un repuesto y la completa.
 */
import { randomBytes } from "node:crypto";

import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

test("el mecánico trabaja su orden de principio a fin @celular", async ({ page, request }) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "ordenes_trabajo", "mecanico");
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "Salir" }));

  const marca = randomBytes(3).toString("hex").toUpperCase();
  const dni = `91${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const clave = `Mecanico-${marca}-9x`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: `Mecánico ${marca}`, dni, password: clave, rol: "mecanico" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  const mecanico = (await alta.json()) as { id: string };
  for (const [titulo, asignado] of [
    [`Frenos ${marca}`, mecanico.id],
    [`De otro ${marca}`, undefined],
  ]) {
    const r = await page.request.post("/api/erp/ordenes_trabajo", {
      data: {
        activo_texto: "Horno 4",
        titulo,
        asignado_a: asignado,
        tareas: [{ descripcion: "Revisar pastillas" }],
      },
    });
    expect(r.status(), await r.text()).toBe(201);
  }

  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: dni, password: clave },
  });
  expect(login.status()).toBe(200);
  await page.goto("/");
  const nueva = `Nueva-${marca}-7y`;
  await page.getByLabel("Contraseña temporal").fill(clave);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(nueva);
  await page.getByLabel("Confirmar nueva contraseña").fill(nueva);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();

  const titulo = page.getByRole("heading", { name: /^Mi trabajo/ });
  if (!(await titulo.isVisible().catch(() => false))) {
    const menu = page.getByRole("button", { name: "Órdenes de Trabajo", exact: true });
    await menu.or(titulo).first().waitFor({ timeout: 20_000 });
    if (!(await titulo.isVisible())) await menu.click();
  }
  await expect(titulo).toBeVisible();
  await expect(page.getByText(`De otro ${marca}`)).toHaveCount(0);

  await page.getByRole("button", { name: new RegExp(`Frenos ${marca}`) }).click();
  await page.getByRole("button", { name: "Empezar" }).click();
  await expect(page.getByRole("button", { name: "Completar orden" })).toBeVisible();

  // Empezar pone a correr el cronómetro; pausar pide el motivo y deja la orden «En espera».
  await expect(page.getByRole("timer")).toBeVisible();
  await page.getByRole("button", { name: "Pausar" }).click();
  await page.getByRole("textbox", { name: "Motivo de la pausa" }).fill("Falta un repuesto");
  await page.getByRole("button", { name: "Guardar pausa" }).click();
  await expect(page.getByText("En espera: Falta un repuesto")).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);
  await page.getByRole("button", { name: "Reanudar" }).click();
  await expect(page.getByRole("timer")).toBeVisible();

  // La foto de la falla: se sube, se ve la miniatura y se abre en grande.
  const fotos = page.getByRole("region", { name: "Fotos" });
  await fotos.locator('input[type="file"]').setInputFiles({
    name: "falla.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    ),
  });
  await expect(fotos.getByRole("img", { name: /^Foto 1 de la orden/ })).toBeVisible();
  await fotos.getByRole("button", { name: "Ver la foto 1" }).click();
  await page
    .getByRole("dialog", { name: "Foto de la orden" })
    .getByRole("button", { name: "Cerrar" })
    .click();

  const tarea = page.getByRole("checkbox", { name: "Revisar pastillas" });
  await tarea.check();
  await expect(page.getByRole("heading", { name: "Tareas · 1 de 1" })).toBeVisible();

  await page.getByRole("textbox", { name: "Repuesto" }).fill("Pastillas");
  await page.getByRole("button", { name: "Anotar" }).click();
  await expect(page.getByText("1 × Pastillas")).toBeVisible();

  await page.getByRole("button", { name: "Completar orden" }).click();
  await expect(page.getByText("No tienes órdenes pendientes.")).toBeVisible();
  await page.getByRole("button", { name: "Terminadas (1)" }).click();
  await expect(page.getByText(`Frenos ${marca}`)).toBeVisible();
});
