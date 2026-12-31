/** e2e/fixtures/tanquetas.ts
 *
 * La pantalla de Tanquetas del ERP, la que usa el grifero. A la oficina el menú ya no se la ofrece (la tiene en
 * «Gestión de operaciones», ver operaciones-tanquetas.spec.ts). Estas pruebas entran por el aviso que usan los
 * enlaces del ERP para cambiar de pestaña.
 */
import type { Page } from "@playwright/test";

/** Con la sesión ya dentro del ERP. */
export const abrirTanquetasDelErp = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("mincore:ir-a-pestana", { detail: "combustible:tanquetas" })
    );
  });
