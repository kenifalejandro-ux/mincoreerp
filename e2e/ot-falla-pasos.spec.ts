import { randomBytes } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

/** Dibuja un trazo en el área de firma y la guarda. */
async function firmarDibujando(page: Page) {
  const lienzo = page.getByLabel("Área para dibujar la firma");
  await lienzo.scrollIntoViewIfNeeded();
  const caja = (await lienzo.boundingBox())!;
  await page.mouse.move(caja.x + 20, caja.y + 20);
  await page.mouse.down();
  await page.mouse.move(caja.x + 90, caja.y + 45, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Guardar firma dibujada" }).click();
}

test("la orden de falla muestra sus pasos y se firman @celular", async ({ page, request }) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(
    request,
    ["ordenes_trabajo", "mantenimiento", "checklists", "firmas"],
    "pasosot"
  );
  const menu = page.getByRole("button", { name: "Órdenes de Trabajo", exact: true });
  await entrarPorPrimeraVez(page, empresa, menu);

  // El administrador elige el modo en Configuración.
  const config = await page.request.put("/api/erp/mantenimiento/config", {
    data: { recepcion_ot_falla: "lider" },
  });
  expect(config.ok(), await config.text()).toBeTruthy();

  const plantilla = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] },
  });
  expect(plantilla.status(), await plantilla.text()).toBe(201);
  const plantillaId = Number((await plantilla.json()).id);

  // Un líder llena el checklist: es quien confirma y, además, quien la pasa al jefe.
  const dni = `97${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const temporal = "LiderTemporal-9x";
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: "Líder Pasos", dni, password: temporal, rol: "leader_mina" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { tenantSlug: empresa.tenantSlug, identificador: dni, password: temporal },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/");
  await page.getByLabel("Contraseña temporal").fill(temporal);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill("LiderNueva-7y");
  await page.getByLabel("Confirmar nueva contraseña").fill("LiderNueva-7y");
  await page.getByRole("button", { name: "Guardar y continuar" }).click();

  await expect(menu).toBeVisible();
  const checklist = await page.request.post("/api/erp/checklists", {
    data: {
      plantilla_id: plantillaId,
      activo_texto: "Volquete de prueba",
      items: [{ descripcion: "Frenos", estado: "malo" }],
    },
  });
  expect(checklist.status(), await checklist.text()).toBe(201);

  await menu.click();
  // La tarjeta avisa lo que le toca a esta persona sin abrir el detalle.
  const aviso = page.getByRole("status").filter({ hasText: /^Falta / });
  await expect(aviso).toHaveText("Falta tu firma de confirmación y tu firma de recepción");
  await page.getByRole("button", { name: "Ver detalle" }).click();
  const pasos = page.getByRole("region", { name: "Pasos de la falla" });
  await expect(pasos.getByText("Pendiente del líder")).toBeVisible();

  await page.setViewportSize({ width: 393, height: 852 });
  await pasos.getByRole("button", { name: "Firmar mi confirmación" }).click();
  await firmarDibujando(page);
  await expect(pasos.getByText(/^Firmó el/)).toBeVisible();

  await pasos.getByRole("button", { name: "Firmar recepción" }).click();
  await firmarDibujando(page);
  await expect(pasos.getByText(/^Pasada el/)).toBeVisible();
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(aviso).toHaveCount(0);

  const otro = await page.request.post("/api/erp/checklists", {
    data: {
      plantilla_id: plantillaId,
      activo_texto: "Volquete sin firma",
      items: [{ descripcion: "Frenos", estado: "malo" }],
    },
  });
  expect(otro.status(), await otro.text()).toBe(201);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    "sin desborde horizontal a 393px"
  ).toBe(false);

  // El mecánico ve qué falta para completar su orden, y nada de las ajenas.
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.request.post("/api/auth/logout");
  const admin = await page.request.post("/api/auth/login", {
    data: {
      tenantSlug: empresa.tenantSlug,
      email: empresa.email,
      password: `${empresa.password}Nueva`,
    },
  });
  expect(admin.status(), await admin.text()).toBe(200);
  const dniMecanico = `96${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const claveMecanico = "Mecanico-Pasos-9x";
  const mecanico = await page.request.post("/api/erp/usuarios", {
    data: { nombre: "Mecánico Pasos", dni: dniMecanico, password: claveMecanico, rol: "mecanico" },
  });
  expect(mecanico.status(), await mecanico.text()).toBe(201);
  const ordenes = (await (await page.request.get("/api/erp/ordenes_trabajo")).json()).data as {
    id: number;
    titulo: string;
  }[];
  const sinFirma = ordenes.find((o) => o.titulo.includes("Volquete sin firma"))!;
  const asignada = await page.request.patch(`/api/erp/ordenes_trabajo/${sinFirma.id}/asignado`, {
    data: { asignado_a: (await mecanico.json()).id },
  });
  expect(asignada.status(), await asignada.text()).toBe(200);

  await page.request.post("/api/auth/logout");
  const entra = await page.request.post("/api/auth/login", {
    data: { tenantSlug: empresa.tenantSlug, identificador: dniMecanico, password: claveMecanico },
  });
  expect(entra.status(), await entra.text()).toBe(200);
  await page.goto("/");
  await page.getByLabel("Contraseña temporal").fill(claveMecanico);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill("MecanicoNueva-7y");
  await page.getByLabel("Confirmar nueva contraseña").fill("MecanicoNueva-7y");
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await expect(menu).toBeVisible();
  await menu.click();
  await page.getByText("Volquete sin firma").first().click();
  await expect(
    page.getByText("Para completarla falta la firma de Líder Pasos, que llenó el checklist")
  ).toBeVisible();
});
