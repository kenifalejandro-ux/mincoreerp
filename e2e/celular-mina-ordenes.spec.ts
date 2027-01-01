/** e2e/celular-mina-ordenes.spec.ts
 *
 * Las órdenes de trabajo que nacen de una falla, en «Mi jornada» del celular (393 px):
 *  1. El líder firma la recepción desde «Por confirmar» y queda esperando al conductor; el conductor ve «Falta tu firma en la
 *     orden de VQ-1», firma, y al líder se le habilita pasarla al jefe. Todo llega sin recargar.
 *  2. El otro perfil de líder libera la unidad que el taller cerró. Sin señal nadie firma, y la pantalla lo dice.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { firmar, sinDesborde } from "./fixtures/jornadaDeMina";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };
const EN_VIVO = { timeout: 20_000 };
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

async function escena(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Browser,
  rol: "leader_mina" | "leader_mina2"
) {
  const empresa = await crearEmpresaSola(
    request,
    ["checklists", "ordenes_trabajo", "mantenimiento", "firmas"],
    "ordmina"
  );
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Órdenes de Trabajo", exact: true })
  );
  const config = await page.request.put("/api/erp/mantenimiento/config", {
    data: { recepcion_ot_falla: "lider", exige_liberacion: true },
  });
  expect(config.ok(), await config.text()).toBeTruthy();
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const plantillaId = Number((await formato.json()).id);

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "71");
  const lider = await crearPersonaDeMina(page, rol, "72");
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
    data: { reglas: [{ tipo: "persona", id: conductor.id }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);
  const abrir = (p: typeof lider) =>
    entrarEnVentanaAparte(browser, empresa.tenantSlug, p, { viewport: VIEWPORT });
  const [vl, vc] = [await abrir(lider), await abrir(conductor)];
  const enviar = async (p: Page, ruta: string, data: object) => {
    const r = await p.request.post(`/api/erp/${ruta}`, {
      data,
      headers: { Origin: new URL(p.url()).origin },
      maxRetries: 2,
    });
    expect(r.status(), await r.text()).toBe(201);
  };
  return {
    conductor,
    l: vl.pagina,
    c: vc.pagina,
    celularDelLider: vl.contexto,
    celularDelConductor: vc.contexto,
    cerrar: () => Promise.all([vl, vc].map((v) => v.contexto.close())),
    /** El conductor marca una falla crítica: devuelve la orden que nace. */
    falla: async (unidad: string) => {
      await enviar(vc.pagina, "checklists", {
        plantilla_id: plantillaId,
        activo_texto: unidad,
        items: [{ descripcion: "Frenos", estado: "malo" }],
      });
      const lista = (await (await page.request.get("/api/erp/ordenes_trabajo")).json()).data as {
        id: number;
        titulo: string;
      }[];
      return lista.find((o) => o.titulo.includes(unidad))!.id;
    },
    firmarPorApi: (p: Page, tipo: string, id: number) =>
      enviar(p, `firmas/registros/${tipo}/${id}/dibujada`, { firmaPng: PNG }),
    /** El taller cierra la orden (el administrador hace de mecánico). */
    completar: async (id: number) => {
      for (const estado of ["en_progreso", "completada"]) {
        const r = await page.request.patch(`/api/erp/ordenes_trabajo/${id}/estado`, {
          data: { estado },
        });
        expect(r.status(), await r.text()).toBe(200);
      }
    },
  };
}

const aviso = (p: Page) => p.getByRole("button", { name: "Por confirmar de tu equipo" });
const ordenes = (p: Page) =>
  p
    .getByRole("dialog", { name: "Por confirmar", exact: true })
    .getByRole("region", { name: "Órdenes de trabajo" });
const porFirmar = (p: Page) => p.getByRole("region", { name: "Órdenes de trabajo por firmar" });

test("leader_mina firma la orden, su conductor también, y la pasa al jefe @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const e = await escena(page, request, browser, "leader_mina");
  const { l, c, conductor } = e;
  const foto = async (p: Page, nombre: string) =>
    info.attach(nombre, { body: await p.screenshot(), contentType: "image/png" });
  try {
    await expect(aviso(l)).toContainText("Nada por confirmar", { timeout: 30_000 });
    await expect(porFirmar(c)).toHaveCount(0);

    const id = await e.falla("VQ-1");
    await expect(aviso(l)).toContainText("1 orden", EN_VIVO);
    await expect(porFirmar(c)).toContainText("Falta tu firma en la orden de VQ-1", EN_VIVO);
    await expect(porFirmar(c)).toContainText("Nuevo");
    await sinDesborde(c);
    await foto(c, "1-conductor-aviso");

    await aviso(l).click();
    await expect(ordenes(l)).toContainText("Nuevo");
    await expect(ordenes(l)).toContainText(conductor.nombre);
    await expect(ordenes(l)).toContainText("Falta tu firma");
    await ordenes(l).scrollIntoViewIfNeeded();
    await sinDesborde(l);
    await foto(l, "2-lider-orden");

    // Puede leerla antes de firmar.
    await ordenes(l).getByRole("button", { name: "Ver la orden de VQ-1" }).click();
    await expect(l.getByRole("region", { name: "Pasos de la falla" })).toBeVisible(EN_VIVO);
    await sinDesborde(l);
    await foto(l, "3-lider-ver-orden");
    await l.getByRole("button", { name: "Cerrar", exact: true }).last().click();

    await ordenes(l)
      .getByRole("button", { name: "Firmar la recepción de la orden de VQ-1" })
      .click();
    await expect(l.locator("canvas#firma-dibujada")).toBeVisible(EN_VIVO);
    await sinDesborde(l);
    await foto(l, "4-lider-firma");
    await firmar(l);
    await expect(l.getByText("Firmaste la recepción de la orden de VQ-1.")).toBeVisible(EN_VIVO);
    await expect(ordenes(l)).toContainText(`falta la firma de ${conductor.nombre}`);
    await expect(ordenes(l).getByRole("button", { name: /^(Firmar|Pasar)/ })).toHaveCount(0);
    await foto(l, "5-lider-espera");

    await porFirmar(c).getByRole("button", { name: "Firmar la orden de VQ-1" }).click();
    await expect(c.locator("canvas#firma-dibujada")).toBeVisible(EN_VIVO);
    await sinDesborde(c);
    await foto(c, "6-conductor-firma");
    await firmar(c);
    await expect(porFirmar(c)).toContainText("Firmaste la orden de VQ-1.", EN_VIVO);
    await expect(porFirmar(c)).not.toContainText("Falta tu firma");
    await foto(c, "7-conductor-firmada");

    const pasar = ordenes(l).getByRole("button", { name: "Pasar al jefe la orden de VQ-1" });
    await expect(pasar).toBeEnabled(EN_VIVO);
    await foto(l, "8-lider-pasar");
    await pasar.click();
    await expect(l.getByText("Pasaste al jefe la orden de VQ-1.")).toBeVisible(EN_VIVO);
    await expect(ordenes(l)).toHaveCount(0, EN_VIVO);
    const pasos = (await (await page.request.get(`/api/erp/ordenes_trabajo/${id}/pasos`)).json())
      .pasos;
    expect(pasos.pasada_al_jefe_en).toBeTruthy();
    expect(pasos.conductor_firmo_en).toBeTruthy();
  } finally {
    await e.cerrar();
  }
});

test("leader_mina2 libera la unidad; sin señal no se firma ni se libera @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const e = await escena(page, request, browser, "leader_mina2");
  const { l, c } = e;
  try {
    const lista = await e.falla("VQ-2");
    await e.firmarPorApi(c, "ot_confirmacion_conductor", lista);
    await e.completar(lista);
    await e.falla("VQ-3");
    await expect(aviso(l)).toContainText("2 órdenes", { timeout: 30_000 });
    await aviso(l).click();
    const liberar = ordenes(l).getByRole("button", { name: "Liberar la unidad VQ-2" });
    await expect(liberar).toBeEnabled();
    // La unidad parada va primero.
    await expect(ordenes(l).getByRole("listitem").first()).toContainText("Unidad parada");

    const firmarC = porFirmar(c).getByRole("button", { name: "Firmar la orden de VQ-3" });
    await expect(firmarC).toBeEnabled(EN_VIVO);
    await Promise.all([e.celularDelLider.setOffline(true), e.celularDelConductor.setOffline(true)]);
    await expect(liberar).toBeDisabled({ timeout: 70_000 });
    await expect(l.getByRole("alert").filter({ hasText: "Necesitas señal" })).toBeVisible();
    await expect(firmarC).toBeDisabled({ timeout: 70_000 });
    await expect(porFirmar(c)).toContainText("Necesitas señal para firmar");
    await sinDesborde(c);
    await info.attach("9-conductor-sin-senal", {
      body: await c.screenshot(),
      contentType: "image/png",
    });
    await Promise.all([
      e.celularDelLider.setOffline(false),
      e.celularDelConductor.setOffline(false),
    ]);
    await expect(liberar).toBeEnabled({ timeout: 70_000 });
    await expect(firmarC).toBeEnabled({ timeout: 70_000 });
    await ordenes(l).scrollIntoViewIfNeeded();
    await sinDesborde(l);
    await info.attach("10-lider-liberar", { body: await l.screenshot(), contentType: "image/png" });

    await liberar.click();
    await expect(l.getByText("Liberaste VQ-2: ya puede trabajar.")).toBeVisible(EN_VIVO);
    await expect(liberar).toHaveCount(0, EN_VIVO);
    // Con la firma del conductor ya puesta, una sola firma del líder la pasa.
    await ordenes(l)
      .getByRole("button", { name: "Firmar la recepción de la orden de VQ-2" })
      .click();
    await firmar(l);
    await expect(l.getByText("Firmaste la orden de VQ-2 y la pasaste al jefe.")).toBeVisible(
      EN_VIVO
    );
    await expect(ordenes(l)).not.toContainText("VQ-2", EN_VIVO);
    await expect(ordenes(l)).toContainText("VQ-3");
  } finally {
    await e.cerrar();
  }
});
