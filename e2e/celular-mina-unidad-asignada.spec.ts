/** e2e/celular-mina-unidad-asignada.spec.ts
 *
 * La unidad asignada en «Mi jornada» del conductor de mina (#764, 393 px), en una empresa con Flota, Checklists y Fatiga:
 *  1. «Mi jornada» muestra la unidad asignada y la fatiga abre con ella elegida: «Es tu unidad asignada».
 *  2. Si elige otra unidad, se le avisa que se reporta a su líder, SSOMA y oficina (con motivo opcional); el aviso queda
 *     en el registro y lo ve la oficina en la lista.
 *  3. El checklist abre con la unidad que se eligió en la fatiga, no con la asignada.
 */
import { randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import { crearEmpresaSola, entrarPorPrimeraVez } from "./fixtures/empresaSola";
import { crearPersonaDeMina, entrarEnVentanaAparte } from "./fixtures/personasMina";

const VIEWPORT = { width: 393, height: 852 };

test("la fatiga abre con la unidad asignada, avisa si elige otra y el checklist hereda la elegida @celular", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(240_000);
  const marca = randomBytes(2).toString("hex").toUpperCase();
  const propia = `AS-${marca}`;
  const otra = `OT-${marca}`;
  const empresa = await crearEmpresaSola(request, ["flota", "checklists", "fatiga"], "unidadasig");
  await entrarPorPrimeraVez(
    page,
    empresa,
    page.getByRole("button", { name: "Checklists" }).first()
  );
  const formato = await page.request.post("/api/erp/checklists/plantillas", {
    data: { nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] },
  });
  expect(formato.status(), await formato.text()).toBe(201);
  const persona = await crearPersonaDeMina(page, "conductor_mina", "94");
  for (const [placa, asignada] of [
    [propia, true],
    [otra, false],
  ] as const) {
    const r = await page.request.post("/api/erp/equipos", {
      data: {
        placa_codigo: placa,
        tipo: "Volquete",
        tipo_medidor: "horometro",
        ...(asignada ? { conductor_nombre: persona.nombre, conductor_dni: persona.dni } : {}),
      },
    });
    expect(r.status(), await r.text()).toBe(201);
  }

  const { contexto, pagina } = await entrarEnVentanaAparte(browser, empresa.tenantSlug, persona, {
    viewport: VIEWPORT,
  });
  try {
    // 1. La unidad asignada se ve en «Mi jornada» y la fatiga abre con ella.
    await expect(pagina.getByText("Unidad asignada")).toBeVisible({ timeout: 30_000 });
    await expect(pagina.getByRole("region", { name: "Tu unidad" })).toContainText(propia);
    await pagina.getByRole("button", { name: "Empezar fatiga" }).click();
    const t = pagina.getByRole("dialog", { name: "Fatiga y somnolencia" });
    await expect(t.locator("#fatiga-unidad")).toContainText(propia, { timeout: 20_000 });
    await expect(t.getByText(`Es tu unidad asignada: ${propia}`)).toBeVisible();

    // 2. Otra unidad: se avisa, con el motivo opcional.
    await t.locator("#fatiga-unidad").click();
    await t.getByRole("option", { name: otra }).click();
    await expect(t.getByText(`No es tu unidad asignada (${propia})`)).toBeVisible();
    await t.getByLabel("Motivo (opcional)").fill("Relevo de turno");
    await t.getByRole("button", { name: "Empezar", exact: true }).click();
    for (let n = 1; n <= 8; n++) {
      await expect(t.getByText(`Pregunta ${n} de 8`)).toBeVisible();
      await t.getByRole("button", { name: n === 1 ? "Sí" : "No", exact: true }).click();
      await t.getByRole("button", { name: n === 8 ? "Revisar" : "Siguiente", exact: true }).click();
    }
    await t.getByRole("button", { name: "Enviar test" }).click();
    await expect(t.getByRole("heading", { name: "Test enviado" })).toBeVisible({ timeout: 20_000 });
    await t.getByRole("button", { name: "Terminar" }).click();

    // La oficina lo ve en la lista, con la unidad asignada y el motivo.
    const lista = await page.request.get("/api/erp/fatiga?pageSize=20");
    const fila = ((await lista.json()).data as { aviso_registro: string | null }[])[0];
    expect(fila.aviso_registro).toContain(propia);
    expect(fila.aviso_registro).toContain("Relevo de turno");

    // 3. El checklist abre con la unidad que eligió en la fatiga.
    await pagina.getByRole("button", { name: "Empezar checklist" }).click();
    const c = pagina.getByRole("dialog").last();
    await expect(c.locator("#jornada-unidad")).toContainText(otra, { timeout: 20_000 });
    await expect(c.getByText(`No es tu unidad asignada (${propia})`)).toBeVisible();
  } finally {
    await contexto.close();
  }
});
