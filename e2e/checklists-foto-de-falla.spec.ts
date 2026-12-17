/** e2e/checklists-foto-de-falla.spec.ts
 *
 * La foto (opcional) de una falla, que es el caso de campo: se llena SIN señal con su foto; al volver la red entran
 * el checklist y después la foto; se ve desde el checklist y la orden que genera la falla la trae.
 */
import { test, expect } from "@playwright/test";

import { botonRegistrar } from "./fixtures/checklists";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { entrarComoOperador } from "./fixtures/operador";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

test("sin señal: el checklist y la foto de su falla entran al volver la red @celular", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  const empresa = await crearEmpresaSola(request, ["checklists", "ordenes_trabajo"], "foto-falla");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Checklists" }).first()
  );
  const plantilla = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] },
  });
  expect(plantilla.status(), await plantilla.text()).toBe(201);
  // El administrador no llena checklists: los llena otra persona (aquí, un operador).
  await entrarComoOperador(page);
  const avisos: string[] = [];
  page.on("dialog", (d) => {
    avisos.push(d.message());
    void d.accept();
  });

  await page.getByRole("button", { name: "Nuevo Checklist" }).click();
  await page.getByLabel("Plantilla").selectOption({ label: "Pre-uso" });
  await page.getByLabel(/^Activo o lugar/).fill("Horno 4");
  const respuesta = page.getByRole("combobox", { name: "Respuesta: Frenos" });
  await expect(respuesta).toBeVisible();
  const foto = page.getByLabel("Foto de la falla: Frenos");
  // La foto solo se ofrece cuando la pregunta falla.
  await expect(foto).toHaveCount(0);

  await context.setOffline(true);
  await respuesta.selectOption("malo");
  await foto.setInputFiles({ name: "freno.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Foto lista")).toBeVisible();
  await botonRegistrar(page).click();
  await expect.poll(() => avisos.join(" ")).toContain("Sin conexión");

  await context.setOffline(false);
  const verFotos = page.getByRole("button", { name: /^Ver las fotos del checklist/ });
  await expect(verFotos).toHaveText("Fotos (1)", { timeout: 45_000 });
  await verFotos.click();
  const ventana = page.getByRole("dialog", { name: /^Fotos de las fallas del checklist/ });
  await expect(ventana.getByRole("img", { name: "Falla: Frenos" })).toBeVisible();

  const ordenes = (await (await page.request.get("/api/erp/ordenes_trabajo")).json()).data as {
    id: number;
  }[];
  expect(ordenes).toHaveLength(1);
  const enOrden = await page.request.get(`/api/erp/ordenes_trabajo/${ordenes[0].id}/fotos`);
  expect((await enOrden.json()).de_fallas).toMatchObject([{ descripcion: "Frenos" }]);
});
