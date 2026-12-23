/** src/server/services/pdfBase.service.ts
 *
 * Lo común de los PDF de resumen (fatiga, checklist, IPERC): armar el documento A4, escribir fechas en hora de Lima y
 * leer el nombre de la empresa. Cada módulo dibuja lo suyo; aquí no hay nada de ningún módulo.
 */
import type { PoolClient } from "pg";
import PDFDocument from "pdfkit";

export function armarPdf(dibujar: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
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

export async function nombreDeEmpresa(client: PoolClient, tenantId: string): Promise<string> {
  const r = await client.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  return r.rows[0]?.nombre ?? "";
}
