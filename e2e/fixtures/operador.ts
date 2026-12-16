import { randomBytes } from "node:crypto";

import { expect, type Page } from "@playwright/test";

/** Desde una sesión de administrador: crea un operador y entra con él (cambio de clave incluido). Sirve para
 *  los specs que usan el Checklists del menú, que con Gestión de mantenimiento el administrador ya no ve. */
export async function entrarComoOperador(page: Page) {
  const dni = `94${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const temporal = "OperadorTemporal-9x";
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: "Operador E2E", dni, password: temporal, rol: "operador" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  await page.request.post("/api/auth/logout");
  const login = await page.request.post("/api/auth/login", {
    data: { identificador: dni, password: temporal },
  });
  expect(login.status(), await login.text()).toBe(200);
  await page.goto("/");
  await page.getByLabel("Contraseña temporal").fill(temporal);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill("OperadorNueva-7y");
  await page.getByLabel("Confirmar nueva contraseña").fill("OperadorNueva-7y");
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await page.getByRole("button", { name: "Checklists" }).first().click();
}
