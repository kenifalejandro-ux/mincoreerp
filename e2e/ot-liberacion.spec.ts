import { randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

test("el líder libera la unidad con un botón después de cerrar la orden @celular", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(
    request,
    ["ordenes_trabajo", "mantenimiento", "checklists"],
    "liberar"
  );
  const menu = page.getByRole("button", { name: "Órdenes de Trabajo", exact: true });
  await entrarPorPrimeraVez(page, empresa, menu);

  const config = await page.request.put("/api/erp/mantenimiento/config", {
    data: { exige_liberacion: true },
  });
  expect(config.ok(), await config.text()).toBeTruthy();
  const plantilla = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] },
  });
  expect(plantilla.status(), await plantilla.text()).toBe(201);
  const plantillaId = Number((await plantilla.json()).id);

  const dni = `95${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const temporal = "LiderLibera-9x";
  const nueva = "LiderLibera-7y";
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre: "Líder Libera", dni, password: temporal, rol: "leader_mina" },
  });
  expect(alta.status(), await alta.text()).toBe(201);
  const entrarLider = async (clave: string) => {
    await page.request.post("/api/auth/logout");
    const login = await page.request.post("/api/auth/login", {
      data: { tenantSlug: empresa.tenantSlug, identificador: dni, password: clave },
    });
    expect(login.status(), await login.text()).toBe(200);
    await page.goto("/");
  };

  await entrarLider(temporal);
  await page.getByLabel("Contraseña temporal").fill(temporal);
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(nueva);
  await page.getByLabel("Confirmar nueva contraseña").fill(nueva);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await expect(menu).toBeVisible();
  const checklist = await page.request.post("/api/erp/checklists", {
    data: {
      plantilla_id: plantillaId,
      activo_texto: "Volquete a liberar",
      items: [{ descripcion: "Frenos", estado: "malo" }],
    },
  });
  expect(checklist.status(), await checklist.text()).toBe(201);

  // El taller completa la orden (el administrador hace de mecánico).
  await page.request.post("/api/auth/logout");
  const admin = await page.request.post("/api/auth/login", {
    data: {
      tenantSlug: empresa.tenantSlug,
      email: empresa.email,
      password: `${empresa.password}Nueva`,
    },
  });
  expect(admin.status(), await admin.text()).toBe(200);
  const ordenes = (await (await page.request.get("/api/erp/ordenes_trabajo")).json()).data as {
    id: number;
  }[];
  const id = ordenes[0].id;
  for (const estado of ["en_progreso", "completada"]) {
    const r = await page.request.patch(`/api/erp/ordenes_trabajo/${id}/estado`, {
      data: { estado },
    });
    expect(r.status(), await r.text()).toBeLessThan(300);
  }

  await entrarLider(nueva);
  await expect(menu).toBeVisible();
  await page.setViewportSize({ width: 393, height: 852 });
  await menu.click();
  await expect(
    page.getByText("Pendiente de liberación del líder: la unidad sigue parada hasta que la libere.")
  ).toBeVisible();
  await page.getByRole("button", { name: "Liberar unidad", exact: true }).click();
  await expect(page.getByText(/^Unidad liberada por Líder Libera el /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Liberar unidad", exact: true })).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    "sin desborde horizontal a 393px"
  ).toBe(false);

  // También se ve en el detalle.
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.getByText(/^Unidad liberada por Líder Libera el /)).toHaveCount(2);
});
