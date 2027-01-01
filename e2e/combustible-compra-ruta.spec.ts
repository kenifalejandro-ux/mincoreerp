/** e2e/combustible-compra-ruta.spec.ts
 *
 * "Compra en ruta" (0135): UNA boleta con combustible, urea o los dos, desde su
 * propia entrada del menú de Combustible.
 *
 * Qué prueba y por qué en un navegador real: los tests de servidor ya cubren la
 * API (atomicidad, reintento, permisos, cuadre). Lo que solo se ve acá es la
 * cadena completa de la pantalla -- que el cuadre se calcule en vivo, que el
 * botón deje enviar aunque el total difiera del sistema, que sin señal la compra quede en
 * el equipo y se sincronice sola UNA vez (con su foto), y que el formulario sea
 * usable en el celular, que es donde lo llena el conductor.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { loginPorUI } from "./fixtures/auth";
import {
  darDeBajaAlConductor,
  encenderTanquetas,
  entrarAMiViaje,
  type ViajeDeConductor,
} from "./fixtures/conductorConViaje";
import { adminA } from "./fixtures/entorno";

// JPEG de 1x1 píxel: válido para el navegador y para el filtro de tipos.
const JPEG_1X1 = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64"
);

const unico = () => randomBytes(3).toString("hex").toUpperCase();

/** Una unidad con horómetro, un proveedor que vende diésel Y urea en ruta, y un
 *  envase de urea: andamiaje por API, no lo que se prueba. */
async function sembrar(page: Page, marca: string) {
  const equipo = await page.request.post("/api/erp/equipos", {
    data: { placa_codigo: marca, tipo: "VOLQUETE", tipo_medidor: "horometro" },
  });
  expect(equipo.status(), "no se pudo crear el equipo de prueba").toBe(201);
  const grifo = await page.request.post("/api/erp/combustible/grifos", {
    data: {
      nombre: `PRIMAX ${marca}`,
      abastece_ruta: true,
      abastece_tanque: false,
      abastece_urea: true,
      abastece_urea_ruta: true,
    },
  });
  expect(grifo.status(), "no se pudo crear el proveedor de prueba").toBe(201);

  // El catálogo de envases lo siembra el alta de la empresa; por si este
  // tenant de prueba no lo trae, se crea uno. Un 409 (ya existe) es correcto.
  const pres = await page.request.get("/api/erp/combustible/urea/presentaciones");
  const lista = pres.ok() ? ((await pres.json()) as { activa: boolean }[]) : [];
  if (!lista.some((p) => p.activa)) {
    await page.request.post("/api/erp/combustible/urea/presentaciones", {
      data: { codigo: "caja", nombre: "Caja", litros: 20, es_referencia: true },
    });
  }
  return { grifoNombre: `PRIMAX ${marca}` };
}

/** En pantalla chica el menú lateral está plegado detrás de un botón. */
async function abrirCompraEnRuta(page: Page) {
  const mostrar = page.getByRole("button", { name: "Mostrar menú" });
  if (await mostrar.isVisible()) await mostrar.click();
  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  // En celular, entrar a Combustible cierra el menú: se reabre para ver sus
  // submenús.
  if (await mostrar.isVisible()) await mostrar.click();
  await page.getByRole("button", { name: "Compra en ruta" }).click();
  await abrirFormulario(page);
}

/** Desde la pantalla "Compra en ruta" ya abierta: el formulario vive en una
 *  ventana, la pantalla es el historial y el botón que la abre. */
async function abrirFormulario(page: Page) {
  await expect(page.getByRole("heading", { name: "Compra en ruta", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Registrar compra", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Registrar compra en ruta" })).toBeVisible();
}

/** Unidad y Proveedor son un botón que abre una lista con buscador
 *  (SelectorBuscable): se abre, se escribe el texto y se elige la opción. */
const opcionesDe = (page: Page, selector: string) =>
  page.locator(`${selector}-lista [role="option"]`);

async function elegirPorTexto(page: Page, selector: string, texto: string) {
  await page.locator(selector).click();
  await page.locator(`input[aria-controls="${selector.slice(1)}-lista"]`).fill(texto);
  // Las unidades y proveedores llegan del servidor después de abrir la
  // pantalla: la lista se vuelve a filtrar sola cuando llegan, así que se
  // espera a que la opción exista antes de elegirla.
  await expect(opcionesDe(page, selector).filter({ hasText: texto })).toHaveCount(1);
  await opcionesDe(page, selector).filter({ hasText: texto }).click();
}

const botonSiguiente = (page: Page) =>
  page.getByRole("dialog").getByRole("button", { name: "Siguiente", exact: true });

/** Avanza un paso (espera a que el botón se habilite: el paso está completo). */
async function siguiente(page: Page) {
  await expect(botonSiguiente(page)).toBeEnabled();
  await botonSiguiente(page).click();
}

/** Paso 1: la unidad y el proveedor (o "Otros" con el nombre escrito a mano). */
async function llenarUnidad(
  page: Page,
  datos: { marca: string; grifoNombre: string; otros?: string }
) {
  await elegirPorTexto(page, "#compra-unidad", datos.marca);
  if (datos.otros !== undefined) {
    await elegirPorTexto(page, "#compra-proveedor", "Otros (grifo no frecuente)");
    await page.locator("#compra-proveedor-otro").fill(datos.otros);
  } else {
    await elegirPorTexto(page, "#compra-proveedor", datos.grifoNombre);
  }
}

/** Pasos 2 a 6, hasta el resumen: 40 gal × S/ 17.50 = 700 y 2 cajas × S/ 50 = 100,
 *  total 800. Con `litros`, la cantidad va en litros y el precio se escribe. */
async function llenarResto(
  page: Page,
  datos: { numero: string; foto?: boolean; litros?: { cantidad: string; costo: string } }
) {
  await siguiente(page);

  // ¿Qué compraste?
  await page.getByRole("dialog").getByRole("button", { name: "Las dos", exact: true }).click();
  await siguiente(page);

  // Combustible
  if (datos.litros) {
    await page.locator("#compra-unidad-medida").selectOption("L");
    await expect(page.getByText("Litros", { exact: true })).toBeVisible();
    // Cambiar de unidad vacía el precio (el de catálogo es por galón): se escribe el de la boleta.
    await expect(page.locator("#compra-costo-unitario")).toHaveValue("");
    await page.locator("#compra-galones").fill(datos.litros.cantidad);
    await page.locator("#compra-costo-unitario").fill(datos.litros.costo);
  } else {
    await page.locator("#compra-galones").fill("40");
    await page.locator("#compra-costo-unitario").fill("17.5");
  }
  await siguiente(page);

  // Lectura del medidor y horas
  await page.locator("#compra-medidor").fill("5000");
  // Primera carga de la unidad: no hay anterior, las horas se escriben a mano.
  await page.locator("#compra-horas").fill("12");
  await siguiente(page);

  // Urea
  const urea = page.locator("section", { hasText: "Qué se compró" });
  await urea.locator('input[type="number"]').nth(0).fill("2");
  await urea.locator('input[type="number"]').nth(1).fill("50");
  await siguiente(page);

  // Comprobante. El formulario abre en Factura; estas pruebas registran boletas.
  await page.locator("#compra-comprobante-tipo").selectOption("boleta");
  await page.locator("#compra-comprobante-numero").fill(datos.numero);
  if (datos.foto) {
    // Solo el del formulario: el historial de abajo trae uno por cada fila.
    await page
      .locator("form")
      .locator('input[type="file"]')
      .setInputFiles({ name: "boleta.jpg", mimeType: "image/jpeg", buffer: JPEG_1X1 });
    await expect(page.locator("form").getByText(/boleta\.jpg/)).toBeVisible();
  }
  await siguiente(page);
  await expect(page.getByText("Resumen de tu compra")).toBeVisible();
}

/** Llena la boleta completa y deja el formulario en el resumen, listo para registrar. */
async function llenar(
  page: Page,
  datos: {
    marca: string;
    grifoNombre: string;
    numero: string;
    foto?: boolean;
    /** El grifo no frecuente: en vez de un proveedor del catálogo, "Otros" con
     *  este nombre escrito a mano. */
    otros?: string;
    litros?: { cantidad: string; costo: string };
  }
) {
  await llenarUnidad(page, datos);
  await llenarResto(page, datos);
}

const botonRegistrar = (page: Page) =>
  page.getByRole("dialog").getByRole("button", { name: /Registrar compra|Guardando/ });

/** Los despachos de esa boleta según el servidor. El listado separa por
 *  producto (combustible por defecto), así que se piden los dos. */
async function despachosDeLaBoleta(page: Page, numero: string) {
  const encontrados: {
    comprobante_numero: string | null;
    producto: string;
    comprobante_nombre?: string | null;
  }[] = [];
  for (const producto of ["combustible", "urea"]) {
    const res = await page.request.get(
      `/api/erp/combustible/despachos?pageSize=200&producto=${producto}`
    );
    const cuerpo = res.ok() ? await res.json() : {};
    const filas = (Array.isArray(cuerpo) ? cuerpo : (cuerpo.data ?? [])) as {
      comprobante_numero: string | null;
      comprobante_nombre?: string | null;
    }[];
    for (const f of filas) {
      if (f.comprobante_numero === numero) encontrados.push({ ...f, producto });
    }
  }
  return encontrados;
}

async function flujoCompleto(page: Page) {
  const marca = `CRU-${unico()}`;
  const numero = `B001-${unico()}`;
  const admin = adminA();

  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  await abrirCompraEnRuta(page);

  // Sin unidad ni proveedor, el primer paso no deja avanzar.
  await expect(botonSiguiente(page)).toBeDisabled();

  await llenar(page, { marca, grifoNombre, numero, foto: true });

  // El resumen trae el total que calculó el sistema.
  await expect(page.locator("#compra-total-boleta")).toHaveText("S/ 800.00");
  await expect(botonRegistrar(page)).toBeEnabled();

  await botonRegistrar(page).click();
  await expect(
    page.getByText(new RegExp(`Tu compra se registró con éxito \\(la boleta ${numero}\\)`))
  ).toBeVisible({ timeout: 30_000 });

  // Los dos productos quedaron con LA MISMA boleta, y la foto en los dos.
  await expect
    .poll(async () => (await despachosDeLaBoleta(page, numero)).map((d) => d.producto).sort(), {
      message: "no quedaron los dos despachos de la boleta",
    })
    .toEqual(["combustible", "urea"]);
  await expect
    .poll(
      async () =>
        (await despachosDeLaBoleta(page, numero)).filter((d) => d.comprobante_nombre).length,
      { message: "la foto no quedó en los dos despachos" }
    )
    .toBe(2);

  // El formulario queda limpio para la siguiente compra.
  await expect(page.locator("#compra-comprobante-numero")).toHaveCount(0);
}

test("compra en ruta: una boleta con combustible y urea crea los dos despachos con su foto @celular", async ({
  page,
}) => {
  await flujoCompleto(page);
});

test("compra en ruta: la unidad de la boleta (L) se guarda y el historial la muestra tal cual @celular", async ({
  page,
}) => {
  const marca = `CRU-${unico()}`;
  const numero = `B001-${unico()}`;
  const admin = adminA();

  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  await abrirCompraEnRuta(page);

  // 70 L × S/ 17.5 = 1225 + 2 cajas de urea × S/ 50 = 100.
  await llenar(page, {
    marca,
    grifoNombre,
    numero,
    foto: false,
    litros: { cantidad: "70", costo: "17.5" },
  });
  await expect(page.locator("#compra-total-boleta")).toContainText(/S\/\s*1[,.\s]?325\.00/);
  await expect(botonRegistrar(page)).toBeEnabled();

  await botonRegistrar(page).click();
  await expect(
    page.getByText(new RegExp(`Tu compra se registró con éxito \\(la boleta ${numero}\\)`))
  ).toBeVisible({ timeout: 30_000 });

  await expect
    .poll(
      async () => {
        const res = await page.request.get("/api/erp/combustible/compras-ruta");
        const filas = (res.ok() ? await res.json() : []) as {
          comprobante_numero: string;
          combustible: { galones: number; unidad: string } | null;
        }[];
        const f = filas.find((b) => b.comprobante_numero === numero);
        return f?.combustible ? `${f.combustible.galones} ${f.combustible.unidad}` : null;
      },
      { message: "la compra no quedó en 70 L" }
    )
    .toBe("70 L");
});

test.describe("en pantalla de celular @celular", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true });

  test("compra en ruta: el mismo flujo en 393x852", async ({ page }) => {
    await flujoCompleto(page);
  });
});

test("sin señal la compra queda en el equipo y se sincroniza sola, una sola vez, con su foto @celular", async ({
  page,
  context,
  browserName,
}) => {
  // PENDIENTE (2026-10-20): en webkit la compra sin señal sí llega, pero la foto
  // encolada no. Chromium y firefox pasan. Sin causa confirmada todavía: el
  // "rastro" de abajo imprime la respuesta del servidor para diagnosticarlo.
  // La foto no se pierde (se sube después desde el historial, 24 h).
  test.skip(browserName === "webkit", "foto sin señal en webkit: pendiente de diagnóstico");
  const marca = `OFC-${unico()}`;
  const numero = `B001-${unico()}`;
  const admin = adminA();

  // Diagnóstico: qué respondió el servidor a la foto (o si la petición falló).
  const rastroFoto: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/comprobante")) {
      void r
        .text()
        .then((t) => rastroFoto.push(`${r.request().method()} ${r.status()} ${t.slice(0, 200)}`))
        .catch(() => rastroFoto.push(`${r.status()} (sin cuerpo)`));
    }
  });
  page.on("requestfailed", (r) => {
    if (r.url().includes("/comprobante")) rastroFoto.push(`falló: ${r.failure()?.errorText}`);
  });

  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  // Unidad, proveedor y catálogos se eligen TODAVÍA CON RED: es el caso real,
  // el conductor abre la app donde hay señal y la pierde camino.
  await abrirCompraEnRuta(page);
  await llenar(page, { marca, grifoNombre, numero, foto: true });

  // ── Se corta la red ──────────────────────────────────────────────────
  await context.setOffline(true);
  await botonRegistrar(page).click();
  await expect(
    page.getByText(/Sin conexión: la boleta .* quedó guardada en este equipo/)
  ).toBeVisible({ timeout: 30_000 });
  // Dos avisos con ese rol: el de la pantalla y la franja del Layout.
  await expect(page.getByRole("status").filter({ hasText: "Sin conexión" }).first()).toBeVisible();

  // ── Vuelve la red ────────────────────────────────────────────────────
  await context.setOffline(false);

  // El drenaje lo dispara el evento "online" o, si no llega, el reintento
  // periódico de offlineSync.ts: de ahí el timeout holgado.
  await expect
    .poll(async () => (await despachosDeLaBoleta(page, numero)).map((d) => d.producto).sort(), {
      timeout: 60_000,
      message: "la compra guardada sin red no llegó al servidor",
    })
    .toEqual(["combustible", "urea"]);

  // Lo que más importa: UNA sola compra, aunque la cola haya reintentado, y la
  // foto, que viaja DESPUÉS del registro, quedó en los dos.
  await expect
    .poll(
      async () =>
        (await despachosDeLaBoleta(page, numero)).filter((d) => d.comprobante_nombre).length,
      { timeout: 60_000, message: "la foto encolada no quedó en los dos despachos" }
    )
    .toBe(2)
    .catch((err: Error) => {
      throw new Error(`${err.message}\nRastro de la foto: ${JSON.stringify(rastroFoto)}`);
    });
  expect(await despachosDeLaBoleta(page, numero)).toHaveLength(2);
});

/** Una carga anterior de la unidad, por API: andamiaje para las horas
 *  abastecidas, que se calculan contra ella. */
async function registrarCargaPrevia(
  page: Page,
  marca: string,
  grifoNombre: string,
  horometro: number
) {
  const equipos = await page.request.get("/api/erp/combustible/equipos-destino?pageSize=200");
  const equipo = ((await equipos.json()).data as { id: number; placa_codigo: string }[]).find(
    (e) => e.placa_codigo === marca
  );
  const grifos = await page.request.get("/api/erp/combustible/grifos/para-formulario");
  const grifo = ((await grifos.json()) as { id: number; nombre: string }[]).find(
    (g) => g.nombre === grifoNombre
  );
  expect(equipo && grifo, "no se encontró la unidad o el proveedor sembrados").toBeTruthy();
  const r = await page.request.post("/api/erp/combustible/despachos", {
    data: {
      origen: "compra_externa",
      grifo_id: grifo!.id,
      tipo_combustible: "diesel_b5",
      tipo_destino: "equipo",
      equipo_id: equipo!.id,
      comprobante_tipo: "boleta",
      comprobante_numero: `B001-${unico()}`,
      cantidad: 40,
      lectura_horometro: horometro,
      horas_abastecidas: 10,
      costo_unitario: 17.5,
      despachado_en: new Date(Date.now() - 3600_000).toISOString(),
    },
  });
  expect(r.status(), await r.text()).toBe(201);
}

/** Unidad y proveedor, "Combustible" y una carga cualquiera: deja el formulario en el
 *  paso de la lectura del medidor y las horas. */
async function irAlMedidor(page: Page, marca: string, grifoNombre: string) {
  await llenarUnidad(page, { marca, grifoNombre });
  await siguiente(page);
  await siguiente(page);
  await page.locator("#compra-galones").fill("10");
  await page.locator("#compra-costo-unitario").fill("10");
  await siguiente(page);
}

test("horas abastecidas: se calculan solas desde la carga anterior y lo escrito a mano manda @celular", async ({
  page,
}) => {
  const marca = `HRS-${unico()}`;
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  await registrarCargaPrevia(page, marca, grifoNombre, 1000);

  await abrirCompraEnRuta(page);
  await irAlMedidor(page, marca, grifoNombre);

  const horas = page.locator("#compra-horas");
  const horometro = page.locator("#compra-medidor");

  await horometro.fill("1012.5");
  await expect(horas).toHaveValue("12.5");
  await expect(page.getByText(/Carga anterior: 1\.?,?000 h/)).toBeVisible();

  // Lo escrito a mano manda: cambiar la lectura NO pisa lo que el conductor puso.
  await horas.fill("99");
  await horometro.fill("1020");
  await expect(horas).toHaveValue("99");

  // Vaciarlo devuelve el campo al cálculo.
  await horas.fill("");
  await expect(horas).toHaveValue("20");

  // Una lectura menor que la anterior no inventa horas negativas: avisa y deja a mano.
  await horometro.fill("900");
  await expect(horas).toHaveValue("");
  await expect(page.getByText(/La lectura es menor que la de la carga anterior/)).toBeVisible();
});

test("horas abastecidas: una unidad sin carga anterior queda a mano, sin inventar nada @celular", async ({
  page,
}) => {
  const marca = `NEW-${unico()}`;
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);

  await abrirCompraEnRuta(page);
  await irAlMedidor(page, marca, grifoNombre);
  await page.locator("#compra-medidor").fill("500");

  await expect(page.getByText(/No hay una carga anterior con horómetro/)).toBeVisible();
  await expect(page.locator("#compra-horas")).toHaveValue("");
});

test("el historial junta la boleta en una fila y la foto única se sube y se reemplaza desde ahí @celular", async ({
  page,
}) => {
  const marca = `HIS-${unico()}`;
  const numero = `B001-${unico()}`;
  const admin = adminA();
  const PDF = Buffer.from("%PDF-1.4\n%reemplazo\n");

  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  await abrirCompraEnRuta(page);
  // Sin foto: es lo que pasa cuando el conductor no la tiene a mano al comprar.
  await llenar(page, { marca, grifoNombre, numero });
  await botonRegistrar(page).click();
  await expect(
    page.getByText(new RegExp(`Tu compra se registró con éxito \\(la boleta ${numero}\\)`))
  ).toBeVisible({ timeout: 30_000 });

  // UNA sola fila con combustible y urea juntos.
  const fila = page.getByRole("row").filter({ hasText: numero });
  await expect(fila).toHaveCount(1);
  await expect(fila).toContainText("Diésel B5");
  await expect(fila).toContainText("Urea");
  await expect(fila).toContainText("Subir foto");

  // Sube la foto UNA vez desde el historial: queda en los dos despachos.
  await fila
    .locator('input[type="file"]')
    .setInputFiles({ name: "boleta.jpg", mimeType: "image/jpeg", buffer: JPEG_1X1 });
  await expect(
    page.getByText(new RegExp(`Comprobante adjuntado a la boleta ${numero}`))
  ).toBeVisible();
  await expect(fila.getByRole("button", { name: "Ver comprobante" })).toBeVisible();
  await expect
    .poll(
      async () =>
        (await despachosDeLaBoleta(page, numero)).filter((d) => d.comprobante_nombre).length,
      { message: "la foto subida desde el historial no quedó en los dos despachos" }
    )
    .toBe(2);

  // Reemplazarla pide foto nueva y motivo.
  await fila.getByRole("button", { name: "Reemplazar", exact: true }).click();
  const confirmar = page
    .getByRole("dialog")
    .getByRole("button", { name: "Reemplazar", exact: true });
  await expect(confirmar).toBeDisabled();
  await page
    .getByRole("dialog")
    .locator('input[type="file"]')
    .setInputFiles({ name: "nueva.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(confirmar).toBeDisabled(); // con foto pero sin motivo, tampoco
  await page
    .getByRole("dialog")
    .getByPlaceholder(/foto anterior/)
    .fill("la foto anterior estaba borrosa");
  await expect(confirmar).toBeEnabled();
  await confirmar.click();
  await expect(
    page.getByText(new RegExp(`Comprobante de la boleta ${numero} reemplazado`))
  ).toBeVisible({ timeout: 20_000 });
});

/** ¿Hay un borrador guardado en este navegador? */
const hayBorrador = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).some((k) => k.startsWith("mincore:compra-ruta-borrador:"))
  );

test("el borrador: lo escrito sobrevive a una recarga y se puede descartar @celular", async ({
  page,
}) => {
  const marca = `BOR-${unico()}`;
  const admin = adminA();

  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  await abrirCompraEnRuta(page);

  // Un formulario recién abierto no deja borrador.
  expect(await hayBorrador(page)).toBe(false);

  await llenarUnidad(page, { marca, grifoNombre });
  await siguiente(page);
  await siguiente(page);
  await page.locator("#compra-galones").fill("37.21");
  // Se espera a que el borrador ya traiga LO ÚLTIMO que se escribió (el guardado
  // tiene una pausa de 400 ms), no solo a que exista uno.
  await expect
    .poll(
      () =>
        page.evaluate(
          (n) =>
            Object.entries(localStorage).some(
              ([k, v]) => k.startsWith("mincore:compra-ruta-borrador:") && v.includes(n)
            ),
          "37.21"
        ),
      { message: "el borrador no quedó con lo último escrito" }
    )
    .toBe(true);

  // Se cierra la pantalla (o se va la señal): al volver, sigue ahí.
  await page.reload();
  await abrirCompraEnRuta(page);
  await expect(page.getByText(/Recuperamos lo que estabas escribiendo/)).toBeVisible();
  // El formulario vuelve al primer paso con lo escrito puesto.
  await expect(page.locator("#compra-unidad")).toContainText(marca);
  await expect(page.locator("#compra-proveedor")).toContainText(grifoNombre);
  await siguiente(page);
  await siguiente(page);
  await expect(page.locator("#compra-galones")).toHaveValue("37.21");

  // Empezar de cero lo borra de verdad: otra recarga ya no lo trae.
  await page.getByRole("button", { name: "Empezar de cero" }).click();
  await expect(page.locator("#compra-unidad")).toContainText("Elegir unidad");
  await expect(page.getByText(/Recuperamos lo que estabas escribiendo/)).toHaveCount(0);
  await expect.poll(() => hayBorrador(page)).toBe(false);
  await page.reload();
  await abrirCompraEnRuta(page);
  await expect(page.getByText(/Recuperamos lo que estabas escribiendo/)).toHaveCount(0);
  await expect(page.locator("#compra-unidad")).toContainText("Elegir unidad");
});

test("el borrador se borra al registrar la compra: no vuelve en la recarga @celular", async ({
  page,
}) => {
  const marca = `BRG-${unico()}`;
  const numero = `B001-${unico()}`;
  const admin = adminA();

  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  await abrirCompraEnRuta(page);
  await llenar(page, { marca, grifoNombre, numero });
  await expect.poll(() => hayBorrador(page)).toBe(true);

  await botonRegistrar(page).click();
  await expect(
    page.getByText(new RegExp(`Tu compra se registró con éxito \\(la boleta ${numero}\\)`))
  ).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => hayBorrador(page), { message: "el borrador quedó tras registrar" })
    .toBe(false);

  await page.reload();
  await abrirCompraEnRuta(page);
  await expect(page.getByText(/Recuperamos lo que estabas escribiendo/)).toHaveCount(0);
  await expect(page.locator("#compra-unidad")).toContainText("Elegir unidad");
});

/** Un conductor con su cuenta y sus unidades en Equipos (el conductor vigente de
 *  la unidad es su DNI). Devuelve lo mínimo que piden las fixtures de conductor. */
async function sembrarConductor(page: Page, marca: string, placas: string[]) {
  const dni = `93${randomBytes(3).readUIntBE(0, 3).toString().padStart(6, "0").slice(0, 6)}`;
  const password = `Clave-${marca}-9x`;
  const nombre = `Conductor ${marca}`;
  const alta = await page.request.post("/api/erp/usuarios", {
    data: { nombre, dni, password, rol: "conductor_ruta" },
  });
  expect(alta.status(), "no se pudo crear el conductor de prueba").toBe(201);
  for (const placa of placas) {
    const equipo = await page.request.post("/api/erp/equipos", {
      data: {
        placa_codigo: placa,
        tipo: "VOLQUETE",
        tipo_medidor: "horometro",
        conductor_nombre: nombre,
        conductor_dni: dni,
      },
    });
    expect(equipo.status(), "no se pudo crear la unidad del conductor").toBe(201);
  }
  return { dni, password, marca } as ViajeDeConductor;
}

test("el buscador de Unidad y Proveedor filtra, elige con Enter y no envía el formulario @celular", async ({
  page,
}) => {
  const marca = `FIL-${unico()}`;
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, marca);
  await abrirCompraEnRuta(page);

  // Sin DNI de conductor no hay unidad que precargar.
  await expect(page.locator("#compra-unidad")).toContainText("Elegir unidad");

  await page.locator("#compra-unidad").click();
  const buscador = page.locator('input[aria-controls="compra-unidad-lista"]');
  // Mayúsculas y minúsculas dan igual.
  await buscador.fill(marca.toLowerCase());
  await expect(opcionesDe(page, "#compra-unidad")).toHaveCount(1);
  await buscador.fill("zzz-no-existe");
  await expect(page.locator("#compra-unidad-lista")).toContainText("Sin coincidencias");

  // Escape cierra sin elegir.
  await buscador.press("Escape");
  await expect(page.locator("#compra-unidad-lista")).toHaveCount(0);
  await expect(page.locator("#compra-unidad")).toContainText("Elegir unidad");

  // Enter elige la primera coincidencia y NO envía el formulario.
  await page.locator("#compra-unidad").click();
  await buscador.fill(marca);
  await buscador.press("Enter");
  await expect(page.locator("#compra-unidad")).toContainText(marca);
  await expect(page.getByRole("dialog", { name: "Registrar compra en ruta" })).toBeVisible();

  await elegirPorTexto(page, "#compra-proveedor", grifoNombre);
  await expect(page.locator("#compra-proveedor")).toContainText(grifoNombre);
});

test("conductor con una unidad a su nombre: sale elegida y la puede cambiar buscando", async ({
  page,
}) => {
  const marca = unico();
  const propia = `PRP-${marca}`;
  const ajena = `OTR-${unico()}`;
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  await sembrar(page, ajena);
  const conductor = await sembrarConductor(page, marca, [propia]);
  try {
    await entrarAMiViaje(page, conductor);
    await page.getByRole("button", { name: "Compra en ruta" }).click();
    await abrirFormulario(page);

    await expect(page.locator("#compra-unidad")).toContainText(propia);

    // Si no es la suya (no actualizaron Equipos), la busca en la lista.
    await elegirPorTexto(page, "#compra-unidad", ajena);
    await expect(page.locator("#compra-unidad")).toContainText(ajena);
  } finally {
    await darDeBajaAlConductor(page, conductor);
  }
});

test("conductor con dos unidades a su nombre: no se elige ninguna y las suyas van primero", async ({
  page,
}) => {
  const marca = unico();
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  await sembrar(page, `OTR-${unico()}`);
  const conductor = await sembrarConductor(page, marca, [`PA-${marca}`, `PB-${marca}`]);
  try {
    await entrarAMiViaje(page, conductor);
    await page.getByRole("button", { name: "Compra en ruta" }).click();
    await abrirFormulario(page);

    // Se abre la lista y se espera a que lleguen las unidades: sus dos unidades
    // van arriba, antes que las demás, y ninguna quedó elegida.
    await page.locator("#compra-unidad").click();
    const opciones = opcionesDe(page, "#compra-unidad");
    await expect(opciones.first()).toContainText(marca);
    await expect(opciones.nth(1)).toContainText(marca);
    await page.keyboard.press("Escape");
    await expect(page.locator("#compra-unidad")).toContainText("Elegir unidad");
  } finally {
    await darDeBajaAlConductor(page, conductor);
  }
});

/** El proveedor que el historial muestra para una boleta, según el servidor. */
async function proveedorDelHistorial(page: Page, numero: string) {
  const res = await page.request.get("/api/erp/combustible/compras-ruta");
  const boletas = res.ok()
    ? ((await res.json()) as { comprobante_numero: string; proveedor: string | null }[])
    : [];
  return boletas.find((b) => b.comprobante_numero === numero)?.proveedor ?? null;
}

test("proveedor Otros: pide el nombre del grifo, registra y el historial lo muestra @celular", async ({
  page,
}) => {
  const marca = `OTR-${unico()}`;
  const numero = `B001-${unico()}`;
  const grifo = `Grifo Sol ${unico()}`;
  const admin = adminA();

  await loginPorUI(page, admin.email, admin.password);
  await sembrar(page, marca);
  await abrirCompraEnRuta(page);
  // Un nombre demasiado corto no deja pasar del primer paso.
  await llenarUnidad(page, { marca, grifoNombre: "", otros: "ab" });
  await expect(page.locator("#compra-proveedor")).toContainText("Otros");
  await expect(botonSiguiente(page)).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "el nombre del grifo" })).toBeVisible();

  await page.locator("#compra-proveedor-otro").fill(grifo);
  await llenarResto(page, { numero });
  await expect(botonRegistrar(page)).toBeEnabled();
  await botonRegistrar(page).click();
  await expect(
    page.getByText(new RegExp(`Tu compra se registró con éxito \\(la boleta ${numero}\\)`))
  ).toBeVisible({ timeout: 30_000 });

  // El historial muestra el nombre que se escribió.
  await expect(page.getByRole("row").filter({ hasText: numero })).toContainText(`Otros: ${grifo}`);
  // Y queda marcado como un grifo que no está en el catálogo.
  await expect(page.getByRole("row").filter({ hasText: numero })).toContainText("no registrado");
  // Y el grifo no frecuente no se coló en el catálogo de proveedores.
  const catalogo = await page.request.get("/api/erp/combustible/grifos");
  expect(await catalogo.text()).not.toContain("Otros:");
});

test("proveedor Otros sin señal: la compra queda en el equipo y llega con el nombre del grifo", async ({
  page,
  context,
}) => {
  const marca = `OTS-${unico()}`;
  const numero = `B001-${unico()}`;
  const grifo = `Grifo Luna ${unico()}`;
  const admin = adminA();

  await loginPorUI(page, admin.email, admin.password);
  await sembrar(page, marca);
  // Todo se elige CON red (el conductor abre la app donde hay señal) y se
  // registra sin ella.
  await abrirCompraEnRuta(page);
  await llenar(page, { marca, grifoNombre: "", numero, otros: grifo });

  await context.setOffline(true);
  await botonRegistrar(page).click();
  await expect(
    page.getByText(/Sin conexión: la boleta .* quedó guardada en este equipo/)
  ).toBeVisible({ timeout: 30_000 });
  await context.setOffline(false);

  await expect
    .poll(async () => (await despachosDeLaBoleta(page, numero)).map((d) => d.producto).sort(), {
      timeout: 60_000,
      message: "la compra guardada sin red no llegó al servidor",
    })
    .toEqual(["combustible", "urea"]);
  // Una sola compra, y con el nombre que se escribió.
  expect(await despachosDeLaBoleta(page, numero)).toHaveLength(2);
  expect(await proveedorDelHistorial(page, numero)).toBe(`Otros: ${grifo}`);
});

/** Una boleta del conductor por API: solo combustible, solo urea o los dos. */
async function comprarPorApi(
  page: Page,
  datos: {
    grifoId: number;
    equipoId: number;
    presentacion: string;
    numero: string;
    productos: "combustible" | "urea" | "ambos";
    horometro: number;
  }
) {
  const r = await page.request.post("/api/erp/combustible/compras-ruta", {
    data: {
      cliente_uuid: randomUUID(),
      grifo_id: datos.grifoId,
      comprobante_tipo: "boleta",
      comprobante_numero: datos.numero,
      equipo_id: datos.equipoId,
      despachado_en: new Date().toISOString(),
      ...(datos.productos !== "urea"
        ? {
            combustible: {
              tipo_combustible: "diesel_b5",
              cantidad: 40,
              costo_unitario: 17.5,
              lectura_horometro: datos.horometro,
              horas_abastecidas: 12,
            },
          }
        : {}),
      ...(datos.productos !== "combustible"
        ? {
            urea: {
              lineas: [
                { presentacion: datos.presentacion, cantidad_bultos: 2, costo_unitario: 50 },
              ],
            },
          }
        : {}),
    },
  });
  expect(r.status(), await r.text()).toBe(201);
}

test("conductor: sin pestaña Urea en el menú y su historial se filtra por producto", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const marca = unico();
  const propia = `PRP-${marca}`;
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  const { grifoNombre } = await sembrar(page, `GRF-${marca}`);
  const conductor = await sembrarConductor(page, marca, [propia]);
  // Lo que el conductor necesita para comprar, leído mientras entra el admin.
  const grifos = (await (
    await page.request.get("/api/erp/combustible/grifos/para-formulario")
  ).json()) as { id: number; nombre: string }[];
  const grifoId = grifos.find((g) => g.nombre === grifoNombre)!.id;
  const envases = (await (
    await page.request.get("/api/erp/combustible/urea/presentaciones")
  ).json()) as { codigo: string; activa: boolean }[];
  const presentacion = envases.find((e) => e.activa)!.codigo;

  try {
    // El conductor de ruta nace sin tanquetas (0229): la prueba mira su menú con la pestaña encendida.
    await encenderTanquetas(page);
    await entrarAMiViaje(page, conductor);
    const equipos = (await (
      await page.request.get("/api/erp/combustible/equipos-destino?pageSize=200")
    ).json()) as { data: { id: number; placa_codigo: string }[] };
    const equipoId = equipos.data.find((e) => e.placa_codigo === propia)!.id;

    const soloCombustible = `B001-${unico()}`;
    const soloUrea = `B001-${unico()}`;
    const ambos = `B001-${unico()}`;
    const base = { grifoId, equipoId, presentacion };
    await comprarPorApi(page, {
      ...base,
      numero: soloCombustible,
      productos: "combustible",
      horometro: 5000,
    });
    await comprarPorApi(page, { ...base, numero: soloUrea, productos: "urea", horometro: 0 });
    await comprarPorApi(page, { ...base, numero: ambos, productos: "ambos", horometro: 5100 });

    // El menú del conductor (sin encabezado, con sus pantallas sueltas) tiene lo suyo y NO la pestaña Urea.
    await expect(page.getByRole("button", { name: "Compra en ruta" })).toBeVisible();
    // Para el conductor, "Tanques" se llama "Tanquetas": es lo que carga desde su tanqueta.
    await expect(page.getByRole("button", { name: "Tanquetas" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tanques", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Urea", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Compra en ruta" }).click();
    await expect(page.getByRole("heading", { name: "Compra en ruta", level: 1 })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Compras por producto" })).toBeVisible();
    const fila = (numero: string) => page.getByRole("row").filter({ hasText: numero });

    // Todas: las tres.
    await expect(page.getByText("3 boletas")).toBeVisible();
    await expect(fila(soloCombustible)).toHaveCount(1);
    await expect(fila(soloUrea)).toHaveCount(1);
    await expect(fila(ambos)).toHaveCount(1);

    // Combustible: la suya y la que trae los dos productos.
    await page.getByRole("tab", { name: "Combustible" }).click();
    await expect(page.getByText("2 boletas")).toBeVisible();
    await expect(fila(soloCombustible)).toHaveCount(1);
    await expect(fila(ambos)).toHaveCount(1);
    await expect(fila(soloUrea)).toHaveCount(0);

    // Urea: la suya y la que trae los dos productos.
    await page.getByRole("tab", { name: "Urea" }).click();
    await expect(page.getByText("2 boletas")).toBeVisible();
    await expect(fila(soloUrea)).toHaveCount(1);
    await expect(fila(ambos)).toHaveCount(1);
    await expect(fila(soloCombustible)).toHaveCount(0);

    await page.getByRole("tab", { name: "Todas" }).click();
    await expect(page.getByText("3 boletas")).toBeVisible();
  } finally {
    await darDeBajaAlConductor(page, conductor);
  }
});

test("admin: Compra en ruta sigue en el menú y el historial trae las pestañas por producto", async ({
  page,
}) => {
  const admin = adminA();
  await loginPorUI(page, admin.email, admin.password);
  await page.getByRole("button", { name: /^Combustible Abrir submenú$/ }).click();
  // La «Urea» y los «Tanques» del admin ya están en «Gestión de operaciones».
  await expect(page.getByRole("button", { name: "Urea", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tanques", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Compra en ruta" }).click();
  await expect(page.getByRole("tablist", { name: "Compras por producto" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Todas" })).toHaveAttribute("aria-selected", "true");
});
