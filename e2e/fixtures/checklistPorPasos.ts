/** e2e/fixtures/checklistPorPasos.ts
 *
 * Los pasos del checklist del celular de mina (Mi jornada → Checklist pre-uso), para los specs que lo llenan:
 * 1. datos, 2. preguntas, 3. revisar y enviar, 4. enviado.
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** Una foto de 1×1 px: lo único que importa es que sea una imagen válida. */
export const FOTO_DE_PRUEBA = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

/** El formulario abierto (un diálogo a pantalla completa sobre «Mi jornada»). */
export const checklist = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Checklist pre-uso" });

/** «Empezar checklist» (o «Hacer otro checklist», que está colapsado en «Más opciones», #786) en «Mi jornada». */
export async function abrirChecklist(page: Page) {
  const boton = page.getByRole("button", { name: /^(Empezar|Hacer otro) checklist$/ });
  const mas = page.getByText("Más opciones", { exact: true });
  if (!(await boton.isVisible()) && (await mas.isVisible())) await mas.click();
  await boton.click();
  await expect(checklist(page)).toBeVisible();
}

/** Paso 1: el activo (empresa sin unidades) y adelante. El formato ya viene si la empresa tiene uno solo. */
export async function llenarDatos(page: Page, activo: string) {
  const f = checklist(page);
  await f.getByLabel(/^Activo o lugar/).fill(activo);
  await f.getByRole("button", { name: "Empezar", exact: true }).click();
  await expect(f.getByRole("heading", { name: "Preguntas" })).toBeVisible();
}

export const responder = (page: Page, pregunta: string, respuesta: "Bien" | "Malo" | "N/A") =>
  checklist(page)
    .getByRole("button", { name: `${respuesta}: ${pregunta}` })
    .click();

export const adjuntarFoto = (page: Page, pregunta: string) =>
  checklist(page)
    .getByLabel(`Foto de la falla: ${pregunta}`)
    .setInputFiles({ name: "falla.png", mimeType: "image/png", buffer: FOTO_DE_PRUEBA });

/** Pasos 2 → 3 → enviar. Deja el formulario en «enviado». */
export async function revisarYEnviar(page: Page) {
  const f = checklist(page);
  await f.getByRole("button", { name: "Revisar" }).click();
  await expect(f.getByRole("heading", { name: "Revisa y envía" })).toBeVisible();
  await f.getByRole("button", { name: "Enviar checklist" }).click();
}
