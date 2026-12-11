import { randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginPorUI } from "./fixtures/auth";
import { adminA } from "./fixtures/entorno";

test("conductor mina ve órdenes sin acciones de escritura @celular", async ({ page }) => {
  test.setTimeout(90_000);
  const admin = adminA();
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const dni = `98${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const password = `Conductor-${marca}-9x`;

  await loginPorUI(page, admin.email, admin.password);
  const alta = await page.request.post("/api/erp/usuarios", {
    data: {
      nombre: `Conductor Órdenes E2E ${marca}`,
      dni,
      password,
      rol: "conductor_mina",
    },
  });
  expect(alta.status(), await alta.text()).toBe(201);

  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: dni, password },
  });
  expect(login.status()).toBe(200);
  await page.goto("/");
  const nueva = `Nueva-${marca}-7y`;
  await page.getByLabel("Contraseña temporal").fill(password);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(nueva);
  await page.getByLabel("Confirmar nueva contraseña").fill(nueva);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();

  // Primero se entra con el ancho normal: a 393 px el menú es un cajón que tapa el botón.
  await expect(page.getByRole("button", { name: "Órdenes de Trabajo", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Órdenes de Trabajo", exact: true }).click();
  await expect(page.getByText("Las órdenes que me corresponden")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Nueva Orden|Iniciar|Completar|Cancelar|Eliminar|Reasignar/i })
  ).toHaveCount(0);

  await page.setViewportSize({ width: 393, height: 852 });
  await expect(page.getByText("Las órdenes que me corresponden")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Nueva Orden|Iniciar|Completar|Cancelar|Eliminar|Reasignar/i })
  ).toHaveCount(0);

  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByText("Las órdenes que me corresponden")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Nueva Orden|Iniciar|Completar|Cancelar|Eliminar|Reasignar/i })
  ).toHaveCount(0);

  await page.request.post("/api/auth/logout");
  await loginPorUI(page, admin.email, admin.password);
  const lista = await page.request.get("/api/erp/usuarios");
  const usuarios = (await lista.json()).data as { id: string; dni: string }[];
  const usuario = usuarios.find((u) => u.dni === dni);
  expect(usuario).toBeTruthy();
  const baja = await page.request.patch(`/api/erp/usuarios/${usuario!.id}/estado`, {
    data: { estado: "inactivo", motivo: "Usuario de prueba automatizada" },
  });
  expect(baja.ok()).toBeTruthy();
});
