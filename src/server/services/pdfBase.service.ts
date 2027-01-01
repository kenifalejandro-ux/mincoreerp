/** src/server/services/pdfBase.service.ts
 *
 * Lo común de los PDF de resumen (fatiga, checklist, IPERC): armar el documento A4, escribir fechas en hora de Lima y
 * leer el nombre de la empresa. Cada módulo dibuja lo suyo; aquí no hay nada de ningún módulo.
 */
import { inflateSync } from "node:zlib";

import type { PoolClient } from "pg";
import PDFDocument from "pdfkit";

export interface OpcionesDePdf {
  /** El formato impreso de la mina es A4 horizontal; el resto de los resúmenes, vertical. */
  horizontal?: boolean;
  margen?: number;
}

export function armarPdf(
  dibujar: (doc: PDFKit.PDFDocument) => void,
  opciones: OpcionesDePdf = {}
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: opciones.horizontal ? "landscape" : "portrait",
      margin: opciones.margen ?? 50,
    });
    const partes: Buffer[] = [];
    doc.on("data", (p: Buffer) => partes.push(p));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);
    dibujar(doc);
    doc.end();
  });
}

export const fechaHoraLima = (v: Date | string) =>
  new Date(v).toLocaleString("es-PE", { timeZone: "America/Lima", hour12: false });

/** La línea que va bajo la fecha de lo que se llenó sin señal; null si se envió en el momento. */
export const llegadaSinSenal = (recibidoEn?: Date | string | null) =>
  recibidoEn ? `Llenado sin señal: llegó al sistema el ${fechaHoraLima(recibidoEn)}` : null;

export async function nombreDeEmpresa(client: PoolClient, tenantId: string): Promise<string> {
  const r = await client.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  return r.rows[0]?.nombre ?? "";
}

const CABECERA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * ¿La imagen se puede dibujar? La firma se valida al guardarla solo por su cabecera; un PNG cortado o corrupto haría que
 * pdfkit se quedara esperando sin dar error, y la descarga no terminaría nunca. Se recorren los bloques y se descomprime
 * el contenido ANTES de dibujar: si algo falla, quien dibuja pone un texto en su lugar.
 */
export function pngSeDibuja(png: Buffer): boolean {
  try {
    if (png.length < 33 || !png.subarray(0, 8).equals(CABECERA_PNG)) return false;
    const datos: Buffer[] = [];
    let pos = 8;
    let terminado = false;
    while (pos + 12 <= png.length) {
      const largo = png.readUInt32BE(pos);
      const tipo = png.toString("latin1", pos + 4, pos + 8);
      if (pos + 12 + largo > png.length) return false;
      if (tipo === "IDAT") datos.push(png.subarray(pos + 8, pos + 8 + largo));
      pos += 12 + largo;
      if (tipo === "IEND") {
        terminado = true;
        break;
      }
    }
    if (!terminado || datos.length === 0) return false;
    inflateSync(Buffer.concat(datos));
    return true;
  } catch {
    return false;
  }
}
