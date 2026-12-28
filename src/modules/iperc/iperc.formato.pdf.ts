/** src/modules/iperc/iperc.formato.pdf.ts
 *
 * El IPERC impreso igual que el papel de la mina: el formato FOR-SIG-SIC-013 v2.0 en A4 horizontal (#771, PR 2c).
 *   · CARA 1: cabecera, orden de trabajo, tarea, lugar, clasificación, PETS/PETAR, equipos/herramientas/materiales, la
 *     tabla de peligros (20 renglones), la secuencia para controlar el peligro, la leyenda y la matriz 5×5.
 *   · CARA 2: reglas de oro, riesgos críticos, PETAR, EPP, orden y limpieza, herramientas, ejemplos, jerarquía de
 *     controles, emergencias, y los renglones de trabajadores y supervisores.
 * Si la tabla de peligros no cabe en una hoja, se repite la cara 1 con los peligros que siguen (la numeración continúa).
 *
 * Se dibuja en las medidas de la hoja del Excel (1280 × 905 «px», tomadas de su impresión) y cada coordenada se pasa a
 * puntos con `K`: así las cajas quedan donde las del papel. Solo dibuja: de dónde salen los datos lo decide la ruta.
 *
 * Se imprime con la versión del formato con que se llenó el IPERC (`formato_version`). Hoy hay una; si la mina publica
 * otra, se agrega su entrada en `FORMATOS` y lo ya firmado se sigue reimprimiendo con la suya.
 */
import { inflateSync } from "node:zlib";

import { armarPdf, fechaHoraLima } from "../../server/services/pdfBase.service";
import type { IpercParaPdf } from "./iperc.pdf";
import { GRUPOS_SIEMPRE, GRUPO_PETAR, type Verificacion } from "./formatoSic013";
import {
  NOMBRE_DE_PROBABILIDAD,
  NOMBRE_DE_SEVERIDAD,
  PROBABILIDADES,
  SEVERIDADES,
  VERSION_DE_LA_MATRIZ,
  rankingDe,
  type Banda,
} from "./matrizRiesgo";

/** Lo que cada versión del formato imprime en su cabecera. */
export const FORMATOS: Record<
  string,
  { codigo: string; version: string; fechaVersion: string; titulo: string }
> = {
  [VERSION_DE_LA_MATRIZ]: {
    codigo: "FOR-SIG-SIC-013",
    version: "2.0",
    fechaVersion: "10/01/2025",
    titulo: "IPERC CONTINUO - MBM Lagunas Norte",
  },
};

export interface FirmaParaPdf {
  metodo: "webauthn" | "dibujada";
  firmado_en: Date | string;
  /** La imagen de la firma dibujada (data URL PNG); null si firmó con huella. */
  firma_png: string | null;
}

/** Un compañero que firmó el IPERC desde su propio celular: va en los renglones 2 a 20 de «Trabajadores». */
export interface FirmanteParaPdf extends FirmaParaPdf {
  nombre: string;
}

/** Los renglones de los trabajadores: del 1 al 20; el 1 es de quien llenó el IPERC. */
const RENGLONES_DE_TRABAJADORES = 20;

// ─── Colores del Excel ───────────────────────────────────────────────────────
const NARANJA = "#FFC000";
const AMARILLO = "#FFFF33";
const CELESTE = "#B7DEE8";
const ROJO = "#FF0000";
const VERDE = "#00B050";
const AMARILLO_MATRIZ = "#FFFF00";
const COLOR_DE_BANDA: Record<Banda, string> = { A: ROJO, M: AMARILLO_MATRIZ, B: VERDE };

/** Px de la hoja del Excel → puntos del PDF (1280 px de ancho = los 841,89 pt del A4 horizontal). */
const K = 841.89 / 1280;
/** Los renglones de peligros que caben en una hoja, y su alto. */
const RENGLONES_POR_HOJA = 20;
const ALTO_RENGLON = 25.3;
const Y_TABLA = 228;
const Y_FIN_TABLA = Y_TABLA + RENGLONES_POR_HOJA * ALTO_RENGLON;

interface OpcionesDeTexto {
  size?: number;
  bold?: boolean;
  align?: "left" | "center" | "right";
  v?: "top" | "middle";
  color?: string;
  pad?: number;
  /** Una sola línea con «…» si no cabe (campos de cabecera). */
  unaLinea?: boolean;
}

type Doc = PDFKit.PDFDocument;

function caja(
  doc: Doc,
  x: number,
  y: number,
  w: number,
  h: number,
  { fill, borde = true }: { fill?: string; borde?: boolean } = {}
) {
  doc.save().lineWidth(0.4).strokeColor("#000");
  doc.rect(x * K, y * K, w * K, h * K);
  if (fill && borde) doc.fillAndStroke(fill, "#000");
  else if (fill) doc.fill(fill);
  else if (borde) doc.stroke();
  doc.restore();
}

function texto(
  doc: Doc,
  t: string,
  x: number,
  y: number,
  w: number,
  h: number,
  {
    size = 8.5,
    bold = false,
    align = "left",
    v = "middle",
    color = "#000",
    pad = 3,
    unaLinea,
  }: OpcionesDeTexto = {}
) {
  if (!t) return;
  doc
    .font(bold ? "Helvetica-Bold" : "Helvetica")
    .fontSize(size * K)
    .fillColor(color);
  const ancho = Math.max(1, (w - 2 * pad) * K);
  const alto = doc.heightOfString(t, { width: ancho });
  const arriba = v === "middle" ? y * K + Math.max(0, (h * K - alto) / 2) : y * K + pad * K;
  doc.text(t, (x + pad) * K, arriba, {
    width: ancho,
    align,
    height: Math.max(h * K, doc.currentLineHeight()),
    ...(unaLinea ? { lineBreak: false, ellipsis: true } : { ellipsis: true }),
  });
  doc.fillColor("#000");
}

/** Texto en una caja con borde. */
function celda(
  doc: Doc,
  t: string,
  x: number,
  y: number,
  w: number,
  h: number,
  o: OpcionesDeTexto & { fill?: string; borde?: boolean } = {}
) {
  caja(doc, x, y, w, h, { fill: o.fill, borde: o.borde });
  texto(doc, t, x, y, w, h, o);
}

/** Texto girado 90° hacia arriba (el rótulo «SEVERIDAD» de la matriz). */
function textoVertical(
  doc: Doc,
  t: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number
) {
  doc.save();
  doc.translate((x + w / 2) * K, (y + h / 2) * K).rotate(-90);
  doc
    .font("Helvetica-Bold")
    .fontSize(size * K)
    .fillColor("#000");
  doc.text(t, -doc.widthOfString(t) / 2, -doc.currentLineHeight() / 2, { lineBreak: false });
  doc.restore();
}

/** Los rótulos «Sí» y «No» sobre cada casilla de una columna. */
function rotulosSiNo(doc: Doc, xSi: number, xNo: number, w: number, y: number, si = "Sí") {
  texto(doc, si, xSi, y, w, 14, { size: 6.5, align: "center", pad: 0 });
  texto(doc, "No", xNo, y, w, 14, { size: 6.5, align: "center", pad: 0 });
}

/** Casilla; con «X» si está marcada. */
function casilla(doc: Doc, x: number, y: number, w: number, h: number, marcada: boolean) {
  caja(doc, x, y, w, h);
  if (marcada)
    texto(doc, "X", x, y, w, h, {
      bold: true,
      align: "center",
      pad: 0,
      size: Math.min(h * 0.8, 11),
    });
}

const CABECERA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * ¿La imagen se puede dibujar? La firma se valida al guardarla solo por su cabecera; un PNG cortado o corrupto haría que
 * pdfkit se quedara esperando sin dar error, y la descarga no terminaría nunca. Se recorren los bloques y se descomprime
 * el contenido ANTES de dibujar: si algo falla, en su lugar va el texto «Firma digital».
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

/** La firma de una persona dentro de una caja: su imagen si la dibujó, o la leyenda si firmó con huella o la imagen no sirve. */
function dibujarFirma(doc: Doc, firma: FirmaParaPdf, x: number, y: number, w: number, h: number) {
  if (!firma.firma_png) {
    texto(doc, "Firma digital (huella)", x, y, w, h, { size: 7, align: "center" });
    return;
  }
  const png = Buffer.from(firma.firma_png.replace(/^data:image\/png;base64,/, ""), "base64");
  if (pngSeDibuja(png)) {
    doc.image(png, (x + 3) * K, (y + 1) * K, {
      fit: [(w - 6) * K, (h - 2) * K],
      align: "center",
      valign: "center",
    });
  } else {
    texto(doc, "Firma digital", x, y, w, h, { size: 7, align: "center" });
  }
}

const dd = (n: number) => String(n).padStart(2, "0");
function partesDeFechaLima(v: Date | string) {
  const f = new Date(new Date(v).toLocaleString("en-US", { timeZone: "America/Lima" }));
  return {
    d: dd(f.getDate()),
    m: dd(f.getMonth() + 1),
    a: String(f.getFullYear()),
    hora: `${dd(f.getHours())}:${dd(f.getMinutes())}`,
  };
}

/** La respuesta Sí (true) / No (false) / sin responder (undefined). */
const respuesta = (v: Verificacion | null | undefined, grupo: string, concepto: string) =>
  v?.[grupo]?.[concepto];

// ─── Cara 1 ──────────────────────────────────────────────────────────────────

type Item = NonNullable<IpercParaPdf["items"]>[number];

/** Alto de cada renglón de peligros según lo que se escribió; agrupa los que caben en una hoja. */
function repartirEnHojas(doc: Doc, items: Item[]): Item[][] {
  const capacidad = Y_FIN_TABLA - Y_TABLA;
  const hojas: Item[][] = [[]];
  let usado = 0;
  for (const it of items) {
    const h = altoDeRenglon(doc, it);
    if (usado + h > capacidad + 0.01 && hojas[hojas.length - 1].length > 0) {
      hojas.push([]);
      usado = 0;
    }
    hojas[hojas.length - 1].push(it);
    usado += h;
  }
  return hojas;
}

const COL = {
  n: [24, 41],
  sec: [41, 250],
  desc: [250, 453],
  riesgo: [453, 690],
  evA: [690, 715],
  evM: [715, 741],
  evB: [741, 770],
  med: [770, 1194],
  resA: [1194, 1220],
  resM: [1220, 1242],
  resB: [1242, 1262],
} as const;
const ancho = ([a, b]: readonly [number, number]) => b - a;
const TAM_RENGLON = 8;

function altoDeRenglon(doc: Doc, it: Item): number {
  doc.font("Helvetica").fontSize(TAM_RENGLON * K);
  const medida = (t: string | null | undefined, col: readonly [number, number]) =>
    t ? doc.heightOfString(t, { width: (ancho(col) - 6) * K }) / K : 0;
  const alto = Math.max(
    medida(it.etapa_actividad, COL.sec),
    medida(it.peligro, COL.desc),
    medida(it.riesgo, COL.riesgo),
    medida(it.medidas_control, COL.med)
  );
  // Nunca más que la tabla entera: lo que no cabe se corta con «…».
  return Math.min(Y_FIN_TABLA - Y_TABLA, Math.max(ALTO_RENGLON, alto + 8));
}

function cara1(
  doc: Doc,
  i: IpercParaPdf,
  formato: (typeof FORMATOS)[string],
  empresa: string,
  firmaSupervisor: FirmaParaPdf | null,
  items: Item[],
  primero: number,
  pagina: number,
  paginas: number
) {
  const lado = (t: string, x: number, y: number, w: number, h: number, o: OpcionesDeTexto = {}) =>
    texto(doc, t, x, y, w, h, o);

  // Cabecera: empresa, título, código y versión.
  celda(doc, empresa.toUpperCase(), 24, 3, 156, 40, {
    bold: true,
    size: 10,
    align: "center",
    color: "#1F4E79",
  });
  celda(doc, formato.titulo, 180, 3, 902, 40, {
    fill: NARANJA,
    bold: true,
    size: 24,
    align: "center",
  });
  caja(doc, 1082, 3, 180, 40);
  lado(`Código: ${formato.codigo}`, 1082, 4, 180, 10, { size: 7 });
  lado(`Versión: ${formato.version}`, 1082, 14, 180, 10, { size: 7 });
  lado(`Fecha Versión: ${formato.fechaVersion}`, 1082, 24, 180, 10, { size: 7 });
  lado(`Página ${pagina} de ${paginas}`, 1082, 34, 180, 9, { size: 7 });
  celda(doc, "ORDEN DE TRABAJO", 24, 43, 1238, 14, {
    fill: NARANJA,
    bold: true,
    size: 9.5,
    pad: 0,
    align: "center",
  });

  // Tarea y supervisor que autoriza.
  celda(doc, "NOMBRE DE LA TAREA O TRABAJO:", 24, 57, 156, 18, { bold: true, size: 8 });
  celda(doc, i.linea_base_proceso ?? i.tarea_especifica ?? "", 180, 57, 1082, 18, {
    size: 9,
    unaLinea: true,
  });
  celda(doc, "SUPERVISOR QUE AUTORIZA LA TAREA O TRABAJO:", 24, 75, 632, 13, {
    fill: CELESTE,
    bold: true,
    size: 8,
    align: "center",
  });
  celda(doc, "OBSERVACIÓN O RECOMENDACIÓN", 656, 75, 444, 13, {
    fill: CELESTE,
    bold: true,
    size: 8,
    align: "center",
  });
  celda(doc, "FIRMA", 1100, 75, 162, 13, { fill: CELESTE, bold: true, size: 8, align: "center" });
  celda(doc, i.estado === "aprobado" ? (i.aprobado_por_nombre ?? "") : "", 24, 88, 632, 14, {
    size: 9,
    align: "center",
  });
  // Lo que escribió quien autorizó (opcional) y su firma.
  celda(doc, i.estado === "aprobado" ? (i.observacion_supervisor ?? "") : "", 656, 88, 444, 14, {
    size: 6,
    pad: 2,
  });
  celda(doc, "", 1100, 88, 162, 14);
  if (i.estado === "aprobado" && firmaSupervisor)
    dibujarFirma(doc, firmaSupervisor, 1100, 88, 162, 14);

  // Lugar, área, fecha, clasificación, PETS y PETAR.
  celda(doc, "LUGAR:", 24, 102, 156, 33, { bold: true, size: 9, align: "center" });
  celda(doc, i.lugar ?? "", 180, 102, 247, 33, { size: 9, unaLinea: true });
  celda(doc, "ÁREA:", 427, 102, 48, 33, { bold: true, size: 9, align: "center" });
  celda(doc, i.area_frente ?? "", 475, 102, 315, 33, { size: 9, unaLinea: true });
  const f = partesDeFechaLima(i.creado_en);
  celda(doc, "FECHA:", 24, 135, 156, 17, { bold: true, size: 8.5, align: "center" });
  celda(doc, `${f.d} / ${f.m} / ${f.a}`, 180, 135, 610, 17, { size: 9 });

  const c = i.clasificacion;
  caja(doc, 790, 102, 472, 18);
  lado("CLASIFICAR LA TAREA:", 790, 102, 130, 18, { bold: true, size: 8.5 });
  lado("RUTINARIA", 920, 102, 60, 18, { bold: true, size: 8.5 });
  casilla(doc, 982, 105, 18, 12, c === "rutinaria");
  lado("NO RUTINARIA", 1008, 102, 80, 18, { bold: true, size: 8.5 });
  casilla(doc, 1090, 105, 18, 12, c === "no_rutinaria");
  lado("CRÍTICA", 1118, 102, 50, 18, { bold: true, size: 8.5 });
  casilla(doc, 1170, 105, 18, 12, c === "critica");
  celda(doc, "", 790, 120, 472, 15);
  lado("Indicar el PETS:", 790, 120, 90, 15, { bold: true, size: 8.5 });
  lado(i.pets ?? "", 880, 120, 380, 15, { size: 8.5, unaLinea: true });
  celda(doc, "", 790, 135, 472, 17);
  lado("Además del PETS requiere PETAR:", 790, 135, 190, 17, { bold: true, size: 8.5 });
  lado("SI", 985, 135, 20, 17, { bold: true, size: 8 });
  casilla(doc, 1005, 137, 28, 13, i.requiere_petar === true);
  lado("NO", 1060, 135, 20, 17, { bold: true, size: 8 });
  casilla(doc, 1085, 137, 28, 13, i.requiere_petar === false);

  // ¿Se revisó la matriz de línea base? Sale de que el IPERC parta de una línea base.
  celda(doc, "¿SE REVISÓ LA MATRIZ IPERC DE LINEA BASE?", 24, 152, 766, 16, {
    bold: true,
    size: 9,
    align: "center",
  });
  celda(doc, "", 790, 152, 472, 16);
  lado("SI", 805, 152, 20, 16, { bold: true, size: 8 });
  casilla(doc, 845, 154, 28, 12, !!i.linea_base_id);
  lado("NO", 1000, 152, 20, 16, { bold: true, size: 8 });
  casilla(doc, 1025, 154, 28, 12, !i.linea_base_id);

  // Equipos, herramientas y materiales.
  const campo = (
    rotulo: string,
    valor: string | null | undefined,
    x: number,
    w: number,
    anchoRotulo: number
  ) => {
    celda(doc, "", x, 168, w, 16);
    lado(rotulo, x, 168, anchoRotulo, 16, { bold: true, size: 8.5 });
    lado(valor ?? "", x + anchoRotulo, 168, w - anchoRotulo, 16, { size: 8, unaLinea: true });
  };
  campo("EQUIPOS:", i.equipos_usados, 24, 428, 55);
  campo("HERRAMIENTAS MANUALES/ELÉCTRICAS:", i.herramientas_usadas, 452, 340, 190);
  campo("MATERIALES/PRODUCTOS QUÍMICOS:", i.materiales_usados, 792, 470, 175);

  // Encabezado de la tabla de peligros.
  const cab = (t: string, sub: string, x: number, w: number) => {
    caja(doc, x, 184, w, 44);
    lado(t, x, 186, w, 12, { bold: true, size: 8, align: "center" });
    lado(sub, x, 198, w, 28, { size: 7, align: "center", color: ROJO, v: "top", pad: 2 });
  };
  celda(doc, "N°", COL.n[0], 184, ancho(COL.n), 44, {
    bold: true,
    size: 8,
    align: "center",
    pad: 0,
  });
  cab(
    "SECUENCIA DE PASOS DE LA TAREA",
    "¿Qué vamos a hacer? Indicando paso por paso",
    COL.sec[0],
    ancho(COL.sec)
  );
  cab("DESCRIPCIÓN DEL PELIGRO", "¿Qué nos podría causar daño?", COL.desc[0], ancho(COL.desc));
  cab(
    "RIESGO",
    "¿Qué cosa podría ir mal? ¿Cómo nos podría dañar el peligro?",
    COL.riesgo[0],
    ancho(COL.riesgo)
  );
  caja(doc, 690, 184, 80, 44);
  lado("EVALUACIÓN IPERC", 690, 188, 80, 10, { bold: true, size: 7, align: "center" });
  lado("(Riesgo Inicial)", 690, 198, 80, 10, { bold: true, size: 7, align: "center" });
  const letras = [
    [COL.evA, "A", ROJO],
    [COL.evM, "M", AMARILLO_MATRIZ],
    [COL.evB, "B", VERDE],
    [COL.resA, "A", ROJO],
    [COL.resM, "M", AMARILLO_MATRIZ],
    [COL.resB, "B", VERDE],
  ] as const;
  for (const [col, l, fill] of letras) {
    celda(doc, l, col[0], 214, ancho(col), 14, {
      fill,
      bold: true,
      size: 7,
      align: "center",
      pad: 0,
    });
  }
  caja(doc, 770, 184, 424, 44);
  lado("MEDIDAS DE CONTROL A IMPLEMENTAR", 770, 186, 424, 12, {
    bold: true,
    size: 8,
    align: "center",
  });
  lado(
    '¿Qué podemos hacer para controlar el riesgo? - Implementar antes del inicio de la tarea\n(Verifique si se requiere un CRSV "Controles de Riesgos Críticos que Salvan Vidas")',
    770,
    198,
    424,
    28,
    { size: 7, align: "center", color: ROJO, v: "top", pad: 2 }
  );
  caja(doc, 1194, 184, 68, 44);
  lado("Riesgo Residual", 1194, 188, 68, 20, { bold: true, size: 8, align: "center" });

  // Renglones de peligros; lo que sobra de la hoja queda en blanco, como el papel.
  let y = Y_TABLA;
  items.forEach((it, idx) => {
    const h = altoDeRenglon(doc, it);
    const o = { size: TAM_RENGLON, v: "top" as const, pad: 3 };
    celda(doc, String(primero + idx + 1), COL.n[0], y, ancho(COL.n), h, {
      size: 8,
      align: "center",
      pad: 0,
      v: "middle",
    });
    celda(doc, it.etapa_actividad ?? "", COL.sec[0], y, ancho(COL.sec), h, o);
    celda(doc, it.peligro, COL.desc[0], y, ancho(COL.desc), h, o);
    celda(doc, it.riesgo, COL.riesgo[0], y, ancho(COL.riesgo), h, o);
    celda(doc, it.medidas_control ?? "", COL.med[0], y, ancho(COL.med), h, o);
    for (const [prefijo, banda] of [
      ["ev", it.banda_inicial],
      ["res", it.banda_residual],
    ] as const) {
      for (const b of ["A", "M", "B"] as const) {
        const col = COL[`${prefijo}${b}` as keyof typeof COL];
        celda(doc, banda === b ? "X" : "", col[0], y, ancho(col), h, {
          bold: true,
          size: 10,
          align: "center",
          pad: 0,
        });
      }
    }
    y += h;
  });
  while (y < Y_FIN_TABLA - 1) {
    const h = Math.min(ALTO_RENGLON, Y_FIN_TABLA - y);
    for (const col of Object.values(COL)) caja(doc, col[0], y, ancho(col), h);
    y += h;
  }

  // Secuencia para controlar el peligro: líneas en blanco que se llenan a mano en la obra.
  lado("SECUENCIA  PARA CONTROLAR EL PELIGRO Y REDUCIR EL NIVEL DE RIESGO", 24, 735, 400, 10, {
    bold: true,
    size: 7.5,
    pad: 1,
  });
  lado("( Planificacion para controlar el Peligro y Riesgo)", 372, 735, 300, 10, {
    bold: true,
    size: 7.5,
    color: ROJO,
    pad: 1,
  });
  for (let n = 0; n < 4; n++) {
    celda(doc, `${n + 1}.-`, 24, 745 + n * 13.7, 666, 13.7, { size: 7, pad: 1 });
    celda(doc, `${n + 5}.-`, 690, 745 + n * 13.7, 572, 13.7, { size: 7, pad: 1 });
  }

  // Leyenda: nivel de riesgo, descripción y plazo.
  const filasLeyenda: [Banda, string, string, string, number][] = [
    ["B", "BAJO", "Riesgo Tolerable", "1 Mes", 25],
    [
      "M",
      "MEDIO",
      "Riesgo Tolerable; Iniciar medidas para eliminar o reducir el riesgo, evaluar si la acción se puede ejecutar de manera inmediata.",
      "0-72 Horas",
      25,
    ],
    [
      "A",
      "ALTO",
      "Riesgo Intolerable, requiere controles inmediatos. Si no se puede controlar el PELIGRO se paraliza los trabajos.",
      "0-24 Horas",
      34,
    ],
  ];
  celda(doc, "NIVEL DE RIESGO", 24, 803, 76, 15, { bold: true, size: 6, align: "center" });
  celda(doc, "DESCRIPCIÓN", 100, 803, 540, 15, { bold: true, size: 6, align: "center" });
  celda(doc, "PLAZO DE MEDIDA CORRECTIVA", 640, 803, 100, 15, {
    bold: true,
    size: 5,
    pad: 0,
    align: "center",
  });
  let yl = 818;
  for (const [banda, nombre, desc, plazo, h] of filasLeyenda) {
    celda(doc, banda, 24, yl, 40, h, {
      fill: COLOR_DE_BANDA[banda],
      bold: true,
      size: 11,
      align: "center",
      color: banda === "M" ? "#C00000" : "#FFF",
      pad: 0,
    });
    celda(doc, nombre, 64, yl, 36, h, { size: 7.5, align: "center", pad: 0 });
    celda(doc, desc, 100, yl, 540, h, { size: 8, align: "center" });
    celda(doc, plazo, 640, yl, 100, h, { size: 8, align: "center" });
    yl += h;
  }

  // La matriz 5×5: severidad (filas) por probabilidad (columnas).
  const xm = [907, 969, 1036, 1099, 1170, 1262];
  celda(doc, "PROBABILIDAD", 907, 803, 355, 15, { bold: true, size: 8.5, align: "center", pad: 0 });
  PROBABILIDADES.forEach((p, k) => {
    celda(doc, NOMBRE_DE_PROBABILIDAD[p], xm[k], 818, xm[k + 1] - xm[k], 15, {
      size: 6,
      align: "center",
      pad: 0,
    });
    celda(doc, p, xm[k], 833, xm[k + 1] - xm[k], 12, {
      bold: true,
      size: 8,
      align: "center",
      pad: 0,
    });
  });
  caja(doc, 793, 845, 14, 57);
  textoVertical(doc, "SEVERIDAD", 793, 845, 14, 57, 6);
  SEVERIDADES.forEach((s, fila) => {
    const yy = 845 + fila * 11.4;
    celda(doc, `${NOMBRE_DE_SEVERIDAD[s]}  ${s}`, 807, yy, 100, 11.4, {
      size: 7.5,
      align: "right",
      pad: 2,
    });
    PROBABILIDADES.forEach((p, k) => {
      const r = rankingDe(p, s);
      const fill = r <= 8 ? ROJO : r <= 15 ? AMARILLO_MATRIZ : VERDE;
      celda(doc, String(r), xm[k], yy, xm[k + 1] - xm[k], 11.4, {
        fill,
        bold: true,
        size: 7.5,
        align: "center",
        pad: 0,
        color: r <= 8 ? "#FFF" : "#000",
      });
    });
  });
}

// ─── Cara 2 ──────────────────────────────────────────────────────────────────

const REGLAS_DE_ORO = [
  "1. En todo trabajo se requiere identificar los peligros, evaluar y controlar los riesgos hasta que se pueda realizar la tarea de manera segura y en cumplimiento de nuestros procedimientos y estándares.",
  "2. Es obligatorio el bloqueo y señalización donde exista el riesgo de liberación inesperada de cualquier tipo de energía.",
  "3. Para todo trabajo y operación de equipos se requiere estar previamente capacitado y autorizado.",
  "4. Es obligatorio seguir los procedimientos escritos de trabajo así como todos los avisos, señales o advertencias de seguridad. Su incumplimiento se considera falta grave.",
  "5. Está prohibido retirar o inhabilitar sin autorización las guardas o cualquier dispositivo de seguridad (advertencia, detección o protección)",
  "6. Se deben respetar los límites de velocidad, así como las normas contenidas en el Reglamento Interno de Tránsito y las políticas de equipos móviles y uso de celulares.",
  "7. Todos los incidentes, con o sin lesión, y accidentes deben ser reportados de manera veraz e inmediata a Centro de Control.",
  "8. Todo trabajador tiene la obligación de detener los trabajos inseguros y paralizar las operaciones o labores en situaciones de alto riesgo hasta que se haya eliminado o controlado dicha situación",
  "9. No ingresar al trabajo bajo influencia de alcohol ni de drogas, ni tampoco introducir dichos productos a la unidad minera.",
];
const EJEMPLOS_DE_PELIGROS = [
  "Operar un Equipo Pesado",
  "Operar equipo liviano",
  "Uso de equipos de izaje",
  "Electricidad",
  "Trabajo en altura",
  "Chispas de soldadura",
  "Uso de material peligroso",
  "Rocas sueltas",
  "Fajas, polines",
  "Espacio Confinado",
];
const EJEMPLOS_DE_RIESGOS = [
  "Perdida de control",
  "Colisión con otro equipo",
  "Objetos en altura",
  "vías y accesos",
  "Caída de más de 1.8m",
  "Incendios",
  "Ruido",
  "Fatiga y somnolencia",
  "Liberación de energía",
  "Atmósfera peligrosa",
];
const JERARQUIA =
  "1.Eliminación: del Riesgo o eliminar la actividad peligrosa  2.Sustitución: Cambiar equipo, producto, proceso, etc. por otro menos peligroso  3.Ingeniería: Rediseño del lugar o proceso para controlar la exposición o contacto. Cambio de tecnología o método de trabajo  4.Administrativo: Proveer procedimiento, supervisión, entrenamiento, reglas, turnos  5.EPPs: dar equipos de protección, capacitar en su uso correcto / Control de mayor eficacia a menor eficacia.";

/** Los textos impresos de PETAR y EPP: el del papel (más corto que el de la pantalla). */
const ROTULO_PETAR: Record<string, string> = {
  caliente: "Caliente",
  altura: "Altura",
  espacio_confinado: "Esp. Confinado",
  bloqueo_senalizacion: "Bloqueo y Señaliza.",
  excavaciones_zanjas: "Excavaciones / Zanjas",
  izaje: "Izaje",
  espejo_de_agua: "Ingreso Espejo de Agua",
  tarea_critica_area: "Tarea crítica del área",
  otros: "Otros :",
};
const EPP_IZQUIERDA = [
  "casco",
  "lentes",
  "tapon_oidos",
  "respirador",
  "filtros_cartuchos",
  "guantes",
  "careta_facial",
  "careta_soldar",
  "zapato_seguridad",
];
const EPP_DERECHA = ["tyvek", "botas_pvc", "arnes", "linea_vida", "barbiquejo", "ropa_trabajo"];

function cara2(
  doc: Doc,
  i: IpercParaPdf,
  firma: FirmaParaPdf | null,
  firmaSupervisor: FirmaParaPdf | null,
  firmantes: FirmanteParaPdf[],
  pagina: number,
  paginas: number
) {
  const grupo = (id: string) => [...GRUPOS_SIEMPRE, GRUPO_PETAR].find((g) => g.id === id)!;
  const textoDe = (g: string, c: string) => grupo(g).conceptos.find((x) => x.id === c)!.texto;
  const v = i.verificacion;
  const otros = (g: string) => i.verificacion_otros?.[g]?.trim();
  /** Dos casillas Sí/No marcadas según lo respondido. */
  const sino = (
    g: string,
    c: string,
    xSi: number,
    xNo: number,
    y: number,
    h: number,
    w: number
  ) => {
    const r = respuesta(v, g, c);
    casilla(doc, xSi, y, w, h, r === true);
    casilla(doc, xNo, y, w, h, r === false);
  };

  celda(
    doc,
    "Comprendo la instrucción y soy responsable de cumplir con lo indicado para esta actividad.",
    75,
    35,
    1155,
    26,
    { fill: AMARILLO, bold: true, size: 15, pad: 85 }
  );
  texto(doc, `Página ${pagina} de ${paginas}`, 1000, 35, 225, 26, {
    bold: true,
    size: 14,
    align: "right",
  });

  // Encabezados.
  celda(doc, "REGLAS DE ORO", 75, 61, 352, 31, { fill: NARANJA, bold: true, size: 17 });
  celda(doc, "RIESGOS CRÍTICOS", 427, 61, 194, 31, { bold: true, size: 15, align: "center" });
  celda(doc, "PETAR", 621, 61, 182, 31, { bold: true, size: 15, align: "center" });
  celda(doc, "VERIFICACIÓN DEL EPP", 803, 61, 287, 31, { bold: true, size: 15, align: "center" });
  celda(doc, "HERRAMIENTAS Y EQUIPOS", 1090, 61, 140, 31, {
    bold: true,
    size: 12,
    align: "center",
  });

  // Reglas de oro.
  caja(doc, 75, 92, 352, 371);
  const pesos = [1.35, 1.15, 0.9, 1.05, 0.95, 0.95, 1.3, 1.2, 1.1];
  const suma = pesos.reduce((a, b) => a + b, 0);
  let yr = 92;
  REGLAS_DE_ORO.forEach((r, k) => {
    const h = (371 * pesos[k]) / suma;
    celda(doc, r, 75, yr, 352, h, { size: 7.5 });
    yr += h;
  });

  // Riesgos críticos: 16 renglones con Sí/No.
  const criticos = grupo("riesgos_criticos").conceptos;
  rotulosSiNo(doc, 579, 599, 20, 92);
  const hc = 357 / criticos.length;
  criticos.forEach((c, k) => {
    const y = 106 + k * hc;
    celda(doc, `${k + 1}. ${c.texto}`, 427, y, 152, hc, { size: 7.5 });
    sino("riesgos_criticos", c.id, 579, 599, y, hc, 20);
  });

  // PETAR.
  rotulosSiNo(doc, 765, 784, 19, 92);
  const hp = 166 / GRUPO_PETAR.conceptos.length;
  GRUPO_PETAR.conceptos.forEach((c, k) => {
    const y = 106 + k * hp;
    const rotulo =
      c.id === "otros" ? `${ROTULO_PETAR.otros} ${otros("petar") ?? ""}` : ROTULO_PETAR[c.id];
    celda(doc, rotulo, 621, y, 144, hp, { size: 7.5 });
    sino("petar", c.id, 765, 784, y, hp, 19);
  });

  // EPP, en dos columnas.
  rotulosSiNo(doc, 905, 925, 20, 92);
  rotulosSiNo(doc, 1048, 1068, 20, 92);
  const he = 166 / EPP_IZQUIERDA.length;
  EPP_IZQUIERDA.forEach((c, k) => {
    const y = 106 + k * he;
    celda(doc, textoDe("epp", c), 803, y, 102, he, { size: 7.5 });
    sino("epp", c, 905, 925, y, he, 20);
  });
  for (let k = 0; k < EPP_IZQUIERDA.length; k++) {
    const y = 106 + k * he;
    const c = EPP_DERECHA[k];
    celda(doc, c ? textoDe("epp", c) : "", 946, y, 102, he, { size: 7.5 });
    if (c) sino("epp", c, 1048, 1068, y, he, 20);
    else {
      casilla(doc, 1048, y, 20, he, false);
      casilla(doc, 1068, y, 20, he, false);
    }
  }

  // Herramientas y equipos (con su línea «Otros :»).
  rotulosSiNo(doc, 1195, 1212, 17, 92, "Si");
  const herr = grupo("herramientas_equipos").conceptos;
  for (let k = 0; k < 6; k++) {
    const c = herr[k];
    const y = 106 + k * (166 / 6);
    const rotulo = !c
      ? ""
      : c.id === "otros"
        ? `Otros : ${otros("herramientas_equipos") ?? ""}`
        : c.texto;
    celda(doc, rotulo, 1090, y, 105, 166 / 6, { size: 7.5 });
    if (c) sino("herramientas_equipos", c.id, 1195, 1212, y, 166 / 6, 17);
    else {
      casilla(doc, 1195, y, 17, 166 / 6, false);
      casilla(doc, 1212, y, 18, 166 / 6, false);
    }
  }

  // Orden y limpieza.
  celda(doc, "ORDEN Y LIMPIEZA", 621, 272, 182, 18, { bold: true, size: 13, align: "center" });
  rotulosSiNo(doc, 765, 784, 19, 291);
  const orden = grupo("orden_limpieza").conceptos;
  const ho = 158 / orden.length;
  orden.forEach((c, k) => {
    const y = 305 + k * ho;
    celda(
      doc,
      c.id === "otros" ? `Otros : ${otros("orden_limpieza") ?? ""}` : c.texto,
      621,
      y,
      144,
      ho,
      { size: 7.5 }
    );
    sino("orden_limpieza", c.id, 765, 784, y, ho, 19);
  });

  // Ejemplos de peligros y de riesgos, y emergencias.
  celda(doc, "EJEMPLO DE PELIGROS", 803, 272, 143, 18, {
    fill: NARANJA,
    bold: true,
    size: 11,
    align: "center",
  });
  celda(doc, "EJEMPLO DE RIESGOS", 946, 272, 144, 18, {
    fill: NARANJA,
    bold: true,
    size: 11,
    align: "center",
  });
  celda(doc, "EMERGENCIAS", 1090, 272, 140, 18, {
    fill: AMARILLO,
    bold: true,
    size: 13,
    align: "center",
    color: ROJO,
  });
  const hx = 245 / 10;
  EJEMPLOS_DE_PELIGROS.forEach((t, k) => {
    celda(doc, `${k + 1}. ${t}`, 803, 290 + k * hx, 143, hx, { size: 7.5 });
    celda(doc, `${k + 1}. ${EJEMPLOS_DE_RIESGOS[k]}`, 946, 290 + k * hx, 144, hx, { size: 7.5 });
  });
  caja(doc, 1090, 290, 140, 245, { fill: AMARILLO });
  texto(doc, "CENTRO DE CONTROL", 1090, 318, 140, 14, { bold: true, size: 8, align: "center" });
  texto(doc, "Teléfono (044)60-4300\nAnexo 0\nCel.: 949356609", 1090, 332, 140, 40, {
    size: 8,
    align: "center",
    v: "top",
    pad: 0,
  });
  texto(doc, "Radio:  Emergencias Canal 7", 1090, 374, 140, 12, {
    bold: true,
    size: 7.5,
    align: "center",
    pad: 0,
  });
  texto(
    doc,
    '-Diga "Esta llamada es una emergencia" e identifíquese, empresa.\n-Indique el tipo de emergencia\n-Indique su ubicación.\n- Indique víctimas, cantidad y condición.',
    1090,
    388,
    140,
    100,
    { bold: true, size: 7.5, align: "center", v: "top", pad: 2 }
  );

  // Jerarquía de controles.
  celda(doc, "JERARQUIA DE CONTROLES", 75, 463, 728, 17, {
    fill: NARANJA,
    bold: true,
    size: 11,
    align: "center",
  });
  celda(doc, JERARQUIA, 75, 480, 728, 55, { size: 8.5, v: "top", pad: 4 });

  // Trabajadores que ejecutan la tarea: la persona que llenó el IPERC, con su firma y la hora.
  celda(doc, "Datos de los Trabajadores que ejecutan la tarea", 75, 535, 1155, 18, {
    fill: AMARILLO,
    bold: true,
    size: 10.5,
  });
  const cabeza = (t: string, x: number, w: number) =>
    celda(doc, t, x, 553, w, 19, { bold: true, size: 10, align: "center", pad: 0 });
  cabeza("", 75, 16);
  cabeza("Nombres y Apellidos", 91, 260);
  cabeza("Cargo", 351, 116);
  cabeza("Firma", 467, 131);
  cabeza("Hora", 598, 88);
  cabeza("", 686, 22);
  cabeza("Nombres y Apellidos", 708, 255);
  cabeza("Cargo", 963, 96);
  cabeza("Firma", 1059, 81);
  cabeza("Hora", 1140, 90);
  const hr = 201 / 10;
  for (let k = 0; k < 10; k++) {
    const y = 572 + k * hr;
    celda(doc, String(k + 1), 75, y, 16, hr, { size: 8, pad: 1 });
    celda(doc, k === 0 ? i.usuario_nombre : "", 91, y, 260, hr, { size: 8 });
    celda(doc, "", 351, y, 116, hr);
    celda(doc, "", 467, y, 131, hr);
    celda(doc, "", 598, y, 88, hr);
    celda(doc, String(k + 11), 686, y, 22, hr, { size: 8, pad: 1 });
    celda(doc, "", 708, y, 255, hr);
    celda(doc, "", 963, y, 96, hr);
    celda(doc, "", 1059, y, 81, hr);
    celda(doc, "", 1140, y, 90, hr);
  }
  if (firma) {
    const y = 572;
    dibujarFirma(doc, firma, 467, y, 131, hr);
    texto(doc, partesDeFechaLima(firma.firmado_en).hora, 598, y, 88, hr, {
      size: 8,
      align: "center",
    });
  }
  // Los compañeros que firmaron desde su celular, del renglón 2 al 20 (10 a la izquierda, 10 a la derecha).
  firmantes.slice(0, RENGLONES_DE_TRABAJADORES - 1).forEach((f, n) => {
    const renglon = n + 1;
    const derecha = renglon >= 10;
    const y = 572 + (derecha ? renglon - 10 : renglon) * hr;
    const [xNombre, wNombre, xFirma, wFirma, xHora, wHora] = derecha
      ? [708, 255, 1059, 81, 1140, 90]
      : [91, 260, 467, 131, 598, 88];
    texto(doc, f.nombre, xNombre, y, wNombre, hr, { size: 8, pad: 4 });
    dibujarFirma(doc, f, xFirma, y, wFirma, hr);
    texto(doc, partesDeFechaLima(f.firmado_en).hora, xHora, y, wHora, hr, {
      size: 8,
      align: "center",
    });
  });

  // Supervisores: quien aprobó, con la hora, su medida correctiva (si escribió una) y su firma.
  celda(doc, "Datos de los Supervisores", 75, 773, 1155, 20, {
    fill: AMARILLO,
    bold: true,
    size: 10.5,
  });
  celda(doc, "Hora", 75, 793, 168, 16, { bold: true, size: 10, align: "center", pad: 0 });
  celda(doc, "Nombre del Supervisor", 243, 793, 480, 16, {
    bold: true,
    size: 10,
    align: "center",
    pad: 0,
  });
  celda(doc, "Medida Correctiva", 723, 793, 345, 16, {
    bold: true,
    size: 10,
    align: "center",
    pad: 0,
  });
  celda(doc, "Firma", 1068, 793, 162, 16, { bold: true, size: 10, align: "center", pad: 0 });
  const aprobado = i.estado === "aprobado" && i.aprobado_por_nombre;
  for (let k = 0; k < 3; k++) {
    const y = 809 + k * 22;
    celda(
      doc,
      k === 0 && aprobado && i.aprobado_en ? partesDeFechaLima(i.aprobado_en).hora : "",
      75,
      y,
      168,
      22,
      { size: 8, align: "center" }
    );
    celda(doc, k === 0 && aprobado ? (i.aprobado_por_nombre ?? "") : "", 243, y, 480, 22, {
      size: 8,
    });
    celda(doc, k === 0 && aprobado ? (i.medida_correctiva ?? "") : "", 723, y, 345, 22, {
      size: 7,
      pad: 3,
    });
    celda(doc, "", 1068, y, 162, 22);
    if (k === 0 && aprobado && firmaSupervisor)
      dibujarFirma(doc, firmaSupervisor, 1068, y, 162, 22);
  }
}

/** El IPERC impreso con el formato de la mina de la versión con que se llenó. */
export function pdfDeIpercFormato(
  i: IpercParaPdf,
  empresa: string,
  firma: FirmaParaPdf | null,
  /** La firma de quien aprobó: se imprime en «Supervisor que autoriza» y en la tabla de supervisores. */
  firmaSupervisor: FirmaParaPdf | null = null,
  /** Los compañeros que ya firmaron, en el orden en que se les pidió. */
  firmantes: FirmanteParaPdf[] = []
): Promise<Buffer> {
  const formato = FORMATOS[i.formato_version ?? ""];
  if (!formato) {
    return Promise.reject(new Error(`No hay hoja para el formato «${i.formato_version}»`));
  }
  return armarPdf(
    (doc) => {
      doc.info.Title = `IPERC #${i.id} · ${formato.codigo} v${formato.version}`;
      doc.info.Subject = fechaHoraLima(i.creado_en);
      const hojas = repartirEnHojas(doc, i.items ?? []);
      const paginas = hojas.length + 1;
      let impresos = 0;
      hojas.forEach((items, k) => {
        if (k > 0) doc.addPage();
        cara1(doc, i, formato, empresa, firmaSupervisor, items, impresos, k + 1, paginas);
        impresos += items.length;
      });
      doc.addPage();
      cara2(doc, i, firma, firmaSupervisor, firmantes, paginas, paginas);
    },
    { horizontal: true, margen: 0 }
  );
}
