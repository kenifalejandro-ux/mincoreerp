/** src/server/services/resumenJornada.pdf.ts
 *
 * El PDF único de la jornada de una persona (#774): fatiga, checklist, IPERC y la autorización de la salida. Solo
 * dibuja; qué se puede ver lo decide la ruta.
 */
import { TEXTO_DE_RESULTADO, TEXTO_DE_SALIDA } from "../../modules/checklists/checklists.pdf";
import { TEXTO_DE_RESULTADO as TEXTO_DE_FATIGA } from "../../modules/fatiga/fatiga.pdf";
import { armarPdf, fechaHoraLima } from "./pdfBase.service";
import type { IpercDelDia, Jornada } from "./resumenJornada.service";

const ESTADO_DE_IPERC: Record<IpercDelDia["estado"], string> = {
  borrador: "Sin aprobar",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
};

const INICIO_DE_IPERC: Record<NonNullable<IpercDelDia["salida"]>, string> = {
  sale: "Puede empezar",
  espera: "Espera la confirmación del líder o SSOMA",
  no_sale: "No sale",
};

export function pdfDeJornada(j: Jornada, fecha: string, empresa: string): Promise<Buffer> {
  return armarPdf((doc) => {
    const titulo = (texto: string) => {
      if (doc.y > doc.page.height - 130) doc.addPage();
      doc.moveDown().font("Helvetica-Bold").fontSize(12).text(texto);
      doc.font("Helvetica").fontSize(10);
    };
    const linea = (texto: string) => {
      if (doc.y > doc.page.height - 70) doc.addPage();
      doc.text(texto);
    };

    doc.fontSize(16).text("Resumen de la jornada", { align: "center" });
    doc
      .fontSize(9)
      .fillColor("#555")
      .text(`${empresa} · ${fecha}`, { align: "center" })
      .fillColor("#000");
    doc.moveDown().fontSize(11).text(`Nombre: ${j.usuario_nombre}`);

    if (j.fatiga) {
      titulo("Fatiga y somnolencia");
      if (j.fatiga.length === 0) linea("Sin registro.");
      for (const f of j.fatiga) {
        linea(`${fechaHoraLima(f.creado_en)} · ${TEXTO_DE_FATIGA[f.resultado]}`);
        linea(f.firmada_en ? "Firmado por quien lo llenó" : "Sin firma de quien lo llenó");
        linea(f.revision ? `Revisado por ${f.revision.por_nombre}` : "Sin revisión");
      }
    }

    if (j.checklists) {
      titulo("Checklist pre-uso");
      if (j.checklists.length === 0) linea("Sin registro.");
      for (const c of j.checklists) {
        linea(
          `${fechaHoraLima(c.creado_en)} · ${c.placa_codigo || c.activo_texto || "—"} · ` +
            TEXTO_DE_RESULTADO[c.resultado]
        );
        if (c.fallas) linea(`Fallas: ${c.fallas}`);
        if (c.visto_bueno) linea(`Visto bueno de SSOMA: ${c.visto_bueno.por_nombre}`);
      }
    }

    if (j.ipercs) {
      titulo("IPERC");
      if (j.ipercs.length === 0) linea("Sin registro.");
      for (const i of j.ipercs) {
        linea(`${fechaHoraLima(i.creado_en)} · ${i.tarea_especifica || i.area_frente}`);
        linea(
          ESTADO_DE_IPERC[i.estado] +
            (i.aprobado_por_nombre ? ` por ${i.aprobado_por_nombre}` : "") +
            (i.firmado ? " · firmado por quien lo llenó" : " · sin firma de quien lo llenó")
        );
        if (i.motivo_rechazo) linea(`Motivo: ${i.motivo_rechazo}`);
        else if (i.salida && i.estado === "borrador") linea(INICIO_DE_IPERC[i.salida]);
      }
    }

    if (j.checklists) {
      titulo("Autorización de la salida");
      // La última decisión es la que vale: las consultas vienen de la más antigua a la más nueva.
      const ultimo = j.checklists[j.checklists.length - 1];
      if (!ultimo) linea("Sin checklist: no hay salida que autorizar.");
      else {
        linea(
          (ultimo.salida
            ? (TEXTO_DE_SALIDA[ultimo.salida] ?? ultimo.salida)
            : "Sin decisión de salida") +
            (ultimo.salida_por_nombre ? ` por ${ultimo.salida_por_nombre}` : "")
        );
        if (ultimo.salida_motivo) linea(`Motivo: ${ultimo.salida_motivo}`);
      }
    }
  });
}
