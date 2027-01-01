/** src/modules/checklists/checklists.pdf.ts
 *
 * Los PDF del checklist (#755): el resumen de UN checklist (quién, unidad, puntos con su estado, fallas, salida y
 * visto bueno de SSOMA o la firma del líder) y el resumen de un rango de días (una línea por checklist). Solo dibuja: qué filas ve cada
 * persona lo decide la ruta.
 */
import {
  armarPdf,
  fechaHoraLima,
  llegadaSinSenal,
  pngSeDibuja,
} from "../../server/services/pdfBase.service";

type Resultado = "bien" | "observado" | "no_apta";

export const TEXTO_DE_RESULTADO: Record<Resultado, string> = {
  bien: "Sin fallas",
  observado: "Con fallas menores",
  no_apta: "Unidad no apta",
};

export const TEXTO_DE_SALIDA: Record<string, string> = {
  por_autorizar: "Salida por autorizar",
  autorizada: "Salida autorizada",
  rechazada: "Salida rechazada",
  no_sale: "La unidad no sale",
  libre: "Salida libre",
};

/** Alto en puntos del trazo de la firma; el ancho guarda la proporción del lienzo (3 a 1). */
const ALTO_DE_FIRMA = 50;

const ESTADO: Record<string, string> = { bien: "Bien", malo: "Falla", na: "N/A" };

export interface ChecklistParaPdf {
  id: number;
  placa_codigo?: string | null;
  activo_texto?: string | null;
  usuario_nombre: string;
  fecha: string | Date;
  turno?: string | null;
  resultado: Resultado;
  creado_en: Date | string;
  /** Cuándo llegó, si se llenó sin señal. */
  recibido_en?: Date | string | null;
  salida?: string | null;
  salida_motivo?: string | null;
  salida_por_nombre?: string | null;
  observaciones_generales?: string | null;
  de_lider?: boolean;
  visto_bueno?: { firmado_en: string; por_nombre: string } | null;
  /** La firma del líder de mina en el checklist de su conductor; solo se imprime si ya la puso. */
  firma_lider?: { firmado_en: string; por_nombre: string } | null;
  items?: { descripcion: string; estado: string; observacion?: string | null; critica?: boolean }[];
  fallas?: string | null;
}

const unidadDe = (c: ChecklistParaPdf) => c.placa_codigo || c.activo_texto || "—";
const salidaDe = (c: ChecklistParaPdf) =>
  c.salida ? (TEXTO_DE_SALIDA[c.salida] ?? c.salida) : "Sin decisión de salida";

/** El resumen de un checklist, con todos sus puntos. */
export function pdfDeChecklist(
  c: ChecklistParaPdf,
  empresa: string,
  trazoDelLider: string | null = null
): Promise<Buffer> {
  return armarPdf((doc) => {
    doc.fontSize(16).text("Checklist pre-uso", { align: "center" });
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(`#${c.id} · ${empresa}`, { align: "center" })
      .fillColor("#000");
    doc.moveDown().fontSize(11);
    doc.text(`Unidad o activo: ${unidadDe(c)}`);
    doc.text(`Lo llenó: ${c.usuario_nombre}`);
    doc.text(`Fecha y hora: ${fechaHoraLima(c.creado_en)}${c.turno ? ` · turno ${c.turno}` : ""}`);
    const llegada = llegadaSinSenal(c.recibido_en);
    if (llegada) doc.text(llegada);
    doc.moveDown(0.5);
    doc
      .font("Helvetica-Bold")
      .text(`Resultado: ${TEXTO_DE_RESULTADO[c.resultado]}`)
      .font("Helvetica");
    doc.text(salidaDe(c) + (c.salida_por_nombre ? ` por ${c.salida_por_nombre}` : ""));
    if (c.salida_motivo) doc.text(`Motivo: ${c.salida_motivo}`);
    doc.moveDown();
    doc.fontSize(10);
    (c.items ?? []).forEach((i) => {
      if (doc.y > doc.page.height - 80) doc.addPage();
      doc.text(`${i.descripcion}${i.critica ? " (crítica)" : ""}`);
      doc
        .font("Helvetica-Bold")
        .text(`   ${ESTADO[i.estado] ?? i.estado}${i.observacion ? ` — ${i.observacion}` : ""}`)
        .font("Helvetica");
      doc.moveDown(0.3);
    });
    if (c.observaciones_generales) {
      doc.moveDown(0.5).text(`Observaciones: ${c.observaciones_generales}`);
    }
    if (c.de_lider) {
      doc.moveDown(0.5).fontSize(11);
      doc.text(
        c.visto_bueno
          ? `Visto bueno de ${c.visto_bueno.por_nombre}: ${fechaHoraLima(c.visto_bueno.firmado_en)}`
          : "Sin visto bueno de SSOMA"
      );
    }
    if (c.firma_lider) {
      // El renglón y su trazo van juntos: no se parten entre dos hojas.
      if (doc.y > doc.page.height - 50 - ALTO_DE_FIRMA - 30) doc.addPage();
      doc.moveDown(0.5).fontSize(11);
      doc.text(
        `Firma del líder de mina: ${c.firma_lider.por_nombre} · ${fechaHoraLima(c.firma_lider.firmado_en)}`
      );
      if (trazoDelLider) {
        const png = Buffer.from(trazoDelLider.replace(/^data:image\/png;base64,/, ""), "base64");
        // Un trazo dañado no deja sin PDF: queda el nombre y la hora.
        if (pngSeDibuja(png)) {
          doc.image(png, doc.x, doc.y + 4, { fit: [ALTO_DE_FIRMA * 3, ALTO_DE_FIRMA] });
        }
      }
    }
  });
}

/** El resumen de un rango: el conteo por resultado y una línea por checklist. */
export function pdfDeResumenDeChecklists(
  filas: ChecklistParaPdf[],
  rango: { desde: string; hasta: string },
  empresa: string
): Promise<Buffer> {
  return armarPdf((doc) => {
    doc.fontSize(16).text("Resumen de checklists", { align: "center" });
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(`${empresa} · del ${rango.desde} al ${rango.hasta}`, { align: "center" })
      .fillColor("#000");
    doc.moveDown();
    const cuenta = (r: Resultado) => filas.filter((f) => f.resultado === r).length;
    doc
      .fontSize(11)
      .text(
        `Checklists: ${filas.length} · Sin fallas: ${cuenta("bien")} · Con fallas menores: ${cuenta("observado")} · ` +
          `No aptas: ${cuenta("no_apta")}`
      );
    doc.moveDown();
    if (filas.length === 0) {
      doc.text("No hay checklists en este rango.");
      return;
    }
    doc.fontSize(9);
    filas.forEach((f) => {
      if (doc.y > doc.page.height - 90) doc.addPage();
      doc
        .font("Helvetica-Bold")
        .text(`#${f.id} · ${unidadDe(f)} — ${TEXTO_DE_RESULTADO[f.resultado]}`);
      doc
        .font("Helvetica")
        .text(`${f.usuario_nombre} · ${fechaHoraLima(f.creado_en)} · ${salidaDe(f)}`);
      if (f.fallas) doc.text(`Fallas: ${f.fallas}`);
      if (f.de_lider) {
        doc.text(
          f.visto_bueno ? `Visto bueno: ${f.visto_bueno.por_nombre}` : "Sin visto bueno de SSOMA"
        );
      }
      if (f.firma_lider) doc.text(`Firma del líder de mina: ${f.firma_lider.por_nombre}`);
      doc.moveDown(0.4);
    });
  });
}
