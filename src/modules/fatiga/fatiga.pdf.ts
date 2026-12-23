/** src/modules/fatiga/fatiga.pdf.ts
 *
 * Los PDF de la fatiga (#750): el resumen de UN test (quien lo llenó, sus 8 respuestas, el resultado y las firmas) y
 * el resumen de un rango de fechas (una fila por test). Solo dibuja: qué filas ve cada persona lo decide la ruta.
 */
import PDFDocument from "pdfkit";

import { FORMATO_DE_FATIGA, PREGUNTAS_DE_FATIGA, type ResultadoDeFatiga } from "./fatiga.formato";

export interface FilaParaPdf {
  id: number;
  usuario_nombre: string;
  placa_codigo?: string | null;
  activo_texto?: string | null;
  licencia: string;
  respuestas: { respuesta: "si" | "no"; detalle?: string | null }[];
  resultado: ResultadoDeFatiga;
  creado_en: Date | string;
  revisa: "lider" | "ssoma";
  firmada_en: Date | string | null;
  revision: { firmado_en: string; por_nombre: string } | null;
}

export const TEXTO_DE_RESULTADO: Record<ResultadoDeFatiga, string> = {
  apto: "Apto para conducir",
  no_conduce: "No conduce hoy",
  evaluacion_medica: "Pasa por evaluación médica",
};

const fechaHora = (v: Date | string) =>
  new Date(v).toLocaleString("es-PE", { timeZone: "America/Lima", hour12: false });

const unidadDe = (f: FilaParaPdf) => f.placa_codigo || f.activo_texto || "—";

function armar(dibujar: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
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

/** El resumen de un test: lo que ve quien lo llenó al terminar y lo que revisa SSOMA o el líder. */
export function pdfDeFatiga(f: FilaParaPdf, empresa: string): Promise<Buffer> {
  return armar((doc) => {
    doc.fontSize(16).text("Test de fatiga y somnolencia", { align: "center" });
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(`${FORMATO_DE_FATIGA} · ${empresa}`, { align: "center" })
      .fillColor("#000");
    doc.moveDown();
    doc.fontSize(11);
    doc.text(`Nombre: ${f.usuario_nombre}`);
    doc.text(`Fecha y hora: ${fechaHora(f.creado_en)}`);
    doc.text(`Unidad o activo: ${unidadDe(f)}`);
    doc.text(`Licencia: ${f.licencia}`);
    doc.moveDown(0.5);
    doc
      .font("Helvetica-Bold")
      .text(`Resultado: ${TEXTO_DE_RESULTADO[f.resultado]}`)
      .font("Helvetica");
    doc.moveDown();
    PREGUNTAS_DE_FATIGA.forEach((p, i) => {
      const r = f.respuestas[i];
      doc.fontSize(10).text(`${p.n}. ${p.texto}`);
      doc
        .font("Helvetica-Bold")
        .text(`   ${r?.respuesta === "si" ? "Sí" : "No"}${r?.detalle ? ` — ${r.detalle}` : ""}`)
        .font("Helvetica");
      doc.moveDown(0.4);
    });
    doc.moveDown(0.5).fontSize(11);
    doc.text(
      f.firmada_en
        ? `Firmado por ${f.usuario_nombre}: ${fechaHora(f.firmada_en)}`
        : "Sin firma de quien lo llenó"
    );
    const quien = f.revisa === "ssoma" ? "SSOMA" : "un líder";
    doc.text(
      f.revision
        ? `Revisado por ${f.revision.por_nombre}: ${fechaHora(f.revision.firmado_en)}`
        : `Sin revisión de ${quien}`
    );
  });
}

/** El resumen de varios tests de un rango: una línea por test, con el conteo por resultado arriba. */
export function pdfDeResumen(
  filas: FilaParaPdf[],
  rango: { desde: string; hasta: string },
  empresa: string
): Promise<Buffer> {
  return armar((doc) => {
    doc.fontSize(16).text("Resumen de fatiga y somnolencia", { align: "center" });
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(`${empresa} · del ${rango.desde} al ${rango.hasta}`, { align: "center" })
      .fillColor("#000");
    doc.moveDown();
    const cuenta = (r: ResultadoDeFatiga) => filas.filter((f) => f.resultado === r).length;
    doc
      .fontSize(11)
      .text(
        `Tests: ${filas.length} · Aptos: ${cuenta("apto")} · No conducen: ${cuenta("no_conduce")} · ` +
          `Evaluación médica: ${cuenta("evaluacion_medica")}`
      );
    doc.moveDown();
    if (filas.length === 0) {
      doc.text("No hay tests en este rango.");
      return;
    }
    doc.fontSize(9);
    filas.forEach((f) => {
      if (doc.y > doc.page.height - 90) doc.addPage();
      doc.font("Helvetica-Bold").text(`${f.usuario_nombre} — ${TEXTO_DE_RESULTADO[f.resultado]}`);
      doc
        .font("Helvetica")
        .text(
          `${fechaHora(f.creado_en)} · ${unidadDe(f)} · ${f.firmada_en ? "firmado" : "sin firma"} · ` +
            `${f.revision ? `revisado por ${f.revision.por_nombre}` : "sin revisión"}`
        );
      doc.moveDown(0.4);
    });
  });
}
