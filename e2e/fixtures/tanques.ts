/** e2e/fixtures/tanques.ts
 *
 * La pantalla de Tanques del ERP, la que usa el personal de campo. A la oficina el menú ya no se la ofrece (la tiene
 * en «Gestión de operaciones», ver operaciones-tanques.spec.ts), pero llega a ella por los enlaces del Dashboard y
 * los avisos. Estas pruebas entran por ese mismo camino.
 */
import type { Page } from "@playwright/test";

/** Con la sesión ya dentro del ERP (por ejemplo, con el submenú de Combustible abierto). */
export const abrirTanquesDelErp = async (page: Page) => {
  // El aviso se pierde si llega antes de que el ERP esté armado (recién cargado o recargado).
  await page.getByText("Módulos Operativos").waitFor({ state: "attached", timeout: 20_000 });
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("mincore:ir-a-pestana", { detail: "combustible" }));
  });
};
