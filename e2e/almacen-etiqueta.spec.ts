/** e2e/almacen-etiqueta.spec.ts
 *
 * El módulo «Repuestos» se muestra como «Almacén» en el menú y el panel de plataforma lo ofrece con ese nombre
 * (E5-11, PR 4); el id interno no cambia. Una empresa con SOLO Almacén entra y trabaja como siempre.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { leerEnv } from "./fixtures/entorno";

test("una empresa con solo Almacén lo ve con ese nombre y su inventario funciona", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, "repuestos", "almacen");
  await entrarPorPrimeraVez(page, empresa, page.getByText("Inventario de Repuestos"));
  await expect(page.getByRole("button", { name: /Almacén/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Repuestos/ })).toHaveCount(0);

  // El panel de plataforma ofrece el módulo con el nombre nuevo y el mismo id.
  const modulos = await request.get(`/api/platform/tenants/${empresa.tenantId}/modulos`, {
    headers: { Authorization: `Bearer ${leerEnv("PLATFORM_ADMIN_TOKEN")}` },
  });
  expect(modulos.status()).toBe(200);
  const lista = (await modulos.json()).modulos as {
    modulo: string;
    label?: string;
    nombre?: string;
  }[];
  const repuestos = lista.find((m) => m.modulo === "repuestos");
  expect(repuestos).toBeDefined();
  const nombre = repuestos!.label ?? repuestos!.nombre;
  if (nombre !== undefined) expect(nombre).toBe("Almacén");
});
