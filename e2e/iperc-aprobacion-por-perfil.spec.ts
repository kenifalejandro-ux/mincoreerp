/** e2e/iperc-aprobacion-por-perfil.spec.ts
 *
 * Aprobar el IPERC por perfil (#728), por pantalla:
 *  1. El líder entra al módulo IPERC, ve solo el de su unidad, aprueba y no tiene «Nuevo IPERC».
 *  2. El supervisor SSOMA ve todos y aprueba; el que él no redactó, sí.
 */
import { test, expect, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { entrarEnVentanaAparte, crearPersonaDeMina } from "./fixtures/personasMina";
import { equipo, marca } from "./fixtures/preventivo";

async function crearIperc(page: Page, area: string, equipoId: number) {
  const r = await page.request.post("/api/erp/iperc", {
    data: {
      area_frente: area,
      equipo_id: equipoId,
      items: [
        {
          etapa_actividad: "Traslado",
          peligro: "Vuelco",
          riesgo: "Lesión",
          probabilidad: 2,
          severidad: 3,
          medidas_control: "Cinturón",
        },
      ],
    },
  });
  expect(r.status(), await r.text()).toBe(201);
}

const fila = (page: Page, texto: string) => page.getByRole("row").filter({ hasText: texto });

test("el líder aprueba el IPERC de su unidad y el supervisor SSOMA aprueba cualquiera", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const empresa = await crearEmpresaSola(request, ["iperc", "mantenimiento"], "iperc-aprueba");
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());

  const m = marca();
  const suya = await equipo(page, { placa_codigo: `IP-${m}-A`, tipo: "Volquete" });
  const ajena = await equipo(page, { placa_codigo: `IP-${m}-B`, tipo: "Volquete" });
  await crearIperc(page, `Frente suyo ${m}`, suya);
  await crearIperc(page, `Frente ajeno ${m}`, ajena);

  const lider = await crearPersonaDeMina(page, "leader_mina", "91");
  const usuarios = await page.request.get("/api/erp/usuarios");
  const id = ((await usuarios.json()).data as { id: string; dni: string }[]).find(
    (u) => u.dni === lider.dni
  )!.id;
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${id}/alcance`, {
    data: { reglas: [{ tipo: "unidad", id: suya }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);
  const ssoma = await crearPersonaDeMina(page, "supervisor_ssoma", "90");

  // ── 1. El líder ──
  const a = await entrarEnVentanaAparte(browser, empresa.tenantSlug, lider);
  try {
    await a.pagina.getByRole("button", { name: "IPERC" }).first().click();
    await expect(fila(a.pagina, `Frente suyo ${m}`)).toBeVisible({ timeout: 20_000 });
    await expect(fila(a.pagina, `Frente ajeno ${m}`)).toHaveCount(0);
    await expect(a.pagina.getByRole("button", { name: "Nuevo IPERC" })).toHaveCount(0);
    await fila(a.pagina, `Frente suyo ${m}`).getByRole("button", { name: "Aprobar" }).click();
    await expect(fila(a.pagina, `Frente suyo ${m}`).getByText("aprobado")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      fila(a.pagina, `Frente suyo ${m}`).getByRole("button", { name: "Aprobar" })
    ).toHaveCount(0);
  } finally {
    await a.contexto.close();
  }

  // ── 2. El supervisor SSOMA ──
  const b = await entrarEnVentanaAparte(browser, empresa.tenantSlug, ssoma);
  try {
    await b.pagina.getByRole("button", { name: "IPERC" }).first().click();
    await expect(fila(b.pagina, `Frente suyo ${m}`)).toBeVisible({ timeout: 20_000 });
    await expect(fila(b.pagina, `Frente ajeno ${m}`)).toBeVisible();
    await expect(b.pagina.getByRole("button", { name: "Nuevo IPERC" })).toHaveCount(0);
    await fila(b.pagina, `Frente ajeno ${m}`).getByRole("button", { name: "Aprobar" }).click();
    await expect(fila(b.pagina, `Frente ajeno ${m}`).getByText("aprobado")).toBeVisible({
      timeout: 20_000,
    });
  } finally {
    await b.contexto.close();
  }
});
