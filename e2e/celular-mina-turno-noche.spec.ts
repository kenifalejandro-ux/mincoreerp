/** e2e/celular-mina-turno-noche.spec.ts
 *
 * El turno noche en el celular (#813): lo que el conductor llenó antes de las 00:00 sigue hecho pasada la
 * medianoche (fatiga, checklist, IPERC, autorización y resumen en una sola jornada); terminada la jornada, se vuelve
 * a pedir.
 *
 * El servidor usa su reloj de verdad: solo se adelanta el del teléfono. Para que la prueba no dependa de la hora en
 * que corra, el turno de la empresa empieza en la hora actual y dura casi un día.
 */
import { test, expect } from "@playwright/test";

import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";
import { cabeceraDelCelular } from "../tests/iperc-cabecera-fixture";

const VIEWPORT = { width: 393, height: 852 };
const EN_VIVO = { timeout: 20_000 };
const SANO = ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({ respuesta }));
const HORA = 3_600_000;
const DIA = 24 * HORA;
/** Lima es UTC-5 todo el año. */
const DESFASE = 5 * HORA;

test("el turno noche no se corta a medianoche @celular", async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(300_000);
  const empresa = await crearEmpresaSola(
    request,
    ["checklists", "fatiga", "iperc", "mantenimiento", "firmas"],
    "turno-noche"
  );
  await entrarPorPrimeraVez(page, empresa, page.getByRole("button", { name: "IPERC" }).first());

  const plantilla = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: false }] },
  });
  expect(plantilla.status(), await plantilla.text()).toBe(201);

  const base = await page.request.post("/api/erp/iperc/lineas-base", {
    data: {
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
    },
  });
  expect(base.status(), await base.text()).toBe(201);
  const { id: lineaId } = (await base.json()) as { id: number };
  const aprobada = await page.request.patch(`/api/erp/iperc/lineas-base/${lineaId}/estado`, {
    data: { estado: "aprobado" },
  });
  expect(aprobada.status(), await aprobada.text()).toBe(200);
  const detalle = await (await page.request.get(`/api/erp/iperc/lineas-base/${lineaId}`)).json();
  const peligroId = (detalle.items as { id: number }[])[0].id;

  const horaDeLima = new Date(Date.now() - DESFASE).getUTCHours();
  const dos = (n: number) => String(n).padStart(2, "0");
  const turno = await page.request.post("/api/erp/mantenimiento/turnos", {
    data: { nombre: "Largo" },
  });
  expect(turno.status(), await turno.text()).toBe(201);
  const { id } = (await turno.json()) as { id: number };
  const horario = await page.request.put(`/api/erp/mantenimiento/turnos/${id}/horario`, {
    data: { inicio: `${dos(horaDeLima)}:00`, fin: `${dos((horaDeLima + 23) % 24)}:59` },
  });
  expect(horario.status(), await horario.text()).toBe(200);

  const conductor = await crearPersonaDeMina(page, "conductor_mina", "75");
  const vc = await entrarEnVentanaAparte(browser, empresa.tenantSlug, conductor, {
    viewport: VIEWPORT,
  });
  const c = vc.pagina;
  try {
    const fatiga = await c.request.post("/api/erp/fatiga", {
      data: { licencia: "A-IIb", respuestas: SANO },
    });
    expect(fatiga.status(), await fatiga.text()).toBe(201);
    const checklist = await c.request.post("/api/erp/checklists", {
      data: {
        activo_texto: "Volquete VQ-900",
        plantilla_id: Number((await plantilla.json()).id),
        items: [{ descripcion: "Frenos", estado: "bien" }],
      },
    });
    expect(checklist.status(), await checklist.text()).toBe(201);
    const iperc = await c.request.post("/api/erp/iperc", {
      data: {
        origen: "celular",
        area_frente: "Cantera",
        ...cabeceraDelCelular(),
        linea_base_id: lineaId,
        items: [{ linea_base_item_id: peligroId, comprendido: true }],
      },
    });
    expect(iperc.status(), await iperc.text()).toBe(201);

    // El teléfono pasa a las 00:30 del día siguiente (hora de Lima).
    const medianoche = (Math.floor((Date.now() - DESFASE) / DIA) + 1) * DIA + DESFASE;
    await c.clock.setFixedTime(medianoche + HORA / 2);
    await c.reload();

    const filaFatiga = c.getByRole("button", { name: "Fatiga y somnolencia" });
    const filaChecklist = c.getByRole("button", { name: /Checklist pre-uso/ });
    await expect(filaFatiga).toContainText("Estás apto para conducir", EN_VIVO);
    await expect(filaChecklist).toContainText("Hecho");
    await expect(c.getByRole("region", { name: "Tu unidad" })).not.toContainText(
      "Sin checklist hoy"
    );
    await c.getByRole("button", { name: "Ver mi resumen" }).click(EN_VIVO);
    const resumen = c.getByRole("dialog", { name: "Resumen del día" });
    for (const texto of [
      "Fatiga y somnolencia",
      "Checklist pre-uso",
      "IPERC",
      "Autorización de la salida",
    ]) {
      await expect(resumen).toContainText(texto);
    }
    await expect(resumen).toContainText("Sin fallas");
    await resumen.getByRole("button", { name: "Cerrar" }).click();
    await info.attach("turno-noche-00-30", {
      body: await c.screenshot(),
      contentType: "image/png",
    });

    // Terminada la jornada, todo se vuelve a pedir.
    await c.clock.setFixedTime(Date.now() + 2 * DIA);
    await c.reload();
    await expect(filaChecklist).toContainText("Pendiente", EN_VIVO);
    await expect(filaFatiga).toContainText("Test de 8 preguntas");
  } finally {
    await vc.contexto.close();
  }
});
