/** e2e/celular-lider-por-confirmar.spec.ts
 *
 * «Por confirmar» del líder de mina en «Mi jornada» (#778), a 393 px y con los dos perfiles de líder:
 *  1. Lo de su conductor llega sin recargar y se cuenta; autoriza la salida y firma ese checklist en la misma ventana,
 *     firma la fatiga, aprueba un IPERC y rechaza otro, y firma un checklist sin fallas: el conductor lo ve en su celular.
 *     Lo suyo y lo de otro equipo no aparece. Quien no conduce sigue a la vista después de firmado.
 *  2. Sin señal los botones se apagan y la pantalla lo dice; al volver se pone al día sola. No autoriza una salida y deja la firma
 *     para después: el checklist queda por firmar.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { firmar, sinDesborde } from "./fixtures/jornadaDeMina";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { cabeceraDelCelular, verificacionCompleta } from "../tests/iperc-cabecera-fixture";

const VIEWPORT = { width: 393, height: 852 };
const EN_VIVO = { timeout: 20_000 };
const CON_SUENO = ["si", "si", "no", "no", "no", "no", "no", "no"];
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

/** Una empresa con el líder, un conductor de su equipo y otro que no lo es, cada uno en su ventana. */
async function escena(
  page: Page,
  request: Parameters<typeof crearEmpresaSola>[0],
  browser: Browser,
  rol: "leader_mina" | "leader_mina2"
) {
  const empresa = await crearEmpresaSola(
    request,
    ["checklists", "fatiga", "iperc", "mantenimiento", "firmas"],
    "porconf"
  );
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());
  const enviar = async (p: Page, ruta: string, data: object) => {
    const r = await p.request.post(`/api/erp/${ruta}`, {
      data,
      headers: { Origin: new URL(p.url()).origin },
      // Una conexión que el servidor cerró por inactividad (ECONNRESET): se abre otra.
      maxRetries: 2,
    });
    expect(r.status(), await r.text()).toBe(201);
    return (await r.json()) as { id: number };
  };
  const formato = await enviar(page, "checklists/plantillas", {
    nombre: "Pre-uso",
    items: [{ descripcion: "Espejos", critica: false }],
  });
  const linea = await enviar(page, "iperc/lineas-base", {
    proceso_actividad: "Carguío y transporte",
    area_frente: "Cantera",
    items: [
      {
        etapa_actividad: "Carguío",
        peligro: "Caída de rocas",
        riesgo: "Golpe",
        prob_inicial: "B",
        sev_inicial: 3,
        prob_residual: "D",
        sev_residual: 4,
        medidas_control: "Casco y distancia",
      },
    ],
  });
  const ok = await page.request.patch(`/api/erp/iperc/lineas-base/${linea.id}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(ok.status(), await ok.text()).toBe(200);
  const detalle = await (await page.request.get(`/api/erp/iperc/lineas-base/${linea.id}`)).json();
  const peligro = (detalle.items as { id: number }[])[0].id;

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "61");
  const ajeno = await crearPersonaDeMina(page, "conductor_mina", "62");
  const lider = await crearPersonaDeMina(page, rol, "63");
  const alcance = await page.request.put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`, {
    data: { reglas: [{ tipo: "persona", id: conductor.id }] },
  });
  expect(alcance.status(), await alcance.text()).toBe(200);
  const abrir = (p: typeof lider) =>
    entrarEnVentanaAparte(browser, empresa.tenantSlug, p, { viewport: VIEWPORT });
  const [vl, vc, va] = [await abrir(lider), await abrir(conductor), await abrir(ajeno)];

  return {
    conductor,
    l: vl.pagina,
    c: vc.pagina,
    a: va.pagina,
    celularDelLider: vl.contexto,
    cerrar: () => Promise.all([vl, vc, va].map((v) => v.contexto.close())),
    /** Un checklist con una falla menor: la unidad espera que alguien autorice su salida. Con `limpio`, sin fallas. */
    checklist: (p: Page, unidad: string, limpio = false) =>
      enviar(p, "checklists", {
        plantilla_id: formato.id,
        activo_texto: unidad,
        items: [
          limpio
            ? { descripcion: "Espejos", estado: "bien" }
            : { descripcion: "Espejos", estado: "malo", observacion: "Rajado" },
        ],
      }),
    fatiga: (p: Page) =>
      enviar(p, "fatiga", {
        licencia: "A-IIb",
        activo_texto: "VQ-1",
        respuestas: CON_SUENO.map((respuesta) => ({ respuesta })),
      }),
    /** Un IPERC ya firmado por quien lo llena. Con `altura`, no puede empezar sin la confirmación de su líder. */
    iperc: async (p: Page, lugar: string, altura: boolean) => {
      const verificacion = verificacionCompleta(false);
      verificacion.riesgos_criticos = Object.fromEntries(
        Object.keys(verificacion.riesgos_criticos).map((k) => [
          k,
          k === "equipos_moviles_pesados" || (altura && k === "trabajos_altura"),
        ])
      );
      const { id } = await enviar(p, "iperc", {
        origen: "celular",
        area_frente: "Cantera",
        ...cabeceraDelCelular({ lugar, verificacion }),
        linea_base_id: linea.id,
        items: [{ linea_base_item_id: peligro, comprendido: true }],
      });
      await enviar(p, `firmas/registros/iperc/${id}/dibujada`, { firmaPng: PNG });
      return id;
    },
  };
}

const aviso = (p: Page) => p.getByRole("button", { name: "Por confirmar de tu equipo" });
const pantalla = (p: Page) => p.getByRole("dialog", { name: "Por confirmar", exact: true });

test("leader_mina confirma lo de su equipo desde una sola pantalla @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const e = await escena(page, request, browser, "leader_mina");
  const { l, c, a, conductor } = e;
  const foto = async (nombre: string) =>
    info.attach(nombre, { body: await l.screenshot(), contentType: "image/png" });
  try {
    await expect(aviso(l)).toContainText("Nada por confirmar", { timeout: 30_000 });
    await expect(aviso(l)).toContainText("Nuevo");

    // Lo suyo y lo de otro equipo no cuenta.
    await e.checklist(l, "CAMIONETA-9");
    await e.checklist(a, "VQ-9");
    await e.fatiga(a);
    // Lo de su conductor llega sin recargar.
    const { id: checklistId } = await e.checklist(c, "VQ-1");
    await e.fatiga(c);
    const sale = await e.iperc(c, "Rampa Sur", false);
    const espera = await e.iperc(c, "Cantera Norte", true);
    await e.checklist(c, "VQ-3", true);
    await expect(aviso(l)).toContainText("5 registros por confirmar", EN_VIVO);
    await expect(aviso(l)).toContainText("1 salida · 1 fatiga · 2 IPERC · 1 checklist");
    await expect(aviso(l)).toContainText(`${conductor.nombre} no conduce hoy`, EN_VIVO);
    await sinDesborde(l);
    await foto("1-aviso");

    await aviso(l).click();
    const p = pantalla(l);
    await expect(p.getByText("VQ-9")).toHaveCount(0);
    await expect(p.getByText("CAMIONETA-9")).toHaveCount(0);
    await sinDesborde(l);
    // Tapa toda la pantalla: nada de «Mi jornada» asoma por debajo.
    expect(await p.boundingBox()).toEqual({ x: 0, y: 0, ...VIEWPORT });
    await foto("2-pantalla");

    // La salida: con su motivo.
    const salidas = p.getByRole("region", { name: "Salida de unidades" });
    await expect(salidas).toContainText("Espejos");
    await salidas.getByRole("button", { name: "Decidir la salida de VQ-1" }).click();
    const decidir = l.getByRole("dialog", { name: "Decidir la salida de VQ-1" });
    await decidir.getByLabel("Motivo").fill("Se cambia al volver");
    await foto("3-decidir");
    await decidir.getByRole("button", { name: "Autorizar salida" }).click();
    // En la misma ventana firma el checklist: no le vuelve a aparecer abajo.
    await expect(decidir.getByRole("status")).toContainText("la unidad sale");
    await expect(decidir.getByRole("heading", { name: "Ahora firma el checklist" })).toBeVisible();
    await expect(decidir.locator("canvas#firma-dibujada")).toBeVisible(EN_VIVO);
    await sinDesborde(l);
    await foto("3b-firmar-al-decidir");
    await firmar(l);
    await expect(decidir).toHaveCount(0, EN_VIVO);
    await expect(salidas).toHaveCount(0, EN_VIVO);
    await expect(p.getByRole("status")).toContainText("Decidiste la salida de VQ-1 y firmaste");
    const guardado = await (await c.request.get(`/api/erp/checklists/${checklistId}`)).json();
    expect(guardado.salida).toBe("autorizada");
    expect(guardado.firma_lider).not.toBeNull();
    await expect(p.getByRole("button", { name: "Firmar el checklist de VQ-1" })).toHaveCount(0);

    // La fatiga: firmada, sigue a la vista porque hoy no conduce.
    const fatigas = p.getByRole("region", { name: "Fatiga" });
    const firmarFatiga = fatigas.getByRole("button", { name: /^Firmar la fatiga de/ });
    await expect(firmarFatiga).toHaveCount(1);
    await firmarFatiga.click();
    await firmar(l);
    await expect(firmarFatiga).toHaveCount(0, EN_VIVO);
    await expect(fatigas).toContainText("ya firmada", EN_VIVO);
    await expect(fatigas).toContainText("No conduce");

    // Los IPERC: primero el que tiene al conductor esperando.
    const ipercs = p.getByRole("region", { name: "IPERC" });
    const tarjetas = ipercs.getByRole("listitem").filter({ hasText: conductor.nombre });
    await expect(tarjetas).toHaveCount(2);
    await expect(tarjetas.first()).toContainText("Espera para empezar");
    await expect(tarjetas.first()).toContainText("Trabajos en altura");
    await ipercs.scrollIntoViewIfNeeded();
    await foto("4-iperc");
    await tarjetas
      .first()
      .getByRole("button", { name: /^Ver el IPERC/ })
      .click();
    const pdf = l.getByRole("dialog", { name: `Vista previa: IPERC #${espera}` });
    await expect(pdf.getByLabel(/^Hoja 1 de/)).toBeVisible({ timeout: 40_000 });
    // Se lee de verdad: la hoja tiene tinta, no solo el lienzo en blanco.
    await expect
      .poll(
        () =>
          pdf.getByLabel(/^Hoja 1 de/).evaluate((hoja) => {
            const lienzo = hoja instanceof HTMLCanvasElement ? hoja : hoja.querySelector("canvas");
            if (!lienzo?.width) return 0;
            const { data } = lienzo
              .getContext("2d")!
              .getImageData(0, 0, lienzo.width, lienzo.height);
            let tinta = 0;
            for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0 && data[i] < 128) tinta++;
            return tinta;
          }),
        { timeout: 40_000 }
      )
      .toBeGreaterThan(500);
    await foto("4b-ver-iperc");
    await pdf.getByRole("button", { name: "Cerrar la vista previa" }).click();
    await expect(pdf).toHaveCount(0);
    await tarjetas
      .first()
      .getByRole("button", { name: /^Aprobar el IPERC/ })
      .click();
    const aprobar = l.getByRole("dialog", { name: "Aprobar y firmar el IPERC" });
    await firmar(l);
    await expect(aprobar.getByText("La firma quedó guardada.")).toBeVisible(EN_VIVO);
    await aprobar.getByRole("button", { name: /Aprobar$/ }).click();
    await expect(aprobar).toHaveCount(0, EN_VIVO);
    await expect(tarjetas).toHaveCount(1, EN_VIVO);

    await tarjetas.getByRole("button", { name: /^Rechazar el IPERC/ }).click();
    const rechazar = l.getByRole("dialog", { name: "Rechazar el IPERC" });
    await rechazar.getByLabel("Motivo").fill("Falta el arnés");
    await rechazar.getByRole("button", { name: "Rechazar IPERC" }).click();
    await expect(rechazar).toHaveCount(0, EN_VIVO);

    // El checklist sin fallas: ve lo que respondió y firma. El conductor se entera en su celular.
    const porFirmar = p.getByRole("region", { name: "Checklists por firmar" });
    await expect(porFirmar).toContainText("Nuevo");
    await porFirmar.scrollIntoViewIfNeeded();
    await foto("4c-checklists");
    await porFirmar.getByRole("button", { name: "Firmar el checklist de VQ-3" }).click();
    const ventana = l.getByRole("dialog", { name: "Firmar el checklist de VQ-3" });
    await expect(ventana).toContainText("Todavía no firmó");
    await ventana.getByText("Ver todas las respuestas (1)").click();
    await expect(ventana.getByRole("listitem").filter({ hasText: "Espejos" })).toContainText(
      "Bien"
    );
    await expect(ventana.locator("canvas#firma-dibujada")).toBeVisible(EN_VIVO);
    await sinDesborde(l);
    await foto("4d-firmar-checklist");
    await expect(c.getByText(/^Lo firmó tu líder/)).toHaveCount(1, EN_VIVO);
    await firmar(l);
    await expect(ventana).toHaveCount(0, EN_VIVO);
    await expect(c.getByText(/^Lo firmó tu líder/)).toHaveCount(2, EN_VIVO);
    await sinDesborde(c);
    await c
      .getByText(/^Lo firmó tu líder/)
      .first()
      .scrollIntoViewIfNeeded();
    await info.attach("8-conductor", { body: await c.screenshot(), contentType: "image/png" });

    await expect(p.getByText("Nada por confirmar")).toBeVisible(EN_VIVO);
    await sinDesborde(l);
    await foto("5-al-dia");
    const estado = async (id: number) =>
      (await (await c.request.get(`/api/erp/iperc/${id}`)).json()).estado;
    expect(await estado(espera)).toBe("aprobado");
    expect(await estado(sale)).toBe("rechazado");

    await p.getByRole("button", { name: "Cerrar" }).click();
    await expect(aviso(l)).toContainText("Nada por confirmar");
    await expect(aviso(l)).toContainText(`${conductor.nombre} no conduce hoy`);
  } finally {
    await e.cerrar();
  }
});

test("leader_mina2 sin señal no confirma, y al volver se pone al día solo @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const e = await escena(page, request, browser, "leader_mina2");
  const { l, c } = e;
  try {
    const { id } = await e.checklist(c, "VQ-1");
    await expect(aviso(l)).toContainText("1 registro por confirmar", { timeout: 30_000 });
    await aviso(l).click();
    const p = pantalla(l);
    const decidirVq1 = p.getByRole("button", { name: "Decidir la salida de VQ-1" });
    await expect(decidirVq1).toBeEnabled();
    // Con la misma cuenta en la laptop se ve igual, al centro.
    await l.setViewportSize({ width: 1366, height: 768 });
    await expect(decidirVq1).toBeVisible();
    await info.attach("7-laptop", { body: await l.screenshot(), contentType: "image/png" });
    await l.setViewportSize(VIEWPORT);

    await e.celularDelLider.setOffline(true);
    await expect(p.getByRole("alert")).toContainText("Necesitas señal", { timeout: 70_000 });
    await expect(decidirVq1).toBeDisabled();
    await sinDesborde(l);
    await info.attach("6-sin-senal", { body: await l.screenshot(), contentType: "image/png" });

    // Mientras tanto llega otro: aparece al volver la señal, sin tocar nada.
    await e.checklist(c, "VQ-2");
    await e.celularDelLider.setOffline(false);
    await expect(p.getByRole("button", { name: "Decidir la salida de VQ-2" })).toBeEnabled({
      timeout: 70_000,
    });
    await expect(p.getByRole("alert")).toHaveCount(0);

    await decidirVq1.click();
    const decidir = l.getByRole("dialog", { name: "Decidir la salida de VQ-1" });
    await decidir.getByRole("button", { name: "No autorizar" }).click();
    await expect(decidir.getByRole("alert")).toContainText("Escribe el motivo");
    await decidir.getByLabel("Motivo").fill("Así no se ve atrás");
    await decidir.getByRole("button", { name: "No autorizar" }).click();
    // La decisión ya quedó guardada: firmar después no la pierde, y el checklist queda por firmar.
    await expect(decidir.getByRole("status")).toContainText("la unidad no sale");
    await decidir.getByRole("button", { name: "Firmar después" }).click();
    await expect(decidir).toHaveCount(0);
    await expect(decidirVq1).toHaveCount(0, EN_VIVO);
    await expect(p.getByRole("button", { name: "Firmar el checklist de VQ-1" })).toBeEnabled(
      EN_VIVO
    );
    await expect(p.getByRole("region", { name: "Checklists por firmar" })).toContainText(
      "No autorizada: no sale"
    );
    const guardado = await (await c.request.get(`/api/erp/checklists/${id}`)).json();
    expect(guardado.salida).toBe("rechazada");
  } finally {
    await e.cerrar();
  }
});
