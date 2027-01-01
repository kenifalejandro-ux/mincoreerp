/** tests/iperc-pdf-formato.test.ts
 *
 * El IPERC impreso con el formato FOR-SIG-SIC-013 v2.0 de la mina (#771, PR 2c): A4 horizontal, cara 1 con la tabla de
 * peligros y cara 2 con las verificaciones, la persona que lo llenó con su firma y la hora. Sin base de datos: se dibuja
 * con datos armados aquí.
 */
import { deflateSync } from "node:zlib";

import { describe, it, expect } from "vitest";

import { gruposAResponder } from "../src/modules/iperc/formatoSic013";
import { FORMATOS, pdfDeIpercFormato } from "../src/modules/iperc/iperc.formato.pdf";
import { pngSeDibuja } from "../src/server/services/pdfBase.service";
import type { IpercParaPdf } from "../src/modules/iperc/iperc.pdf";
import { VERSION_DE_LA_MATRIZ } from "../src/modules/iperc/matrizRiesgo";

/** Un PNG de verdad (RGBA, 8 × 4) armado a mano: cabecera, un bloque de datos comprimido y el cierre. */
function pngValido(): Buffer {
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const bloque = (tipo: string, datos: Buffer) => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    const cuerpo = Buffer.concat([Buffer.from(tipo, "latin1"), datos]);
    const suma = Buffer.alloc(4);
    suma.writeUInt32BE(crc(cuerpo));
    return Buffer.concat([largo, cuerpo, suma]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8; // bits
  ihdr[9] = 6; // RGBA
  const filas = Buffer.concat(
    Array.from({ length: 4 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(8 * 4, 0x20)]))
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloque("IHDR", ihdr),
    bloque("IDAT", deflateSync(filas)),
    bloque("IEND", Buffer.alloc(0)),
  ]);
}

const dataUrl = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;

const verificacion = Object.fromEntries(
  gruposAResponder(true).map((g) => [
    g.id,
    Object.fromEntries(g.conceptos.filter((c) => !c.abierto).map((c, k) => [c.id, k % 3 !== 0])),
  ])
);

function iperc(peligros: number, extra: Partial<IpercParaPdf> = {}): IpercParaPdf {
  return {
    id: 7,
    tipo: "continuo",
    area_frente: "Cantera",
    usuario_nombre: "Juan Pérez",
    estado: "aprobado",
    aprobado_por_nombre: "María Rojas",
    aprobado_en: new Date("2026-12-26T15:30:00Z"),
    creado_en: new Date("2026-12-26T13:00:00Z"),
    lugar: "Frente 3",
    clasificacion: "critica",
    requiere_petar: true,
    linea_base_id: 3,
    linea_base_proceso: "Carguío y transporte",
    formato_version: VERSION_DE_LA_MATRIZ,
    verificacion,
    verificacion_otros: { orden_limpieza: "Luz del pasadizo" },
    items: Array.from({ length: peligros }, (_, k) => ({
      etapa_actividad: `Paso ${k + 1}`,
      peligro: "Caída de rocas",
      riesgo: "Golpe",
      medidas_control: "Casco y distancia",
      prob_inicial: "B",
      sev_inicial: 3,
      ranking_inicial: 9,
      banda_inicial: "M",
      prob_residual: "D",
      sev_residual: 4,
      ranking_residual: 21,
      banda_residual: "B",
    })),
    ...extra,
  };
}

/** Las hojas del PDF: cada una lleva «/Type /Page» (el árbol de hojas es «/Type /Pages»). */
const hojasDe = (pdf: Buffer) =>
  (pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;
const medidasDe = (pdf: Buffer) =>
  /\/MediaBox \[0 0 841\.89 595\.28\]/.test(pdf.toString("latin1"));

describe("PDF del IPERC con el formato de la mina", () => {
  it("son dos hojas A4 horizontales: la cara 1 y la cara 2", async () => {
    const pdf = await pdfDeIpercFormato(iperc(3), "Calera Santa Isabel", null);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(hojasDe(pdf)).toBe(2);
    expect(medidasDe(pdf)).toBe(true);
  });

  it("con más peligros de los que caben, repite la cara 1 y la cara 2 va al final", async () => {
    expect(hojasDe(await pdfDeIpercFormato(iperc(20), "E", null))).toBe(2);
    expect(hojasDe(await pdfDeIpercFormato(iperc(21), "E", null))).toBe(3);
    expect(hojasDe(await pdfDeIpercFormato(iperc(45), "E", null))).toBe(4);
  });

  it("sale también sin peligros, sin verificaciones y sin firma (un IPERC de la oficina)", async () => {
    const pdf = await pdfDeIpercFormato(
      iperc(0, { verificacion: null, verificacion_otros: null, clasificacion: null, lugar: null }),
      "E",
      null
    );
    expect(hojasDe(pdf)).toBe(2);
  });

  it("imprime con la hoja de la versión con que se llenó; una versión que no conoce no se inventa", async () => {
    expect(FORMATOS[VERSION_DE_LA_MATRIZ]).toMatchObject({
      codigo: "FOR-SIG-SIC-013",
      version: "2.0",
      fechaVersion: "10/01/2025",
    });
    await expect(
      pdfDeIpercFormato(iperc(1, { formato_version: "FOR-SIG-SIC-013 v9.9" }), "E", null)
    ).rejects.toThrow(/v9\.9/);
  });

  it("dibuja la firma dibujada del autor", async () => {
    const sin = await pdfDeIpercFormato(iperc(1), "E", null);
    const con = await pdfDeIpercFormato(iperc(1), "E", {
      metodo: "dibujada",
      firmado_en: new Date(),
      firma_png: dataUrl(pngValido()),
    });
    expect(con.length).toBeGreaterThan(sin.length);
    expect(con.toString("latin1")).toContain("/Subtype /Image");
  });

  it("imprime la firma, la observación y la medida correctiva de quien aprobó", async () => {
    const png = dataUrl(pngValido());
    const autor = { metodo: "dibujada" as const, firmado_en: new Date(), firma_png: png };
    const sinSupervisor = await pdfDeIpercFormato(iperc(1), "E", autor);
    const conSupervisor = await pdfDeIpercFormato(
      iperc(1, { observacion_supervisor: "Revisar el talud", medida_correctiva: "Colocar cinta" }),
      "E",
      autor,
      { metodo: "dibujada", firmado_en: new Date(), firma_png: png }
    );
    const imagenes = (b: Buffer) => (b.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
    // La firma del supervisor va en DOS sitios: «Supervisor que autoriza» (cara 1) y la tabla de supervisores (cara 2).
    // (una firma con transparencia ocupa dos objetos de imagen: la imagen y su máscara; con una sola firma, `porFirma`)
    const porFirma = imagenes(sinSupervisor);
    expect(imagenes(conSupervisor)).toBe(porFirma * 3);
    expect(hojasDe(conSupervisor)).toBe(2);
  });

  it("imprime a los compañeros que firmaron en los renglones 2 a 20, y no más de 19", async () => {
    const png = dataUrl(pngValido());
    const autor = { metodo: "dibujada" as const, firmado_en: new Date(), firma_png: png };
    const compas = (n: number) =>
      Array.from({ length: n }, (_, k) => ({
        nombre: `Compañero ${k + 1}`,
        metodo: "dibujada" as const,
        firmado_en: new Date(),
        firma_png: png,
      }));
    const imagenes = (b: Buffer) => (b.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;
    const solo = await pdfDeIpercFormato(iperc(1), "E", autor);
    const porFirma = imagenes(solo);
    const con3 = await pdfDeIpercFormato(iperc(1), "E", autor, null, compas(3));
    expect(imagenes(con3)).toBe(porFirma * 4);
    // Con la fila de la derecha también (renglones 11 a 20): 19 compañeros llenan los 20 renglones.
    const con19 = await pdfDeIpercFormato(iperc(1), "E", autor, null, compas(19));
    expect(imagenes(con19)).toBe(porFirma * 20);
    // Sobran: el formato no tiene más renglones, se imprimen 19 y no se desborda a otra hoja.
    const con25 = await pdfDeIpercFormato(iperc(1), "E", autor, null, compas(25));
    expect(imagenes(con25)).toBe(porFirma * 20);
    expect(hojasDe(con25)).toBe(2);
  });

  it("si no está aprobado, no imprime la firma ni lo que escribió el supervisor", async () => {
    const png = dataUrl(pngValido());
    const pdf = await pdfDeIpercFormato(
      iperc(1, { estado: "borrador", observacion_supervisor: "No debe salir" }),
      "E",
      null,
      { metodo: "dibujada", firmado_en: new Date(), firma_png: png }
    );
    expect(pdf.toString("latin1")).not.toContain("/Subtype /Image");
  });

  it("una firma corrupta no cuelga la descarga: en su lugar va el texto", async () => {
    const buena = pngValido();
    // la cabecera es válida (es lo único que se mira al guardarla) pero el contenido está cortado
    const cortada = buena.subarray(0, buena.length - 20);
    expect(pngSeDibuja(buena)).toBe(true);
    expect(pngSeDibuja(cortada)).toBe(false);
    const pdf = await Promise.race([
      pdfDeIpercFormato(iperc(1), "E", {
        metodo: "dibujada",
        firmado_en: new Date(),
        firma_png: dataUrl(cortada),
      }),
      new Promise<never>((_, rechazar) => setTimeout(() => rechazar(new Error("se colgó")), 8_000)),
    ]);
    expect(hojasDe(pdf)).toBe(2);
    expect(pdf.toString("latin1")).not.toContain("/Subtype /Image");
  }, 15_000);

  it("la firma con huella no trae imagen: sale su leyenda", async () => {
    const pdf = await pdfDeIpercFormato(iperc(1), "E", {
      metodo: "webauthn",
      firmado_en: new Date(),
      firma_png: null,
    });
    expect(hojasDe(pdf)).toBe(2);
  });

  it("reconoce lo que no es un PNG", () => {
    expect(pngSeDibuja(Buffer.from("no soy una imagen"))).toBe(false);
    expect(pngSeDibuja(Buffer.alloc(0))).toBe(false);
    const sinDatos = pngValido();
    // el bloque de datos con otro nombre: no hay nada que dibujar
    const i = sinDatos.indexOf("IDAT");
    sinDatos.write("XXXX", i, "latin1");
    expect(pngSeDibuja(sinDatos)).toBe(false);
  });
});
