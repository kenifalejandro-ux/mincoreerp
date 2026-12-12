import { expect, test } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";

test("la pantalla de firmas se adapta a celular y escritorio @celular", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const erroresDeConsola: string[] = [];
  page.on("console", (mensaje) => {
    if (mensaje.type() === "error") erroresDeConsola.push(mensaje.text());
  });
  const empresa = await crearEmpresaSola(request, "firmas", "firmas");
  const entrada = page.getByRole("button", { name: "Firmas digitales", exact: true });
  const titulo = page.getByRole("heading", { name: "Firmas digitales", level: 1 });
  await entrarPorPrimeraVez(page, empresa, entrada);

  if (!(await titulo.isVisible())) await entrada.click();
  await expect(titulo).toBeVisible();
  await expect(page.getByRole("button", { name: "Registrar este dispositivo" })).toBeVisible();
  await expect(page.getByText(/Todavía no tienes un dispositivo registrado/)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const erroresDespuesDeCargar = erroresDeConsola.length;

  for (const viewport of [
    { width: 393, height: 852 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(titulo).toBeVisible();
    const tieneDesbordeHorizontal = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(tieneDesbordeHorizontal, `Desborde horizontal a ${viewport.width}px`).toBe(false);
  }
  expect(erroresDeConsola.slice(erroresDespuesDeCargar)).toEqual([]);
});
