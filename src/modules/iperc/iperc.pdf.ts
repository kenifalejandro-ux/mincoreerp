/** src/modules/iperc/iperc.pdf.ts
 *
 * Los PDF del IPERC (#756): el resumen de UN IPERC (dónde y cuándo, quién lo hizo, su estado y la matriz de
 * peligros con sus medidas de control) y el resumen de un rango de días (una línea por IPERC). Solo dibuja: qué filas
 * ve cada persona lo decide la ruta.
 */
import { armarPdf, fechaHoraLima } from "../../server/services/pdfBase.service";
import { BANDAS, type Banda } from "./matrizRiesgo";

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
    // La evaluación 5×5 del formato de la mina; null en los IPERC viejos (4×4, arriba).
    prob_inicial?: string | null;
    sev_inicial?: number | null;
    ranking_inicial?: number | null;
    banda_inicial?: string | null;
    prob_residual?: string | null;
    sev_residual?: number | null;
    ranking_residual?: number | null;
    banda_residual?: string | null;
  }[];
}

/** «C-2 · ranking 8 · ALTO»: el cruce marcado, su ranking y su banda. */
function textoDeRiesgo(
  prob?: string | null,
  sev?: number | null,
  ranking?: number | null,
  banda?: string | null
): string {
  const nombre = banda && banda in BANDAS ? BANDAS[banda as Banda].nombre.toUpperCase() : banda;
  return `${prob}-${sev} · ranking ${ranking} · ${nombre}`;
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
      if (x.prob_inicial) {
        doc.text(
          `   Riesgo inicial: ${textoDeRiesgo(x.prob_inicial, x.sev_inicial, x.ranking_inicial, x.banda_inicial)}`
        );
        doc.text(
          `   Riesgo residual: ${textoDeRiesgo(x.prob_residual, x.sev_residual, x.ranking_residual, x.banda_residual)}`
        );
      } else {
        // Evaluación vieja (4×4), anterior a la matriz de la mina: se muestra como se hizo.
        const nivel = [
          x.probabilidad != null ? `probabilidad ${x.probabilidad}` : null,
          x.severidad != null ? `severidad ${x.severidad}` : null,
          x.nivel_riesgo ? `nivel ${x.nivel_riesgo}` : null,
        ].filter(Boolean);
        if (nivel.length) doc.text(`   ${nivel.join(" · ")} (evaluación anterior)`);
      }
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
