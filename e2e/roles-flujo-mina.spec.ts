/** e2e/roles-flujo-mina.spec.ts
 *
 * Los perfiles del flujo de mina (migración 0218): «Conductor de mina», «Líder de mina», «Supervisor SSOMA» y
 * «Jefe de mantenimiento», por navegador.
 *
 * Lo que solo se ve en pantalla: (1) que el formulario de Usuarios ofrezca los cuatro perfiles y (2) que el
 * Supervisor SSOMA pueda entrar y salir de la aplicación sin una pantalla rota o en blanco.
 *
 * Al final da de baja al usuario: la cuota de usuarios del tenant cuenta los activos (ver
 * platformCuotas.service.ts), y sin la baja este spec se comería un cupo por corrida.
 */
import { randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginPorUI } from "./fixtures/auth";
import { adminA } from "./fixtures/entorno";

test("el formulario ofrece los perfiles de mina y el supervisor SSOMA entra sin pantalla rota @celular", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const admin = adminA();
  const marca = randomBytes(3).toString("hex").toUpperCase();
  const dni = `97${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const persona = {
    dni,
    password: `Conductor-${marca}-9x`,
    nombre: `Supervisor SSOMA E2E ${marca}`,
  };

  await loginPorUI(page, admin.email, admin.password);

  // ── 1. El formulario de alta ofrece los cuatro perfiles ─────────────
  await page.getByRole("button", { name: "Administración" }).click();
  await expect(page.getByRole("heading", { name: "Usuarios" })).toBeVisible();
  await page.getByRole("button", { name: "Nuevo usuario" }).click();
  for (const titulo of [
    "Conductor de mina",
    "Líder de mina",
    "Supervisor SSOMA",
    "Jefe de mantenimiento",
  ]) {
    await expect(page.getByRole("group").getByText(titulo, { exact: true })).toBeVisible();
  }
  await page.keyboard.press("Escape");

  // ── 2. Alta por la API: lo que se prueba es lo que viene después ────
  const alta = await page.request.post("/api/erp/usuarios", {
    data: {
      nombre: persona.nombre,
      dni: persona.dni,
      password: persona.password,
      rol: "supervisor_ssoma",
    },
  });
  expect(alta.status(), await alta.text()).toBe(201);

  // ── 3. El supervisor SSOMA entra sin ver módulos ajenos ──
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: persona.dni, password: persona.password },
  });
  expect(login.status()).toBe(200);
  await page.goto("/");
  const nueva = `Nueva-${marca}-7y`;
  await page.getByLabel("Contraseña temporal").fill(persona.password);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(nueva);
  await page.getByLabel("Confirmar nueva contraseña").fill(nueva);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();

  await expect(page.getByRole("button", { name: /^(Salir|Cerrar sesión)$/ })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/algo salió mal|error inesperado/i)).toHaveCount(0);
  for (const modulo of ["Combustible", "Almacén", "Equipos", "IPERC", "Órdenes de Trabajo"]) {
    await expect(page.getByRole("button", { name: modulo, exact: true })).toHaveCount(0);
  }
  // Checklists sí: el supervisor SSOMA los ve en consulta, pero no los llena.
  await expect(page.getByRole("button", { name: "Checklists", exact: true }).first()).toBeVisible();
  expect((await page.request.get("/api/erp/checklists")).status()).toBe(200);
  const llenar = await page.request.post("/api/erp/checklists", {
    data: { plantilla_id: 1, activo_texto: "X", items: [] },
  });
  expect(llenar.status()).toBe(403);
  const combustible = await page.request.get("/api/erp/combustible");
  expect([401, 403]).toContain(combustible.status());

  // ── Limpieza: dar de baja al usuario ────────────────────────────────
  await page.request.post("/api/auth/logout");
  await loginPorUI(page, admin.email, admin.password);
  const lista = await page.request.get("/api/erp/usuarios");
  const usuarios = (await lista.json()).data as { id: string; dni: string }[];
  const usuario = usuarios.find((u) => u.dni === persona.dni);
  expect(usuario).toBeTruthy();
  const baja = await page.request.patch(`/api/erp/usuarios/${usuario!.id}/estado`, {
    data: { estado: "inactivo", motivo: "Usuario de prueba automatizada" },
  });
  expect(baja.ok()).toBeTruthy();
});
