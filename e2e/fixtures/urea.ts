/** e2e/fixtures/urea.ts
 *
 * La pantalla de Urea del ERP, la que usa el encargado de urea. A la oficina el menú ya no se la ofrece (la tiene
 * en «Gestión de operaciones», ver operaciones-urea.spec.ts). Estas pruebas entran por el aviso que usan los
 * enlaces del ERP para cambiar de pestaña.
 */
import type { Page } from "@playwright/test";

/** Con la sesión ya dentro del ERP. */
export const abrirUreaDelErp = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("mincore:ir-a-pestana", { detail: "combustible:urea" }));
  });
