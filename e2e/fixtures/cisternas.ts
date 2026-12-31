/** e2e/fixtures/cisternas.ts
 *
 * La pantalla de Cisternas del ERP, la que usa el grifero. A la oficina el menú ya no se la ofrece (la tiene en
 * «Gestión de operaciones», ver operaciones-cisternas.spec.ts), pero llega a ella por los enlaces, como el aviso
 * de Tanques. Estas pruebas entran por ese mismo camino.
 */
import type { Page } from "@playwright/test";

/** Con la sesión ya dentro del ERP (por ejemplo, con el submenú de Combustible abierto). */
export const abrirCisternasDelErp = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("mincore:ir-a-pestana", { detail: "combustible:cisternas" })
    );
  });
