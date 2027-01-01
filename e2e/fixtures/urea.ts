/** e2e/fixtures/urea.ts
 *
 * La pantalla de Urea del ERP, la que usa el encargado de urea. A la oficina el menú ya no se la ofrece (la tiene
 * en «Gestión de operaciones», ver operaciones-urea.spec.ts). Estas pruebas entran por el aviso que usan los
 * enlaces del ERP para cambiar de pestaña.
 */
import type { Page } from "@playwright/test";

/** Con la sesión ya dentro del ERP. */
export const abrirUreaDelErp = async (page: Page) => {
  // El aviso se pierde si llega antes de que el ERP esté armado (recién cargado o recargado).
  await page.getByText("Módulos Operativos").waitFor({ state: "attached", timeout: 20_000 });
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("mincore:ir-a-pestana", { detail: "combustible:urea" }));
  });
};
