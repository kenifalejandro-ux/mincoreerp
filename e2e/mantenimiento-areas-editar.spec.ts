/** e2e/mantenimiento-areas-editar.spec.ts
 *
 * Áreas de Mantenimiento (#741), por pantalla, con una empresa que tiene SOLO Mantenimiento:
 *  1. Cambiar el nombre de un área; uno repetido avisa.
 *  2. Desactivar un área: sale marcada «Inactiva» y ya no se ofrece al registrar un equipo; al activarla vuelve.
 */
import { randomBytes } from "node:crypto";

import { test, expect } from "@playwright/test";

import { crearEmpresaSola } from "./fixtures/empresaSola";
import { alEcosistema, entradaDelMenu } from "./fixtures/preventivo";

test("se cambia el nombre de un área y se activa o desactiva sin perder nada", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "mantenimiento", "areas-editar");
  await alEcosistema(page, empresa);

  const m = randomBytes(2).toString("hex").toUpperCase();
  const mal = `Personal_mina ${m}`;
  const bien = `Personal mina ${m}`;
  const otra = `Cantera ${m}`;
  for (const nombre of [mal, otra]) {
    const r = await page.request.post("/api/erp/mantenimiento/areas", { data: { nombre } });
    expect(r.status(), await r.text()).toBe(201);
  }

  await entradaDelMenu(page, "Configuración").click();
  const areas = page.getByRole("region", { name: "Áreas", exact: true });
  await expect(areas.getByRole("listitem").filter({ hasText: mal })).toBeVisible();

  // ── 1. Cambiar el nombre ──
  await areas.getByRole("button", { name: `Cambiar el nombre del área ${mal}` }).click();
  const campo = areas.getByRole("textbox", { name: `Nuevo nombre del área ${mal}` });
  await campo.fill(otra);
  await areas.getByRole("button", { name: "Guardar el nombre" }).click();
  await expect(areas.getByRole("alert")).toContainText("Ya hay un área");
  await campo.fill(bien);
  await areas.getByRole("button", { name: "Guardar el nombre" }).click();
  await expect(areas.getByRole("listitem").filter({ hasText: bien })).toBeVisible();
  await expect(areas.getByRole("listitem").filter({ hasText: mal })).toHaveCount(0);

  // ── 2. Desactivar y activar ──
  const abrirFormulario = async () => {
    await entradaDelMenu(page, "Equipos").click();
    await page.getByRole("button", { name: "Nuevo equipo" }).click();
    return page.getByRole("dialog");
  };
  const activa = areas.getByRole("checkbox", { name: `Área ${bien} activa` });
  await activa.click();
  await expect(activa).not.toBeChecked();
  await expect(areas.getByRole("listitem").filter({ hasText: bien })).toContainText("Inactiva");

  let formulario = await abrirFormulario();
  await expect(formulario.getByRole("option", { name: bien })).toHaveCount(0);
  await expect(formulario.getByRole("option", { name: otra })).toHaveCount(1);
  await page.keyboard.press("Escape");

  await entradaDelMenu(page, "Configuración").click();
  await activa.click();
  await expect(activa).toBeChecked();
  await expect(areas.getByRole("listitem").filter({ hasText: bien })).not.toContainText("Inactiva");
  formulario = await abrirFormulario();
  await expect(formulario.getByRole("option", { name: bien })).toHaveCount(1);
});
