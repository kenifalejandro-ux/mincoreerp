/** src/modules/iperc/iperc.pdf.ts
 *
 * Los PDF del IPERC (#756): el resumen de UN IPERC (dónde y cuándo, quién lo hizo, su estado y la matriz de
 * peligros con sus medidas de control) y el resumen de un rango de días (una línea por IPERC). Solo dibuja: qué filas
 * ve cada persona lo decide la ruta.
 */
import { armarPdf, fechaHoraLima } from "../../server/services/pdfBase.service";

const TEXTO_DE_ESTADO: Record<string, string> = {
  borrador: "Borrador, falta aprobarlo",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
};
const TEXTO_DE_TIPO: Record<string, string> = { continuo: "Continuo", especifico: "Específico" };

export interface IpercParaPdf {
  id: number;
  tipo: string;
  fecha?: string | Date | null;
  turno?: string | null;
  area_frente: string;
  placa_codigo?: string | null;
  tarea_especifica?: string | null;
  usuario_nombre: string;
  estado: string;
  aprobado_por_nombre?: string | null;
  aprobado_en?: Date | string | null;
  creado_en: Date | string;
  peligros?: number;
  items?: {
    etapa_actividad?: string | null;
    peligro: string;
    riesgo: string;
    probabilidad?: number | null;
    severidad?: number | null;
    nivel_riesgo?: string | null;
    medidas_control?: string | null;
  }[];
}

const estadoDe = (i: IpercParaPdf) => TEXTO_DE_ESTADO[i.estado] ?? i.estado;
const tipoDe = (i: IpercParaPdf) => TEXTO_DE_TIPO[i.tipo] ?? i.tipo;

/** El resumen de un IPERC, con su matriz de peligros. */
export function pdfDeIperc(i: IpercParaPdf, empresa: string): Promise<Buffer> {
  return armarPdf((doc) => {
    doc.fontSize(16).text("IPERC", { align: "center" });
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(`#${i.id} · ${empresa}`, { align: "center" })
      .fillColor("#000");
    doc.moveDown().fontSize(11);
    doc.text(`Tipo: ${tipoDe(i)}`);
    doc.text(`Área o frente: ${i.area_frente}`);
    if (i.tarea_especifica) doc.text(`Tarea: ${i.tarea_especifica}`);
    if (i.placa_codigo) doc.text(`Unidad: ${i.placa_codigo}`);
    doc.text(`Lo hizo: ${i.usuario_nombre}`);
    doc.text(`Fecha y hora: ${fechaHoraLima(i.creado_en)}${i.turno ? ` · turno ${i.turno}` : ""}`);
    doc.moveDown(0.5);
    doc
      .font("Helvetica-Bold")
      .text(`Estado: ${estadoDe(i)}`)
      .font("Helvetica");
    if (i.aprobado_por_nombre && i.aprobado_en) {
      doc.text(`Decidido por ${i.aprobado_por_nombre}: ${fechaHoraLima(i.aprobado_en)}`);
    }
    doc.moveDown();
    doc.fontSize(10);
    (i.items ?? []).forEach((x, n) => {
      if (doc.y > doc.page.height - 120) doc.addPage();
      doc
        .font("Helvetica-Bold")
        .text(`${n + 1}. ${x.peligro}`)
        .font("Helvetica");
      if (x.etapa_actividad) doc.text(`   Etapa o actividad: ${x.etapa_actividad}`);
      doc.text(`   Riesgo: ${x.riesgo}`);
      const nivel = [
        x.probabilidad != null ? `probabilidad ${x.probabilidad}` : null,
        x.severidad != null ? `severidad ${x.severidad}` : null,
        x.nivel_riesgo ? `nivel ${x.nivel_riesgo}` : null,
      ].filter(Boolean);
      if (nivel.length) doc.text(`   ${nivel.join(" · ")}`);
      if (x.medidas_control) doc.text(`   Medidas de control: ${x.medidas_control}`);
      doc.moveDown(0.4);
    });
  });
}

/** El resumen de un rango: el conteo por estado y una línea por IPERC. */
export function pdfDeResumenDeIpercs(
  filas: IpercParaPdf[],
  rango: { desde: string; hasta: string },
  empresa: string
): Promise<Buffer> {
  return armarPdf((doc) => {
    doc.fontSize(16).text("Resumen de IPERC", { align: "center" });
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(`${empresa} · del ${rango.desde} al ${rango.hasta}`, { align: "center" })
      .fillColor("#000");
    doc.moveDown();
    const cuenta = (e: string) => filas.filter((f) => f.estado === e).length;
    doc
      .fontSize(11)
      .text(
        `IPERC: ${filas.length} · Aprobados: ${cuenta("aprobado")} · Borradores: ${cuenta("borrador")} · ` +
          `Rechazados: ${cuenta("rechazado")}`
      );
    doc.moveDown();
    if (filas.length === 0) {
      doc.text("No hay IPERC en este rango.");
      return;
    }
    doc.fontSize(9);
    filas.forEach((f) => {
      if (doc.y > doc.page.height - 90) doc.addPage();
      doc
        .font("Helvetica-Bold")
        .text(`#${f.id} · ${tipoDe(f)} · ${f.area_frente} — ${estadoDe(f)}`);
      doc
        .font("Helvetica")
        .text(
          `${f.usuario_nombre} · ${fechaHoraLima(f.creado_en)}${f.placa_codigo ? ` · ${f.placa_codigo}` : ""}` +
            ` · ${f.peligros ?? 0} peligro(s)`
        );
      if (f.aprobado_por_nombre) doc.text(`Decidido por ${f.aprobado_por_nombre}`);
      doc.moveDown(0.4);
    });
  });
}
