/**src/modules/combutible/combustible.controller.ts */

import { pestanaPermitida } from "../../server/services/permisosPestanas.service";
import { Request, Response } from "express";
import { withTenant } from "../../server/config/database";
import { SQL_EMPRESA_TIENE_FLOTA } from "../../server/shared/utils/modulosEmpresa";
import { tieneModulo, tieneUnidades } from "../../server/shared/utils/modulos";
import { getTenantId } from "../../server/shared/utils/request";
import { parsePaginacion, armarRespuestaPaginada } from "../../server/shared/utils/pagination";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import {
  registrarAuditoria,
  listarAuditoriaService,
} from "../../server/services/platformAudit.service";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { logger } from "../../server/config/logger";
import {
  enviarCorreoAlertaHueco,
  type PapelDeAlerta,
  enviarCorreoAlertaAnulacion,
  enviarCorreoLecturaAnulada,
  enviarCorreoAlertaSobredespacho,
  enviarCorreoAlertaMedidor,
  enviarCorreoTotalizador,
  enviarCorreoAlertaNivelBajo,
  enviarCorreoAlertaDescuadre,
  enviarCorreoAlertaDescuadreCiclo,
  enviarCorreoVigilanciaReducida,
  enviarCorreoTopeDiario,
  enviarCorreoAlertaDescuadreVentana,
  enviarCorreoValeRetroactivo,
  enviarCorreoValeRecargado,
  enviarCorreoLecturaRetroactiva,
  enviarCorreoVarillaExacta,
  enviarCorreoRecepcionAnulada,
  enviarCorreoRecepcionDiscrepante,
  enviarCorreoRecepcionRetroactiva,
  enviarCorreoConsumoExcedido,
  enviarCorreoPrecintoAlterado,
  enviarCorreoPrecintoReemplazado,
  enviarCorreoSobrestockRecepcion,
  enviarCorreoValeFueraDeOrden,
  enviarCorreoDespachoTardio,
  enviarCorreoTanquetaSobregirada,
  enviarCorreoRetornoConDiferencia,
  enviarCorreoValeExcedeTanque,
  // Urea: los cuatro de 0092 que nunca se habían enganchado y los dos de 0117.
  enviarCorreoUreaEquipoNoHabilitado,
  enviarCorreoUreaRatioExcedido,
  enviarCorreoUreaDescuadreConteo,
  enviarCorreoUreaConteoAlterado,
  enviarCorreoUreaStockBajo,
  enviarCorreoUreaLitrosCorregidos,
  enviarCorreoUreaStockExcedido,
  enviarCorreoUreaConteoRecargado,
  enviarCorreoUreaPrecioFueraDeCatalogo,
} from "./combustibleAlertas.mailer";
import type {
  CrearCompraRutaInput,
  RegistrarLecturaCombustibleInput,
  CrearTanqueCombustibleInput,
  ActualizarTanqueCombustibleInput,
  CargaMasivaTanquesCombustibleInput,
  AnularLecturaCombustibleInput,
  CrearDespachoCombustibleInput,
  TrasladarCisternaInput,
  CisternasListadoQuery,
  CrearCompraCisternaInput,
  AnularCompraCisternaInput,
  VincularCompraCisternaInput,
  ToleranciaCompraCisternaInput,
  CrearGrifoCombustibleInput,
  ActualizarGrifoCombustibleInput,
  CrearPreciosCombustibleMasivoInput,
  AnularPrecioCombustibleInput,
  CrearRecepcionCombustibleInput,
  AnularRecepcionCombustibleInput,
  ValidarRecepcionCombustibleInput,
  AnularDespachoCombustibleInput,
  BajaValesCombustibleInput,
  DeshacerBajaValesCombustibleInput,
  SubirComprobanteCompraInput,
  MarcarAlertasLeidasCombustibleInput,
  BajaTanqueCombustibleInput,
  ResolverAlertaCombustibleInput,
  ConfigCombustibleInput,
  KardexCombustibleQuery,
  PeriodoHistorialCombustibleQuery,
  UltimoMedidorEquipoQuery,
  CrearConteoUreaInput,
  AnularConteoUreaInput,
  CrearPresentacionUreaInput,
  ActualizarPresentacionUreaInput,
  EliminarPresentacionUreaInput,
  CorregirLitrosUreaInput,
  CrearPrecioUreaInput,
  CrearPuntoPrecintoInput,
  CrearSurtidorInput,
  ActualizarSurtidorInput,
  ConectarSurtidorInput,
  MotivoSurtidorInput,
  CalibracionSurtidorInput,
  CambiarPrecintoInput,
  BajaPuntoPrecintoInput,
  CrearTanquetaInput,
  ActualizarTanquetaInput,
  AsignarTanquetaInput,
  RetornoTanquetaInput,
  DevolverTanquetaAlPozoInput,
  KardexTanquetaQuery,
} from "../../server/schemas/combustible.schema";
import {
  MENSAJE_SERIE,
  SERIE_VALIDA,
  TIPOS_COMBUSTIBLE,
} from "../../server/schemas/combustible.schema";
import type { MoverDeGrifoInput } from "../../server/schemas/sedes.schema";
import { armarCsv } from "../../server/shared/utils/csv.util";
import {
  armarXlsx,
  CONTENT_TYPE_XLSX,
  letraColumna,
  type CeldaXlsx,
  type HojaXlsx,
} from "../../server/shared/utils/xlsx.util";
import { sanearNombreArchivo } from "../../server/services/documentStorage";
import {
  CombustibleService,
  EstadoSoloEnProveedoresError,
  RecepcionExcedeCapacidadError,
  uuidDerivado,
  type ExcedenteRepartido,
} from "./combustible.service";
import { ESTADOS_ALERTAS } from "./combustible.repository";
import type { EstadoAlertas, FiltrosAlertas } from "./combustible.repository";
import * as surtidores from "./surtidores.service";
import * as compras from "./comprasCisterna.service";
import * as tanquetas from "./tanquetas.service";
import { esPerfilConTanqueta } from "./tanquetasPorPerfil";
import { revisarValesDeTalonario } from "./valesDeTalonario";
import type { GrupoDeAlerta } from "./alertasPorModulo";
import * as viajes from "./viajes.service";
import { alcanceDe, ambitoDe, grifoDeAlertas, grifosDelFiltro } from "./alcance";

const service = new CombustibleService();

// ====================== DETALLE DE CALIBRACIÓN (.xlsx) ======================
//
// Lo que tiene que lograr este archivo, en palabras de Kenif: "que sea lo más
// detallado posible, para que el tenant lo pueda entender". El punto de
// partida fue una etiqueta -- "Sugerencia: 14.5% (27 mediciones, promedio
// 1.93% ± 6.27%)" -- que al desarrollador del sistema le costó varios días de
// preguntas descifrar. Por eso cada hoja:
//
//  1. Desarma CADA fila en su cuenta (nivel anterior − despachos + recepciones
//     = teórico; medido − teórico = diferencia), con fórmulas.
//  2. Explica cada columna en una leyenda, arriba de la tabla.
//  3. Pone al lado de cada resultado qué significa, en palabras.
//  4. Compara el umbral de HOY contra la sugerencia, en tramos concretos: la
//     pregunta que importa no es "cuánto da la fórmula" sino "qué dejaría de
//     alertar si la acepto".
//  5. Termina con un veredicto automático.

type FormatoColumnaCalibracion = "decimal" | "entero" | "texto";

interface ColumnaCalibracion {
  encabezado: string;
  explicacion: string;
  formato: FormatoColumnaCalibracion;
}

/** Una celda de contexto: dato, o fórmula. En las fórmulas, `{n}` es la celda
 *  de la columna de contexto n (1 = la primera) en ESTA fila. Así la cuenta de
 *  cada fila se escribe sin conocer las letras: `{3}-{4}+{5}`. */
type CeldaContexto = string | number | null | { formula: string };

interface FilaCalibracion {
  contexto: CeldaContexto[];
  /** El número que entra en la estadística, o su fórmula (con `{n}`). */
  valor: number | { formula: string };
  observacion?: string;
}

interface OpcionesHojaCalibracion {
  nombre: string;
  titulo: string;
  queEsCadaFila: string;
  /** Qué es cada fila, en plural, para los rótulos del conteo ("tramos",
   *  "ciclos cerrados"): "filas" o "mediciones" a secas no dicen si el mínimo
   *  de 10 se cuenta en tramos o en ciclos, y en la hoja de ciclo se confunde. */
  queCuenta: string;
  cabecera: { codigo: string; nombre: string; capacidad: number; unidad: string };
  /** Lo que el tanque tiene configurado HOY para este control: el par
   *  entero, porque la tolerancia es la suma de los dos y mostrar uno solo
   *  sería mostrar media cuenta. null = sin configurar. */
  pisoHoy: string | number | null;
  pctHoy: string | number | null;
  /** La unidad de la cuenta: la del tanque (litros o galones). Desde 0101
   *  ninguna hoja trabaja en porcentaje -- el porcentaje es uno de los dos
   *  resultados, no la unidad en la que se mide la muestra. */
  unidadValor: string;
  columnas: ColumnaCalibracion[];
  columnaValor: { encabezado: string; explicacion: string };
  filas: FilaCalibracion[];
  /** El movimiento de cada fila, en el mismo orden que `filas`: es la base
   *  del porcentaje y la variable contra la que se ajusta la recta. */
  movimientos: number[];
  /** La ventana suma CON SIGNO: ver el comentario de `calibrarPar`. */
  conSigno?: boolean;
  /** Para la ventana: el porcentaje ya calculado por el balance, que no se
   *  vuelve a estimar acá. */
  pctFijo?: number;
}

const dec = (celda: { valor?: number | string | null; formula?: string }, negrita = false) =>
  ({ ...celda, formato: "decimal", negrita }) as CeldaXlsx;
const ent = (celda: { valor?: number | string | null; formula?: string }, negrita = false) =>
  ({ ...celda, formato: "entero", negrita }) as CeldaXlsx;
const titulo = (texto: string): CeldaXlsx => ({ valor: texto, negrita: true });
/** Un rótulo con su explicación en una NOTA de la celda, no en una columna
 *  al lado: escrita junto a los números la planilla parecía un borrador (lo
 *  pidió Kenif). La nota aparece al pasar el mouse por el rótulo. */
const concepto = (texto: string, nota: string): CeldaXlsx => ({
  valor: texto,
  negrita: true,
  nota,
});

/** Filas fijas de la cabecera: las fórmulas de más abajo apuntan a ellas. */
const FILA_CAPACIDAD = 5;
const FILA_PISO_HOY = 6;
const FILA_PCT_HOY = 7;

/** Título, tanque, capacidad y el par configurado hoy, más la fila en blanco
 *  que separa la cabecera de la tabla. */
function cabeceraDeCalibracionPar(o: OpcionesHojaCalibracion): CeldaXlsx[][] {
  const piso = o.pisoHoy === null ? null : Number(o.pisoHoy);
  const pct = o.pctHoy === null ? null : Number(o.pctHoy);
  return [
    [titulo(o.titulo)],
    [o.queEsCadaFila],
    [],
    [titulo("Tanque"), `${o.cabecera.codigo} -- ${o.cabecera.nombre}`],
    [
      concepto(`Capacidad (${o.cabecera.unidad})`, "Cuánto le cabe al tanque."),
      ent({ valor: o.cabecera.capacidad }),
    ],
    [
      concepto(
        `Piso configurado hoy (${o.cabecera.unidad})`,
        "La parte FIJA de la tolerancia que tiene cargada hoy la ficha: cubre el error de la varilla, que no depende de cuánto se movió."
      ),
      // Texto y no 0 cuando no hay nada configurado: 0 es tolerancia cero de
      // verdad (alerta por cualquier litro) y "sin configurar" es no vigilar.
      piso !== null ? dec({ valor: piso }) : "sin configurar",
    ],
    [
      concepto(
        "Porcentaje configurado hoy (%)",
        "La parte PROPORCIONAL: se aplica sobre lo que se movió en cada período, y cubre el error de los medidores."
      ),
      pct !== null ? dec({ valor: pct }) : "sin configurar",
    ],
    [],
  ];
}

/** Las celdas de una fila de la muestra hasta el valor inclusive: el número de
 *  fila, las columnas de contexto y el valor que entra en la estadística. */
function celdasDeLaMuestra(
  o: OpcionesHojaCalibracion,
  f: FilaCalibracion,
  indice: number,
  fila: number
): CeldaXlsx[] {
  const expandir = (formula: string) =>
    formula.replace(/\{(\d+)\}/g, (_, i: string) => `${letraColumna(Number(i))}${fila}`);

  const celdas: CeldaXlsx[] = [ent({ valor: indice + 1 })];
  f.contexto.forEach((c, j) => {
    const formato = o.columnas[j].formato;
    if (c !== null && typeof c === "object") {
      const conFormula = { formula: expandir(c.formula) };
      celdas.push(formato === "entero" ? ent(conFormula) : dec(conFormula));
    } else if (formato === "texto" || typeof c === "string" || c === null) {
      celdas.push(c);
    } else {
      celdas.push(formato === "entero" ? ent({ valor: c }) : dec({ valor: c }));
    }
  });
  celdas.push(
    typeof f.valor === "number"
      ? dec({ valor: f.valor })
      : dec({ formula: expandir(f.valor.formula) })
  );
  return celdas;
}

/** Aviso para la fila cuyo tramo termina en la lectura `inicial` del alta.
 *  Esa lectura no es una medición de cancha: es el número que se escribió al
 *  registrar el tanque. Si quedó al final de la historia (se cargó historial
 *  con fecha anterior al alta), el tramo contra ella es basura y puede dominar
 *  toda la estadística -- en el tenant redteam aportaba el 82 % de la varianza. */
const OBSERVACION_LECTURA_INICIAL =
  "Lectura inicial del alta del tanque: es el nivel que se escribió al registrarlo, no una " +
  "medición de cancha. Si quedó al final de la historia es porque se cargó historial con fecha " +
  "anterior al alta, y esta fila NO refleja el comportamiento del tanque: conviene eliminarla " +
  "antes de mirar la sugerencia.";

const fechaLima = (d: string | Date) =>
  new Date(d).toLocaleString("es-PE", { timeZone: "America/Lima" });

/** LA HOJA DE CALIBRACIÓN, reproduciendo EXACTAMENTE el ajuste del servicio
 *  (`CombustibleService.ajusteLineal` + `calibrarPar`). Si el archivo diera
 *  otro número que la pantalla, no serviría para explicarla -- y explicarla
 *  es todo lo que este archivo hace.
 *
 *  Reemplaza a las dos hojas anteriores (una por umbral, más otra para la
 *  ventana). Desde 0101 hay UN par (piso, %) para el balance del tanque, que
 *  sirve para el tramo y para el ciclo, así que tampoco hay una hoja de ciclo:
 *  la cuenta es la misma, cambia cuánto movimiento suma cada control.
 *
 *  La cuenta de la hoja, columna por columna:
 *
 *      y            = |diferencia|  (o la diferencia con signo, en la ventana)
 *      pendiente    = SLOPE(y, movimiento), a 0 si es negativa o si los
 *                     tramos son todos del mismo tamaño
 *      corte        = promedio(y) − pendiente × promedio(movimiento)
 *      residuo      = y − (corte + pendiente × movimiento)
 *      desviación   = √(Σ residuo² / grados de libertad)
 *      PISO         = máx(1 % de la capacidad, corte + 2 × desviación)
 *      %            = pendiente × 100
 */
function hojaDeCalibracionPar(o: OpcionesHojaCalibracion): HojaXlsx {
  const u = o.unidadValor;
  const k = o.columnas.length;
  const conSigno = o.conSigno === true;
  const hayUmbral = o.pisoHoy !== null;

  // Columnas: A = #, B.. = contexto, y después las fijas.
  const cValor = letraColumna(1 + k);
  const cY = letraColumna(2 + k);
  const cMov = letraColumna(3 + k);
  const cAjuste = letraColumna(4 + k);
  const cResiduo = letraColumna(5 + k);

  const filas = cabeceraDeCalibracionPar(o);

  const encabezados: { encabezado: string; explicacion: string }[] = [
    { encabezado: "#", explicacion: "Número de fila." },
    ...o.columnas,
    o.columnaValor,
    {
      encabezado: conSigno ? "Valor para la cuenta (con signo)" : "Valor para la cuenta (absoluto)",
      explicacion: conSigno
        ? "La diferencia tal cual, con su signo. La ventana suma con signo a propósito: un error de varilla se cancela entre tramos, un robo se acumula siempre para el mismo lado."
        : "La diferencia sin signo. Para medir la precisión del tanque, un sobrante de 500 revela lo mismo que un faltante de 500.",
    },
    {
      encabezado: `Movimiento (${u})`,
      explicacion:
        "Lo que pasó por los medidores en ese período: despachos + recepciones. Se SUMAN, no se restan: el error de medir una entrada no se compensa con el de medir una salida.",
    },
    {
      encabezado: `Lo que predice la recta (${u})`,
      explicacion:
        "Cuánto error esperaríamos en una fila que movió eso: corte + pendiente × movimiento.",
    },
    {
      encabezado: `Residuo (${u})`,
      explicacion:
        "Lo que la recta NO explica en esa fila. Es la columna donde se buscan los valores raros: una fila puede tener una diferencia grande y ser normal, si movió mucho.",
    },
    {
      encabezado: "¿Alerta con la configuración de hoy?",
      explicacion:
        "SÍ si la diferencia de esa fila supera la tolerancia de hoy para SU movimiento (piso + % × movimiento).",
    },
    {
      encabezado: "¿Alertaría con la sugerencia?",
      explicacion:
        "SÍ si la supera con el par sugerido. Las que dicen SÍ en la columna anterior y quedan vacías acá son las que dejarían de alertar.",
    },
    { encabezado: "Observación", explicacion: "Avisos sobre filas que merecen atención." },
  ];
  filas.push(encabezados.map((c) => concepto(c.encabezado, c.explicacion)));

  const n = o.filas.length;
  const anchos = [
    46,
    ...o.columnas.map((c) => (c.formato === "texto" ? 22 : 15)),
    16,
    18,
    16,
    18,
    14,
    20,
    20,
    70,
  ];

  if (n === 0) {
    filas.push([], [`Todavía no hay ${o.queCuenta} para calcular nada.`]);
    return { nombre: o.nombre, filas, anchos };
  }

  const PRIMERA = filas.length + 1;
  const ULTIMA = PRIMERA + n - 1;

  // Las filas del bloque de resultados se calculan de antemano: las columnas
  // de la tabla apuntan a celdas (el corte, la pendiente) que quedan abajo.
  const R = ULTIMA + 2;
  const FILA_N = R + 1;
  const FILA_MOV_PROM = R + 2;
  const FILA_MOV_DESV = R + 3;
  const FILA_DISPERSION = R + 4;
  const FILA_SEPARABLE = R + 5;
  const FILA_PENDIENTE_CRUDA = R + 6;
  const FILA_PENDIENTE = R + 7;
  const FILA_CORTE = R + 8;
  const FILA_SUMA_CUAD = R + 9;
  const FILA_GL = R + 10;
  const FILA_DESVIACION = R + 11;
  const FILA_PISO_MINIMO = R + 12;
  const FILA_PISO = R + 13;
  const FILA_PCT = R + 14;
  const FILA_MOV_TIPICO = R + 15;
  const FILA_TOLERANCIA_TIPICA = R + 16;
  const FILA_MINIMO = R + 17;

  const B = (fila: number) => `$B$${fila}`;
  /** La tolerancia de una fila con la configuración de hoy y con la
   *  sugerencia: la MISMA cuenta que hace la alerta, fila por fila. */
  const toleranciaHoy = (fila: number) =>
    `${B(FILA_PISO_HOY)}+${B(FILA_PCT_HOY)}/100*${cMov}${fila}`;
  const toleranciaSugerida = (fila: number) => `${B(FILA_PISO)}+${B(FILA_PCT)}/100*${cMov}${fila}`;

  o.filas.forEach((f, i) => {
    const fila = PRIMERA + i;
    const celdas = celdasDeLaMuestra(o, f, i, fila);
    const movimiento = o.movimientos[i];

    celdas.push(
      dec({ formula: conSigno ? `${cValor}${fila}` : `ABS(${cValor}${fila})` }),
      dec({ valor: movimiento }),
      dec({ formula: `${B(FILA_CORTE)}+${B(FILA_PENDIENTE)}*${cMov}${fila}` }),
      dec({ formula: `${cY}${fila}-${cAjuste}${fila}` }),
      hayUmbral
        ? { formula: `IF(ABS(${cValor}${fila})>${toleranciaHoy(fila)},"SÍ","")` }
        : "sin configurar",
      {
        // Con menos filas que el mínimo el sistema no sugiere nada: decir
        // "SÍ, alertaría" contra un número que la pantalla no muestra
        // confundiría más de lo que explica.
        formula:
          `IF(${B(FILA_N)}<${B(FILA_MINIMO)},"",` +
          `IF(ABS(${cValor}${fila})>${toleranciaSugerida(fila)},"SÍ",""))`,
      },
      f.observacion ?? null
    );
    filas.push(celdas);
  });

  const rY = `${cY}${PRIMERA}:${cY}${ULTIMA}`;
  const rMov = `${cMov}${PRIMERA}:${cMov}${ULTIMA}`;
  const rResiduo = `${cResiduo}${PRIMERA}:${cResiduo}${ULTIMA}`;
  const siHayDos = (formula: string) => `IF(${B(FILA_N)}>1,${formula},"")`;

  // ── Resultados ────────────────────────────────────────────────────────
  filas.push([], [titulo("RESULTADOS")]);
  filas.push(
    [
      concepto(`Cantidad de ${o.queCuenta} (n)`, "Cuántas filas de la tabla entran en el cálculo."),
      ent({ formula: `COUNT(${rY})` }),
    ],
    [
      concepto(
        `Movimiento promedio (${u})`,
        "Cuánto combustible pasa por los medidores en una fila típica."
      ),
      dec({ formula: `AVERAGE(${rMov})` }),
    ],
    [
      concepto(
        `Variación del movimiento (${u})`,
        "Qué tan distintas son las filas entre sí en tamaño. Si todas mueven lo mismo, este número es chico."
      ),
      dec({ formula: siHayDos(`STDEV(${rMov})`) }),
    ],
    [
      concepto(
        "Variación relativa del movimiento",
        "La variación dividida por el promedio. Es lo que decide si la muestra permite separar el error fijo del proporcional."
      ),
      dec({
        formula: `IF(AND(${B(FILA_N)}>1,${B(FILA_MOV_PROM)}>0),${B(FILA_MOV_DESV)}/${B(FILA_MOV_PROM)},0)`,
      }),
    ],
    [
      concepto(
        "¿Se puede separar el error fijo del proporcional?",
        "Hace falta que las filas sean de tamaños distintos (variación relativa de al menos 0,15). Si todas mueven parecido, cualquier recta explica los datos igual de bien y el sistema pone TODO el ruido en el piso, que es la opción que no crece cuando el tanque empiece a mover más."
      ),
      {
        formula: `IF(AND(${B(FILA_MOV_PROM)}>0,${B(FILA_DISPERSION)}>=0.15),"SÍ","NO")`,
        negrita: true,
      },
    ],
    [
      concepto(
        "Pendiente cruda",
        "La inclinación de la recta que mejor pasa por la nube de puntos, calculada sobre todas las filas."
      ),
      dec({ formula: siHayDos(`SLOPE(${rY},${rMov})`) }),
    ],
    [
      concepto(
        "Pendiente usada",
        "La cruda, pero en 0 si la muestra no permite separar los dos términos o si diera negativa. Una pendiente negativa diría que cuanto más se mueve el tanque menos se equivoca el medidor, y eso no tiene física atrás: es ruido de la muestra."
      ),
      dec({
        formula: siHayDos(`IF(${B(FILA_SEPARABLE)}="SÍ",MAX(0,${B(FILA_PENDIENTE_CRUDA)}),0)`),
      }),
    ],
    [
      concepto(
        `Corte con el eje (${u})`,
        "Cuánto error queda cuando el movimiento es cero: es el error de la varilla, que no depende de cuánto se movió. Con la pendiente en 0, este número es directamente el promedio de la columna."
      ),
      dec({ formula: siHayDos(`AVERAGE(${rY})-${B(FILA_PENDIENTE)}*${B(FILA_MOV_PROM)}`) }, true),
    ],
    [
      concepto(
        "Suma de los residuos al cuadrado",
        "Paso intermedio: cuánto se apartan las filas de la recta, todo junto."
      ),
      dec({ formula: `SUMSQ(${rResiduo})` }),
    ],
    [
      concepto(
        "Grados de libertad",
        "n menos la cantidad de números que se estimaron: 2 si se usó la pendiente, 1 si quedó en 0."
      ),
      ent({ formula: `MAX(1,${B(FILA_N)}-IF(${B(FILA_PENDIENTE)}>0,2,1))` }),
    ],
    [
      concepto(
        `Desviación de los residuos (${u})`,
        "Cuánto se aparta una fila típica de la recta. Es el ruido que queda después de descontar lo que el movimiento explica."
      ),
      dec({ formula: siHayDos(`SQRT(${B(FILA_SUMA_CUAD)}/${B(FILA_GL)})`) }, true),
    ],
    [
      concepto(
        `Piso mínimo por dilatación (${u})`,
        "El 1 % de la capacidad. El combustible cambia de volumen con la temperatura del día, y eso mueve la varilla en proporción a lo que hay guardado. Por debajo de este número, el umbral estaría alertando por el clima."
      ),
      dec({ formula: `${B(FILA_CAPACIDAD)}*1/100` }),
    ],
    [
      concepto(
        `PISO SUGERIDO (${u}) -- el que muestra la pantalla`,
        conSigno
          ? "Dos veces la desviación de los residuos, SIN sumar el corte. Acá el nivel de la recta no entra a propósito: un faltante sostenido baja la recta entera sin ensanchar la nube, y tolerar ese nivel sería tolerar justo el robo que este control existe para encontrar."
          : "El corte (el error de la varilla) más dos veces lo que las filas suelen apartarse de la recta, para que la variación normal no haga sonar la alarma."
      ),
      dec(
        {
          formula: siHayDos(
            conSigno
              ? `ROUND(MAX(${B(FILA_PISO_MINIMO)},2*${B(FILA_DESVIACION)}),2)`
              : `ROUND(MAX(${B(FILA_PISO_MINIMO)},MAX(0,${B(FILA_CORTE)})+2*${B(FILA_DESVIACION)}),2)`
          ),
        },
        true
      ),
    ],
    [
      concepto(
        "PORCENTAJE SUGERIDO (%) -- el que muestra la pantalla",
        conSigno
          ? "El mismo porcentaje que el balance del tanque. La ventana no estima el suyo: el error del medidor es una propiedad del medidor, no de la ventana desde la que se lo mire, y estimarlo con los valores con signo sería absorber en la pendiente un robo proporcional al despacho."
          : "La pendiente pasada a porcentaje. Es el error de los medidores: crece con el volumen que pasa por ellos."
      ),
      dec(
        {
          formula:
            o.pctFijo !== undefined
              ? `${o.pctFijo}`
              : siHayDos(`ROUND(${B(FILA_PENDIENTE)}*100,2)`),
        },
        true
      ),
    ],
    [
      concepto(
        `Movimiento típico (${u})`,
        "La mediana de la columna de movimiento: lo que mueve una fila del medio."
      ),
      dec({ formula: `MEDIAN(${rMov})` }),
    ],
    [
      concepto(
        `Tolerancia en un período típico (${u})`,
        "Lo que el par sugerido toleraría en una fila que mueve lo típico. Es la forma de leer la sugerencia sin hacer la cuenta: 'en un tramo normal de este tanque, esto deja pasar X litros'."
      ),
      dec({ formula: siHayDos(`${B(FILA_PISO)}+${B(FILA_PCT)}/100*${B(FILA_MOV_TIPICO)}`) }, true),
    ],
    [
      concepto(
        `Mínimo de ${o.queCuenta} para que el sistema sugiera`,
        "Con menos, cualquier número sería inventado, y la pantalla no muestra ninguno."
      ),
      ent({ valor: 10 }),
    ]
  );

  // ── Comparación con lo que hay configurado hoy ───────────────────────
  if (hayUmbral) {
    filas.push(
      [],
      [titulo("COMPARACIÓN: LO DE HOY CONTRA LA SUGERENCIA")],
      [
        concepto(
          `Tolerancia de hoy en un período típico (${u})`,
          "Lo que la configuración actual deja pasar en una fila que mueve lo típico."
        ),
        dec({
          formula: `${B(FILA_PISO_HOY)}+${B(FILA_PCT_HOY)}/100*${B(FILA_MOV_TIPICO)}`,
        }),
      ],
      [
        concepto(
          "Filas que alertan hoy",
          "Cuántas de la tabla superan la tolerancia con la configuración actual."
        ),
        ent({
          formula: `COUNTIF(${letraColumna(6 + k)}${PRIMERA}:${letraColumna(6 + k)}${ULTIMA},"SÍ")`,
        }),
      ],
      [
        concepto(
          "Filas que alertarían con la sugerencia",
          "Cuántas superarían el par sugerido. Si son muchas más que arriba, el par sugerido es más estricto que lo que hay hoy."
        ),
        ent({
          formula: `COUNTIF(${letraColumna(7 + k)}${PRIMERA}:${letraColumna(7 + k)}${ULTIMA},"SÍ")`,
        }),
      ],
      [
        // EL NÚMERO QUE HAY QUE MIRAR ANTES DE ACEPTAR NADA. Si es mayor que
        // cero, aceptar la sugerencia APAGA alertas que hoy suenan -- y esas
        // filas son exactamente las que hay que ir a mirar a la tabla, no un
        // detalle estadístico.
        concepto(
          "Filas que DEJARÍAN de alertar si se acepta la sugerencia",
          "Las que hoy alertan y con el par sugerido ya no. Si no es cero, buscalas en la tabla antes de aceptar: puede que la sugerencia esté aprendiendo de un episodio que no era normal."
        ),
        ent(
          {
            formula:
              `SUMPRODUCT((${letraColumna(6 + k)}${PRIMERA}:${letraColumna(6 + k)}${ULTIMA}="SÍ")*` +
              `(${letraColumna(7 + k)}${PRIMERA}:${letraColumna(7 + k)}${ULTIMA}<>"SÍ"))`,
          },
          true
        ),
      ]
    );
  }

  // ── El aviso de valores raros ─────────────────────────────────────────
  //
  // Va sobre los RESIDUOS y no sobre la diferencia cruda: lo que delata a una
  // medición no es su tamaño sino cuánto se aparta de lo que el resto del
  // tanque hace. Una fila con 500 L de diferencia puede ser normal si movió
  // 30.000, y una con 80 puede no serlo si el tanque estuvo quieto.
  filas.push(
    [],
    [titulo("¿HAY FILAS QUE NO REPRESENTAN AL TANQUE?")],
    [
      concepto(
        "Aviso",
        "La muestra con la que se calibra puede tener adentro el robo que se quiere detectar, o la lectura inicial del alta. Una sola fila muy lejos de la recta agranda la desviación, y con ella el piso sugerido."
      ),
      {
        formula:
          `IF(${B(FILA_N)}<2,"",` +
          `IF(MAX(ABS(${rResiduo}))>3*${B(FILA_DESVIACION)},` +
          `"CUIDADO: hay filas muy lejos de la recta. Revisalas antes de aceptar la sugerencia: una sola fila así infla el piso.",` +
          `"La muestra es pareja: la sugerencia refleja el ruido normal de este tanque."))`,
        negrita: true,
      },
    ]
  );

  return { nombre: o.nombre, filas, anchos };
}

/** La explicación en palabras, dentro del mismo archivo. Existe porque la
 *  etiqueta de la pantalla le costó días de preguntas al desarrollador del
 *  sistema: si a él no le alcanzó, al administrador de la mina tampoco. */
const HOJA_COMO_LEERLO: HojaXlsx = {
  nombre: "Cómo leerlo",
  anchos: [34, 110],
  filas: [
    [{ valor: "Cómo leer este archivo", negrita: true }],
    [],
    [
      { valor: "Qué propone el sistema", negrita: true },
      "DOS números por control, no uno: un PISO en litros y un PORCENTAJE. La tolerancia de cada período es piso + porcentaje × lo que se movió.",
    ],
    [
      null,
      "No salen del consumo: salen de las DIFERENCIAS entre lo que midió la varilla y lo que explican los vales y las recepciones.",
    ],
    [],
    [{ valor: "POR QUÉ DOS NÚMEROS Y NO UNO", negrita: true }],
    [
      { valor: "El piso", negrita: true },
      "Cubre el error de la VARILLA. Una varilla se lee con el mismo error un domingo sin despachos que un día pico: es del instrumento, no del caudal. Y son siempre dos lecturas, la anterior y la actual, sume un tramo o treinta días.",
    ],
    [
      { valor: "El porcentaje", negrita: true },
      "Cubre el error de los MEDIDORES (el contómetro del surtidor, el del camión). Ese sí crece con el volumen que pasa por ellos: un medidor descalibrado se equivoca siempre para el mismo lado, así que su error se acumula en línea recta con lo despachado.",
    ],
    [
      { valor: "Qué pasaba con uno solo", negrita: true },
      "El umbral tenía que servir para los dos casos a la vez, y el tramo tranquilo terminaba pagando el ruido del tramo movido. En un tanque de 2.000 gal al 2 %, un domingo sin despachos toleraba 40 gal cuando su ruido real era del orden de 5: 35 gal gratis, todos los domingos.",
    ],
    [],
    [{ valor: "QUÉ HAY EN CADA HOJA", negrita: true }],
    [
      { valor: "Diferencia en recepción", negrita: true },
      "Cada fila es una entrega: lo facturado contra lo que subió la varilla. Su 'movimiento' es lo entregado, porque el medidor que puede fallar es el del camión.",
    ],
    [
      { valor: "Balance del tanque", negrita: true },
      "Cada fila es un tramo: el espacio entre dos varillas seguidas. De acá sale UN par que sirve para el umbral por tramo Y para el del ciclo -- son la misma varilla y los mismos medidores, y lo único que cambia es cuánto movimiento suma cada control. Por eso ya no hay hoja de ciclo.",
    ],
    [
      { valor: "Ventana", negrita: true },
      "Los mismos tramos, con otra cuenta: la diferencia CON SIGNO. Ver 'LA VENTANA, EN PALABRAS'.",
    ],
    [],
    [{ valor: "LA CUENTA, PASO A PASO", negrita: true }],
    [
      { valor: "1. La recta", negrita: true },
      "Se busca la recta que mejor pasa por la nube de puntos (cada punto es una fila: cuánto movió y cuánto se desajustó). Donde esa recta corta el eje es el error que no depende del movimiento; su inclinación es el que sí.",
    ],
    [
      { valor: "2. El residuo", negrita: true },
      "Lo que la recta NO explica en cada fila. Es la columna donde se buscan los casos raros: una diferencia de 500 L puede ser normal si esa fila movió 30.000, y una de 80 puede no serlo si el tanque estuvo quieto.",
    ],
    [
      { valor: "3. El margen", negrita: true },
      "Dos veces lo que las filas suelen apartarse de la recta, para que la variación normal no haga sonar la alarma. Va entero al piso: con muestras de 10 a 30 filas no alcanza para estimar además cómo crece la dispersión, y cargarlo al término fijo protege a los tramos chicos, que son los que el modelo viejo dejaba desprotegidos.",
    ],
    [
      { valor: "4. El piso mínimo", negrita: true },
      "El piso nunca baja del 1 % de la capacidad: el combustible se dilata con la temperatura del día y eso mueve la varilla en proporción a lo que hay guardado. Por debajo de ese número, el umbral estaría alertando por el clima.",
    ],
    [],
    [{ valor: "CUANDO TODAS LAS FILAS MUEVEN LO MISMO", negrita: true }],
    [
      { valor: "Qué pasa", negrita: true },
      "Si todos los tramos son del mismo tamaño, cualquier recta explica los datos igual de bien: no se puede saber qué parte del error es fija y qué parte es proporcional.",
    ],
    [
      { valor: "Qué hace el sistema", negrita: true },
      "Pone TODO el ruido en el piso y deja el porcentaje en 0, y lo dice en la fila '¿Se puede separar el error fijo del proporcional?'. Es la opción que no crece: si mañana el tanque empieza a mover más, el control queda más estricto, no más flojo.",
    ],
    [
      { valor: "Cómo salir de ahí", negrita: true },
      "Con el tiempo, y sin hacer nada especial: en cuanto el tanque tenga períodos de tamaños distintos, la pendiente se vuelve estimable sola.",
    ],
    [],
    [{ valor: "LA VENTANA, EN PALABRAS", negrita: true }],
    [
      { valor: "Con signo", negrita: true },
      "La alerta suma los tramos respetando el + y el −: un faltante y un sobrante se descuentan. Un error de varilla es aleatorio y se cancela; un robo es sistemático y se acumula.",
    ],
    [
      { valor: "Por qué el piso no crece con los tramos", negrita: true },
      "Cada tramo arranca en la varilla donde terminó el anterior. Si una varilla marca 100 de más, el tramo que termina en ella da +100 y el siguiente −100: se cancelan. La suma de 60 tramos arrastra el error de dos varillas, igual que un tramo solo.",
    ],
    [
      { valor: "Por qué no suma el nivel de la recta", negrita: true },
      "Un robo sostenido baja la recta entera sin ensanchar la nube. Si el nivel entrara en el piso, ese robo subiría el umbral y se volvería invisible -- justo lo que este control existe para encontrar.",
    ],
    [
      { valor: "Por qué usa el porcentaje del balance", negrita: true },
      "El error del medidor es una propiedad del medidor, no de la ventana desde la que se lo mire. Y estimarlo con los valores con signo sería absorber en la pendiente un robo proporcional al despacho.",
    ],
    [],
    [
      { valor: "LA ADVERTENCIA", negrita: true },
      "La sugerencia aprende de la historia del tanque. Si en esa historia hubo un robo o un error de carga, la fórmula lo toma como normal y PROPONE TOLERARLO.",
    ],
    [
      { valor: "El límite honesto", negrita: true },
      "Un robo que se lleve exactamente el porcentaje sugerido de cada despacho es indistinguible de un medidor descalibrado. Ese es el piso de lo que este instrumento puede ver, y por eso el porcentaje conviene chico.",
    ],
    [],
    [{ valor: "CÓMO REVISARLO", negrita: true }],
    [
      { valor: "1", negrita: true },
      "Mirá el bloque del final: el veredicto te dice si la muestra es pareja o si hay filas muy lejos de la recta.",
    ],
    [
      { valor: "2", negrita: true },
      "Compará 'Filas que alertan hoy' con 'Filas que alertarían con la sugerencia'. Si la segunda es menor, la sugerencia AFLOJA: fijate cuáles dejarían de alertar antes de aceptarla.",
    ],
    [
      { valor: "3", negrita: true },
      "Ordená la tabla por la columna 'Residuo', de mayor a menor en valor absoluto. Los primeros son los episodios que no representan al tanque.",
    ],
    [
      { valor: "4", negrita: true },
      "Para ver la sugerencia sin esos casos: ELIMINÁ LA FILA ENTERA (clic derecho sobre el número de fila, a la izquierda -> Eliminar filas). Las fórmulas se recalculan solas.",
    ],
    [
      null,
      "NO borres solo el valor de la celda: una celda vacía cuenta como un período que cuadró perfecto, y el resultado queda mal (la cantidad de filas no baja).",
    ],
    [],
    [{ valor: "SEÑALES RÁPIDAS", negrita: true }],
    [
      { valor: "Tolerancia en un período típico", negrita: true },
      "Es la fila que traduce el par a algo que se puede juzgar: 'en un tramo normal de este tanque, esto deja pasar X litros'. Si ese número te parece demasiado, el par está flojo aunque la estadística cierre.",
    ],
    [
      { valor: "Corte contra desviación", negrita: true },
      "Si la desviación de los residuos es mucho más grande que el corte, la muestra tiene casos raros. No aceptes la sugerencia sin mirar la tabla.",
    ],
    [
      { valor: "Lectura inicial del alta", negrita: true },
      "Las filas que tocan la lectura inicial del alta ya NO entran en la muestra: esa lectura es el nivel que se escribió al registrar el tanque, no una medición de cancha. Si el historial se cargó con fechas anteriores al alta, esa fila quedaba al final y podía dominar toda la estadística.",
    ],
  ],
};

/** "AAAA-MM-DD" que es un día REAL del calendario. Date.parse acepta
 *  "2026-02-31" (lo corre al 3 de marzo) y Postgres no, y daba 500: se arma la
 *  fecha y se comprueba que al volver a escribirla sea la misma. Una sola
 *  comparación: si el día o el mes se corrieron, el texto ya no coincide. */
export function esDiaDeCalendario(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [a, m, d] = fecha.split("-").map(Number);
  const real = new Date(Date.UTC(a, m - 1, d));
  return real.toISOString().slice(0, 10) === fecha;
}

/** Los filtros de la Bandeja desde la query. Un valor malformado es 400 y no
 *  se ignora: un filtro descartado en silencio muestra "no hay alertas" cuando
 *  sí las hay, que es justo lo que no puede pasar en esta pantalla. */
function filtrosAlertasDe(q: Request["query"]): FiltrosAlertas | { error: string } {
  const texto = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
  const filtros: FiltrosAlertas = { soloNoLeidas: q.solo_no_leidas === "true" };
  // Filtro por producto (migración 0092): sin él, la pestaña de urea vería
  // mezcladas sus propias alertas con las de diésel/gasolina/glp.
  if (q.producto === "urea" || q.producto === "combustible") filtros.producto = q.producto;

  const estado = texto(q.estado);
  if (estado !== undefined) {
    if (!(ESTADOS_ALERTAS as readonly string[]).includes(estado))
      return { error: "estado inválido" };
    filtros.estado = estado as EstadoAlertas;
  }
  const id = texto(q.id);
  if (id !== undefined) {
    const n = Number(id);
    // Seguro y no solo entero: un 1e20 es "entero" para JS y desborda el BIGINT.
    if (!Number.isSafeInteger(n) || n <= 0) return { error: "id inválido" };
    filtros.id = n;
  }
  const tipo = texto(q.tipo);
  if (tipo !== undefined) {
    if (!/^[a-z_]{1,60}$/.test(tipo)) return { error: "tipo inválido" };
    filtros.tipo = tipo;
  }
  const modulo = texto(q.modulo);
  if (modulo !== undefined) {
    // Las de viaje ya no están acá: tienen su propia Bandeja (/api/erp/viajes/alertas).
    if (!["combustible", "urea"].includes(modulo)) return { error: "modulo inválido" };
    filtros.grupo = modulo as GrupoDeAlerta;
  }
  const grifo = texto(q.grifo_interno_id);
  if (grifo !== undefined) {
    const n = Number(grifo);
    if (!Number.isSafeInteger(n) || n <= 0 || n > 2_147_483_647) {
      return { error: "grifo_interno_id inválido" };
    }
    filtros.grifoInternoId = n;
  }
  for (const campo of ["desde", "hasta"] as const) {
    const fecha = texto(q[campo]);
    if (fecha === undefined) continue;
    if (!esDiaDeCalendario(fecha)) return { error: `${campo} inválido (AAAA-MM-DD)` };
    filtros[campo] = fecha;
  }
  const buscar = texto(q.q);
  if (buscar !== undefined) filtros.texto = buscar.slice(0, 100);
  return filtros;
}

/** El id de un envase de urea viene en la URL: `Number("abc")` es NaN y
 *  `Number("99999999999")` desborda el INTEGER de Postgres, y las dos
 *  terminaban en un 500 que ensuciaba Sentry. null = no es un id posible. */
function idPresentacionUrea(valor: string | undefined): number | null {
  if (!valor || !/^\d+$/.test(valor)) return null;
  const id = Number(valor);
  return id > 0 && id <= 2147483647 ? id : null;
}

/** El conductor solo ve y toca lo que él registró: devuelve su id, o
 *  undefined para el resto de los perfiles. */
const soloSuyas = (req: Request): string | undefined =>
  esPerfilConTanqueta(req.usuario?.rol ?? "") ? req.usuario!.id : undefined;

/** Campos del vale que no son del conductor: el costo promedio de la tanqueta
 *  (el servidor ya le niega el del tanque propio) y quién anuló y por qué. */
const CAMPOS_INTERNOS_DEL_VALE = [
  "costo_unitario",
  "costo_total",
  "costo_origen",
  "anulada_por",
  "motivo_anulacion",
];

const sinDatosInternosDelVale = <T extends object>(fila: T): T => {
  const copia = { ...fila } as Record<string, unknown>;
  for (const campo of CAMPOS_INTERNOS_DEL_VALE) delete copia[campo];
  return copia as T;
};

export class CombustibleController {
  async getAll(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = await withTenant(tenantId, (client) =>
        service.getAll(client, tenantId, alcanceDe(req))
      );
      res.json(data);
    } catch {
      res.status(500).json({ error: "Error al obtener combustible" });
    }
  }

  /** GET /mi-unidad-asignada: la unidad que Equipos le tiene asignada al conductor (por su DNI),
   *  para que «Despacho grifo» le precargue la placa. Sin unidad: `data: null`. */
  async miUnidadAsignada(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const dni = (req.usuario!.dni ?? "").trim();
      if (!dni) {
        res.json({ data: null });
        return;
      }
      const r = await withTenant(tenantId, (client) =>
        client.query<{ equipo_id: number; placa_codigo: string }>(
          `SELECT id::int AS equipo_id, COALESCE(placa_codigo, codigo_interno) AS placa_codigo
             FROM equipos
            WHERE tenant_id = $1 AND activo AND btrim(conductor_dni) = $2
              AND ${SQL_EMPRESA_TIENE_FLOTA}
            ORDER BY id LIMIT 1`,
          [tenantId, dni]
        )
      );
      res.json({ data: r.rows[0] ?? null });
    } catch {
      res.status(500).json({ error: "Error al obtener tu unidad" });
    }
  }

  async getById(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = await withTenant(tenantId, (client) => service.getById(client, tenantId, id));

      if (!data) {
        return res.status(404).json({ error: "No encontrado" });
      }

      res.json(data);
    } catch {
      res.status(500).json({ error: "Error al obtener combustible" });
    }
  }

  async create(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      // El par (pct, piso) de cada umbral queda coherente ANTES de tocar la
      // base: el CHECK de 0101 rechaza el estado mitad configurado, y acá el
      // alta no tiene valores previos que conservar (a diferencia del PUT).
      const data = CombustibleService.normalizarUmbrales(
        req.validatedBody as CrearTanqueCombustibleInput
      );
      const nuevo = await withTenant(tenantId, (client) => service.create(client, tenantId, data));
      await registrarAuditoria({
        accion: "combustible.tanque_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          combustibleId: nuevo.id,
          codigo: nuevo.codigo,
          // Cómo se decidió vigilarlo, y con qué números quedó. Sin esto, un
          // tanque que nace ciego es indistinguible en el log de uno bien
          // configurado -- y "nadie lo vigilaba" es justo lo que hay que
          // poder responder después.
          modoVigilancia: data.modo_vigilancia ?? null,
          // El piso va junto a su porcentaje (0101): la tolerancia real es
          // la suma de los dos, y auditar solo el porcentaje dejaría medio
          // registro de con qué quedó configurado el tanque.
          umbrales: {
            descuadre: data.umbral_descuadre_pct,
            descuadrePiso: data.umbral_descuadre_piso,
            ciclo: data.umbral_descuadre_ciclo_pct,
            cicloPiso: data.umbral_descuadre_ciclo_piso,
            diferencia: data.umbral_diferencia_pct,
            diferenciaPiso: data.umbral_diferencia_piso,
            ventana: data.umbral_descuadre_ventana_pct,
            ventanaPiso: data.umbral_descuadre_ventana_piso,
          },
        },
        contexto: contextoAuditoriaModulo(req),
      });

      // UN TANQUE QUE NACE CIEGO AVISA, igual que aflojar uno existente.
      //
      // La tercera auditoría encontró la asimetría: bajar un umbral de un
      // tanque vigilado exige motivo y despierta a todos los admins por
      // correo, pero dar de alta un tanque nuevo SIN NINGÚN umbral --que deja
      // exactamente el mismo agujero, y es más fácil-- solo quedaba en un
      // log. Se comprobó en la simulación: se despacharon 5.000 L de un
      // tanque nuevo cuya varilla decía que faltaban 10.000, y no saltó nada.
      //
      // No se bloquea el alta: "sin vigilar por ahora" es una decisión
      // legítima (un tanque recién instalado todavía no tiene historial con
      // el que calibrar los umbrales). Lo que no puede ser es silenciosa.
      const sinVigilancia =
        data.umbral_descuadre_pct === null &&
        data.umbral_descuadre_ciclo_pct === null &&
        data.umbral_descuadre_ventana_pct === null;

      if (sinVigilancia) {
        try {
          // Al grifo del tanque que nace ciego: el aviso es para quien vigila
          // ese punto, no para los jefes de las otras sedes.
          const admins = await withTenant(tenantId, (client) =>
            service.findDestinatariosAlertasCombustible(
              client,
              tenantId,
              data.grifo_interno_id ?? null
            )
          );
          await enviarCorreoVigilanciaReducida(admins, {
            quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un administrador",
            objeto: `el tanque nuevo ${nuevo.codigo} — ${nuevo.tanque_nombre}`,
            motivo: `Se dio de alta con la vigilancia en "${data.modo_vigilancia ?? "sin definir"}"`,
            cambios: [
              {
                control: "Umbrales de descuadre (tramo, ciclo y ventana)",
                de: "—",
                a: "sin configurar (no alerta)",
              },
            ],
          });
        } catch (err) {
          logger.warn(
            { err, tenantId, combustibleId: nuevo.id },
            "No se pudo avisar del alta de un tanque sin vigilancia"
          );
        }
      }

      await publicarEventoTenant(tenantId, "combustible.tanque_creado", {
        combustibleId: nuevo.id,
      });
      res.status(201).json(nuevo);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes("supera la capacidad del tanque") ||
          // Grifo interno (0097): falta con más de un grifo, no existe o está
          // dado de baja. Lo dice el servicio o, de respaldo, el trigger.
          err.message.includes("grifo interno"))
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al crear el tanque" });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as ActualizarTanqueCombustibleInput;

      // El estado ANTES del cambio, para saber si este PUT afloja alguna
      // vigilancia. Se lee en su propia transacción y no dentro del update
      // porque el resultado decide si el update llega a ocurrir.
      const antes = await withTenant(tenantId, (client) => service.getById(client, tenantId, id));
      if (!antes) {
        return res.status(404).json({ error: "No encontrado" });
      }

      // Con el tanque de antes a la vista se resuelven los pisos omitidos
      // (omitir = conservar, ver `normalizarUmbrales`). Va ANTES de
      // `evaluarAflojamiento` y de `diffFicha` a propósito: los dos tienen
      // que ver los valores EFECTIVOS, no los que viajaron en el body. Si no,
      // un piso conservado se leería como un cambio, y uno completado por
      // defecto se escaparía del control de aflojamiento.
      CombustibleService.normalizarUmbrales(data, antes as unknown as Record<string, unknown>);

      // El tipo de combustible solo escala si el tanque YA tiene historial
      // (en uno recién creado, cambiarlo es terminar de darlo de alta).
      const conHistorial = await withTenant(tenantId, (client) =>
        service.tieneMovimientos(client, tenantId, id)
      );
      const aflojados = service.evaluarAflojamiento(antes, data, conHistorial);
      if (aflojados.length > 0 && !data.motivo_ajuste) {
        // 400 y no un guardado silencioso: aflojar un control anti-fraude es
        // una acción correctiva, y el módulo ya exige motivo para las otras
        // (anular una lectura, anular un vale). El mensaje enumera QUÉ se
        // está aflojando para que quien lo lea sepa a qué está diciendo que
        // sí -- puede estar tocando un umbral sin haberse dado cuenta.
        const detalle = aflojados.map((c) => `${c.control}: ${c.de} → ${c.a}`).join("; ");
        return res.status(400).json({
          error:
            `Este cambio reduce la vigilancia del tanque (${detalle}). ` +
            `Indicá el motivo para dejarlo registrado.`,
          requiere_motivo: true,
          aflojados,
        });
      }

      const cambios = service.diffFicha(antes, data);

      const actualizado = await withTenant(tenantId, async (client) => {
        const fila = await service.update(client, tenantId, id, data);
        // Si este PUT configuró algún umbral de descuadre, el tanque dejó de
        // estar ciego: la alerta que lo reportaba se cierra sola, igual que
        // "sin medir" cuando llega una lectura. El problema dejó de existir,
        // no lo revisó nadie.
        if (
          data.umbral_descuadre_pct !== null ||
          data.umbral_descuadre_ciclo_pct !== null ||
          data.umbral_descuadre_ventana_pct !== null
        ) {
          await service.resolverSinVigilanciaSiExiste(client, tenantId, id);
        }
        return fila;
      });

      if (!actualizado) {
        return res.status(404).json({ error: "No encontrado" });
      }

      await registrarAuditoria({
        accion:
          aflojados.length > 0
            ? "combustible.tanque_vigilancia_reducida"
            : "combustible.tanque_actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        // Cuando se afloja, el detalle lleva QUÉ cambió y POR QUÉ. Una acción
        // distinta (`tanque_vigilancia_reducida`) además la hace filtrable:
        // buscar quién apagó un control ya no obliga a leer todos los
        // cambios de tanque uno por uno.
        // `cambios` va SIEMPRE: todo campo que se movió, con su valor viejo
        // y nuevo. Antes una edición no clasificada como aflojamiento dejaba
        // solo `{ combustibleId }` -- y las tres auditorías adversarias
        // encontraron huecos exactamente ahí. La visibilidad es automática;
        // lo que escala (motivo + correo) sigue siendo una lista declarada.
        detalle:
          aflojados.length > 0
            ? { combustibleId: id, cambios, aflojados, motivo: data.motivo_ajuste }
            : { combustibleId: id, cambios },
        contexto: contextoAuditoriaModulo(req),
      });
      if (aflojados.length > 0) {
        // Nunca bloquea la respuesta: el cambio ya está guardado y auditado.
        // Que falle el SMTP no puede deshacer eso ni devolverle un error al
        // admin por algo que sí se aplicó.
        try {
          const admins = await withTenant(tenantId, async (client) => {
            const tanque = await service.getById(client, tenantId, id);
            return service.findDestinatariosAlertasCombustible(
              client,
              tenantId,
              tanque?.grifo_interno_id ?? null
            );
          });
          await enviarCorreoVigilanciaReducida(admins, {
            quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un administrador",
            objeto: `${actualizado.codigo} — ${actualizado.tanque_nombre}`,
            motivo: data.motivo_ajuste ?? "",
            cambios: aflojados,
          });
        } catch (err) {
          logger.warn({ err, tenantId, combustibleId: id }, "No se pudo avisar del aflojamiento");
        }
      }

      await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {
        combustibleId: id,
      });
      res.json(actualizado);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes("supera la capacidad que estás por guardar") ||
          err.message.includes("no se puede cambiar la unidad"))
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al actualizar el tanque" });
    }
  }

  /** Soft-delete exclusivamente -- ver CombustibleRepository.softDelete: un
   *  DELETE real borraría en cascada el historial de combustible_lecturas. */
  async delete(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const { motivo } = req.validatedBody as BajaTanqueCombustibleInput;

      const desactivado = await withTenant(tenantId, (client) =>
        service.softDelete(client, tenantId, id)
      );

      if (!desactivado) {
        return res.status(404).json({ error: "No encontrado" });
      }

      // Dar de baja un tanque APAGA su vigilancia: sale de la alerta de "sin
      // medir" y deja de balancearse. Por eso va con la misma acción de
      // auditoría que aflojar un umbral y con el mismo correo -- pedía menos
      // que subir un porcentaje, que era exactamente al revés.
      await registrarAuditoria({
        accion: "combustible.tanque_vigilancia_reducida",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          combustibleId: id,
          aflojados: [
            { control: "Tanque dado de baja", de: "activo", a: "desactivado (no se vigila)" },
          ],
          motivo,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      try {
        const admins = await withTenant(tenantId, async (client) => {
          const tanque = await service.getById(client, tenantId, id);
          return service.findDestinatariosAlertasCombustible(
            client,
            tenantId,
            tanque?.grifo_interno_id ?? null
          );
        });
        await enviarCorreoVigilanciaReducida(admins, {
          quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un administrador",
          objeto: `${desactivado.codigo} — ${desactivado.tanque_nombre}`,
          motivo,
          cambios: [
            { control: "Tanque dado de baja", de: "activo", a: "desactivado (no se vigila)" },
          ],
        });
      } catch (err) {
        logger.warn({ err, tenantId, combustibleId: id }, "No se pudo avisar de la baja");
      }
      await publicarEventoTenant(tenantId, "combustible.tanque_eliminado", {
        combustibleId: id,
      });
      res.json({ message: "Tanque desactivado" });
    } catch {
      res.status(500).json({ error: "Error al desactivar el tanque" });
    }
  }

  async bulk(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      // Fila por fila, igual que el alta de a uno (0101). La carga masiva es
      // la puerta de atrás del alta y ya perdió umbrales una vez (hallazgo B
      // de la 5ª auditoría): una planilla trae los porcentajes y ningún
      // piso, y sin esto el INSERT chocaría contra el CHECK del par atómico
      // y se caería la importación entera con un 500.
      const rows = (req.validatedBody as CargaMasivaTanquesCombustibleInput).map((fila) =>
        CombustibleService.normalizarUmbrales(fila)
      );
      const { creados, omitidos } = await withTenant(tenantId, (client) =>
        service.createBulk(client, tenantId, rows)
      );
      // La carga masiva es la puerta de atrás del alta: el formulario obliga
      // a elegir cómo se vigila el tanque, pero una planilla sin esas
      // columnas entra igual y deja los umbrales en NULL. No se bloquea --
      // pedir tres porcentajes por fila en un Excel garantiza que se llenen
      // con cualquier cosa -- pero SÍ se cuenta y se devuelve, para que el
      // cliente lo diga en pantalla y quede en la auditoría.
      //
      // Los TRES de descuadre, que son los que dejan el tanque ciego.
      // `umbral_diferencia_pct` no cuenta: vigila la factura del proveedor,
      // no el faltante (mismo criterio que la alerta de 0082). Antes miraba
      // ese en lugar del de la ventana y contaba mal.
      const sinVigilancia = rows.filter(
        (f) =>
          !omitidos.includes(f.codigo) &&
          f.umbral_descuadre_pct === null &&
          f.umbral_descuadre_ciclo_pct === null &&
          f.umbral_descuadre_ventana_pct === null
      ).length;

      // UNA fila de auditoría con el conteo, no una por tanque -- mismo
      // criterio que repuestos.carga_masiva (RepuestosController.bulk).
      await registrarAuditoria({
        accion: "combustible.tanques_carga_masiva",
        tenantId,
        usuarioId: req.usuario!.id,
        // Los omitidos van con nombre y apellido: "la planilla no cambió el
        // tanque TQ-01" es exactamente lo que alguien va a preguntar cuando
        // vea que su corrección no se aplicó.
        detalle: { cantidad: creados.length, sinVigilancia, omitidos },
        contexto: contextoAuditoriaModulo(req),
      });

      // Un tanque que nace ciego avisa, igual que por el formulario (#156):
      // entrar por Excel no puede ser la forma de esquivar el aviso.
      if (sinVigilancia > 0) {
        try {
          // A toda la empresa, y es deliberado: una planilla puede traer
          // tanques de varios grifos y el correo es UNO que los resume. Para
          // enrutarlo habría que partirlo en un correo por grifo, que es
          // cambiarle el contenido -- queda para cuando se decida eso.
          const admins = await withTenant(tenantId, (client) =>
            service.findDestinatariosAlertasCombustible(client, tenantId, null)
          );
          await enviarCorreoVigilanciaReducida(admins, {
            quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un administrador",
            objeto: `${sinVigilancia} tanque(s) importados por planilla`,
            motivo: "Se importaron sin ningún umbral de descuadre configurado",
            cambios: [
              {
                control: "Umbrales de descuadre (tramo, ciclo y ventana)",
                de: "—",
                a: "sin configurar (no alerta)",
              },
            ],
          });
        } catch (err) {
          logger.warn(
            { err, tenantId },
            "No se pudo avisar de los tanques importados sin vigilancia"
          );
        }
      }

      await publicarEventoTenant(tenantId, "combustible.tanques_carga_masiva", {
        cantidad: creados.length,
      });
      res.status(201).json({
        insertados: creados.length,
        sinVigilancia,
        // Lo que la planilla NO tocó, y por qué. La carga masiva da de alta;
        // editar un tanque existente pasa por su ficha, que compara los
        // valores, pide motivo si el cambio afloja un control y avisa.
        omitidos,
        data: creados,
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes("supera la capacidad") || err.message.includes("grifo interno"))
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error en importación masiva" });
    }
  }

  /** GET /:id/lecturas -- el histórico de aforos del tanque, que hasta acá
   *  era dato muerto (se guardaba en cada lectura pero no había forma de
   *  consultarlo salvo entrar a la base directo). Acepta período opcional
   *  (`?desde=&hasta=`), igual que los otros dos historiales. */
  async getLecturas(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);

      const tanque = await withTenant(tenantId, (client) => service.getById(client, tenantId, id));
      if (!tanque) {
        return res.status(404).json({ error: "No encontrado" });
      }

      const paginacion = parsePaginacion(req.query);
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;
      const filas = await withTenant(tenantId, (client) =>
        service.getLecturas(client, tenantId, id, paginacion, { desde, hasta })
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ error: "Error al obtener el histórico de lecturas" });
    }
  }

  /** GET /:id/sugerencia-umbral -- entrega 3 de Fase D, el asistente de
   *  calibración de `umbral_diferencia_pct`. Nunca guarda nada: devuelve
   *  el número sugerido y la muestra que lo justifica, y es el admin quien
   *  decide (guardando desde PUT /:id, que ya existe) si lo usa tal cual,
   *  lo ajusta, o lo descarta. */
  async getSugerenciaUmbral(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);

      const tanque = await withTenant(tenantId, (client) => service.getById(client, tenantId, id));
      if (!tanque) {
        return res.status(404).json({ error: "No encontrado" });
      }

      // Las cuatro sugerencias juntas: el formulario las muestra al lado de sus
      // respectivos campos y el usuario decide cuál acepta. Van en un solo
      // request porque salen del mismo historial del tanque.
      //
      // `ventana` se agregó después que las otras tres: el panel la trata como
      // opcional, para que un backend viejo durante un deploy no le apague las
      // demás.
      const sugerencias = await withTenant(tenantId, (client) =>
        service.sugerirUmbrales(client, tenantId, id)
      );
      res.json(sugerencias);
    } catch {
      res.status(500).json({ error: "Error al calcular la sugerencia de umbral" });
    }
  }

  /** GET /:id/sugerencia-umbral/xlsx -- de dónde sale la sugerencia.
   *
   *  Nace de un problema concreto: la etiqueta dice
   *  `Sugerencia: 14.5% (27 mediciones, promedio 1.93% ± 6.27%)` y al lado
   *  tiene un botón que la aplica de un clic. Nadie que no sepa estadística
   *  puede decidir con eso, y el número es peligroso -- se calcula sobre el
   *  historial del tanque, así que si adentro hubo un robo, la fórmula
   *  propone tolerarlo.
   *
   *  Este archivo abre la caja: la muestra fila por fila, y los cuatro
   *  números de la etiqueta como FÓRMULAS vivas. Con eso el que decide puede
   *  ordenar por valor, ver los dos casos raros que inflan todo, borrarlos y
   *  mirar cómo cambia la sugerencia -- que es exactamente el trabajo que hoy
   *  hay que hacer a mano para saber si el número sirve. */
  /** GET /config/sugerencia-topes -- los dos topes diarios sugeridos desde el
   *  historial. Propone, no aplica: ver CombustibleService.sugerirTopesDiarios. */
  async getSugerenciaTopes(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const sugerencia = await withTenant(tenantId, (client) =>
        service.sugerirTopesDiarios(client, tenantId)
      );
      res.json(sugerencia);
    } catch {
      res.status(500).json({ error: "Error al calcular la sugerencia de topes" });
    }
  }

  /** GET /equipos/:equipoId/sugerencia-consumo -- el consumo máximo sugerido
   *  desde el historial del propio equipo. Mismo contrato que la sugerencia
   *  de umbrales del tanque: devuelve la muestra entera y nunca aplica nada.
   *  Vive en Combustible y no en Equipos porque la muestra son los vales. */
  async getSugerenciaConsumo(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const equipoId = Number(req.params.equipoId);
      const sugerencia = await withTenant(tenantId, (client) =>
        service.sugerirConsumoMaximo(client, tenantId, equipoId)
      );
      if (!sugerencia) {
        res.status(404).json({ error: "Equipo no encontrado" });
        return;
      }
      res.json(sugerencia);
    } catch {
      res.status(500).json({ error: "Error al calcular la sugerencia de consumo" });
    }
  }

  async getSugerenciaUmbralXlsx(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);

      const tanque = await withTenant(tenantId, (client) => service.getById(client, tenantId, id));
      if (!tanque) {
        res.status(404).json({ error: "Tanque no encontrado" });
        return;
      }

      const { diferencia, balance, ventana } = await withTenant(tenantId, (client) =>
        service.sugerirUmbrales(client, tenantId, id)
      );

      const capacidad = Number(tanque.capacidad_total);
      const u = tanque.unidad;
      const cabecera = {
        codigo: tanque.codigo,
        nombre: tanque.tanque_nombre,
        capacidad,
        unidad: u,
      };

      type PuntoDescuadre = {
        descuadreLitros: number;
        movimiento: number;
        leidoEn: string | Date;
        leidoEnAnterior: string | Date;
        nivelAnterior: number;
        despachos: number;
        recepciones: number;
        nivelMedido: number;
        origen: string;
      };
      type PuntoDiferencia = {
        cantidad: number;
        movimiento: number;
        recibidoEn: string | Date;
        documento: string | null;
        nivelAntes: number;
        nivelDespues: number;
        salidas: number;
      };
      const muestraBalance = (balance.muestra ?? []) as PuntoDescuadre[];
      const muestraDiferencia = (diferencia.muestra ?? []) as PuntoDiferencia[];

      // Descuadre y ventana muestran los MISMOS tramos, desarmados igual: lo
      // único que cambia entre las dos hojas es la cuenta de abajo.
      const tramos = {
        columnas: [
          {
            encabezado: "Varilla anterior",
            formato: "texto",
            explicacion: "Fecha y hora de la varilla con la que se compara.",
          },
          {
            encabezado: "Esta varilla",
            formato: "texto",
            explicacion: "Fecha y hora de la varilla de este tramo.",
          },
          {
            encabezado: `Nivel anterior (${u})`,
            formato: "decimal",
            explicacion: "Lo que marcó la varilla anterior.",
          },
          {
            encabezado: `Despachos (${u})`,
            formato: "decimal",
            explicacion: "Lo que salió por vales entre las dos varillas.",
          },
          {
            encabezado: `Recepciones (${u})`,
            formato: "decimal",
            explicacion: "Lo que entró por recepciones entre las dos varillas.",
          },
          {
            encabezado: `Saldo teórico (${u})`,
            formato: "decimal",
            explicacion: "Lo que DEBERÍA haber: nivel anterior − despachos + recepciones.",
          },
          {
            encabezado: `Medido (${u})`,
            formato: "decimal",
            explicacion: "Lo que marcó esta varilla.",
          },
        ] satisfies ColumnaCalibracion[],
        columnaValor: {
          encabezado: `Diferencia (${u})`,
          explicacion: "Medido − saldo teórico. Negativo = faltó combustible. Positivo = sobró.",
        },
        movimientos: muestraBalance.map((m) => m.movimiento),
        filas: muestraBalance.map((m) => ({
          contexto: [
            fechaLima(m.leidoEnAnterior),
            fechaLima(m.leidoEn),
            m.nivelAnterior,
            m.despachos,
            m.recepciones,
            { formula: "{3}-{4}+{5}" },
            m.nivelMedido,
          ],
          valor: { formula: "{7}-{6}" },
          observacion: m.origen === "inicial" ? OBSERVACION_LECTURA_INICIAL : undefined,
        })),
      };

      // En el mismo orden que los campos del formulario del tanque.
      const libro = armarXlsx([
        hojaDeCalibracionPar({
          nombre: "Diferencia en recepción",
          queCuenta: "entregas",
          titulo: "Umbral de diferencia -- de dónde sale la sugerencia",
          queEsCadaFila:
            "Cada fila es una ENTREGA de combustible: lo facturado contra lo que realmente subió " +
            "la varilla. Solo entran las entregas con varilla antes Y después, y sin otra entrega " +
            "en el medio.",
          cabecera,
          pisoHoy: tanque.umbral_diferencia_piso,
          pctHoy: tanque.umbral_diferencia_pct,
          // Acá el "movimiento" de cada fila es lo ENTREGADO: es el volumen
          // que pasó por el medidor del camión, que es el instrumento cuyo
          // error cubre el porcentaje de este umbral.
          unidadValor: u,
          movimientos: muestraDiferencia.map((m) => m.movimiento),
          columnas: [
            {
              encabezado: "Fecha de la entrega",
              formato: "texto",
              explicacion: "Cuándo se recibió el combustible.",
            },
            {
              encabezado: "Documento",
              formato: "texto",
              explicacion: "Factura o guía de remisión de la entrega.",
            },
            {
              encabezado: `Facturado (${u})`,
              formato: "decimal",
              explicacion: "Lo que dice el documento.",
            },
            {
              encabezado: `Varilla antes (${u})`,
              formato: "decimal",
              explicacion: "Nivel medido antes de descargar.",
            },
            {
              encabezado: `Varilla después (${u})`,
              formato: "decimal",
              explicacion: "Nivel medido después de descargar.",
            },
            {
              encabezado: `Salidas en el medio (${u})`,
              formato: "decimal",
              explicacion: "Lo que salió por vales entre las dos varillas.",
            },
            {
              encabezado: `Subió realmente (${u})`,
              formato: "decimal",
              explicacion: "Varilla después − varilla antes + salidas en el medio.",
            },
            {
              encabezado: `Diferencia (${u})`,
              formato: "decimal",
              explicacion: "Subió realmente − facturado. Negativo = llegó menos de lo facturado.",
            },
          ],
          columnaValor: {
            encabezado: `Diferencia que entra en la cuenta (${u})`,
            explicacion:
              "La misma diferencia de la columna anterior. Desde 0101 la cuenta se hace en litros y no en porcentaje: el porcentaje pasó a ser uno de los dos RESULTADOS, no la unidad en la que se mide la muestra.",
          },
          filas: muestraDiferencia.map((m) => ({
            contexto: [
              fechaLima(m.recibidoEn),
              m.documento,
              m.cantidad,
              m.nivelAntes,
              m.nivelDespues,
              m.salidas,
              { formula: "{5}-{4}+{6}" },
              { formula: "{7}-{3}" },
            ],
            valor: { formula: "{8}" },
          })),
        }),
        hojaDeCalibracionPar({
          nombre: "Balance del tanque",
          queCuenta: "tramos",
          titulo: "Piso y porcentaje del balance -- de dónde salen",
          queEsCadaFila:
            "Cada fila es un TRAMO: el espacio entre dos varillas seguidas, con los vales y " +
            "recepciones que pasaron en el medio. Con 28 varillas hay 27 tramos: la primera no " +
            "tiene una anterior contra la cual compararse. De acá sale UN par (piso y " +
            "porcentaje) que sirve para el umbral por tramo Y para el del ciclo: son la misma " +
            "varilla y los mismos medidores, y lo único que los distingue es cuánto movimiento " +
            "suma cada uno. Por eso ya no hay una hoja de ciclo aparte.",
          cabecera,
          pisoHoy: tanque.umbral_descuadre_piso,
          pctHoy: tanque.umbral_descuadre_pct,
          unidadValor: u,
          ...tramos,
        }),
        hojaDeCalibracionPar({
          nombre: "Ventana",
          queCuenta: "tramos",
          titulo: "Piso de la ventana -- de dónde sale",
          queEsCadaFila:
            "Cada fila es un TRAMO, los mismos de la hoja 'Balance del tanque'. La alerta suma " +
            `CON SIGNO los tramos de los últimos ${ventana.diasVentana} días, sin cortar en ` +
            "ninguna recepción. La cuenta de esta hoja es otra: la diferencia va con signo y el " +
            "piso son 2 desviaciones alrededor de la recta, sin sumar su nivel. El porcentaje " +
            "no se vuelve a estimar: es el mismo del balance, porque el medidor es el mismo.",
          cabecera,
          pisoHoy: tanque.umbral_descuadre_ventana_piso,
          pctHoy: tanque.umbral_descuadre_ventana_pct,
          unidadValor: u,
          conSigno: true,
          pctFijo: "pct" in balance ? balance.pct : 0,
          ...tramos,
        }),
        HOJA_COMO_LEERLO,
      ]);

      await registrarAuditoria({
        accion: "combustible.calibracion_exportar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          combustibleId: id,
          codigo: tanque.codigo,
          tramos: muestraBalance.length,
          recepciones: muestraDiferencia.length,
        },
        contexto: contextoAuditoriaModulo(req),
      });

      const archivo = sanearNombreArchivo(`calibracion-${tanque.codigo}.xlsx`);
      res.setHeader("Content-Type", CONTENT_TYPE_XLSX);
      res.setHeader("Content-Disposition", `attachment; filename="${archivo}"`);
      res.send(libro);
    } catch {
      res.status(500).json({ error: "Error al exportar el detalle de calibración" });
    }
  }

  /** PATCH /lecturas/:lecturaId/anular -- marca una lectura mal cargada
   *  como anulada (con motivo obligatorio) y recalcula el nivel del tanque.
   *  La fila NUNCA se borra ni se edita: queda como evidencia de que hubo
   *  un error y quién lo corrigió. Ver migrations/0058. */
  async anularLectura(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const lecturaId = Number(req.params.lecturaId);
      const { motivo } = req.validatedBody as AnularLecturaCombustibleInput;

      // Un perfil de cancha puede anular su propia varilla mal tipeada
      // (matriz robusta, fila 21), pero no en silencio: queda la alerta para
      // que alguien de oficina la mire. Admin y operador no la levantan --
      // ellos SON quienes revisan.
      const dejaAlerta = req.usuario!.rol === "grifero";

      const resultado = await withTenant(tenantId, async (client) => {
        const anulada = await service.anularLectura(
          client,
          tenantId,
          lecturaId,
          req.usuario!.id,
          motivo
        );
        if (anulada) {
          if (dejaAlerta) {
            await service.crearAlertas(client, tenantId, [
              {
                tipo: "lectura_anulada",
                combustibleId: anulada.lectura.combustible_id,
                lecturaId,
                detalle: { motivo, anuladaPor: req.usuario!.nombre },
              },
            ]);
            // A quién avisar se resuelve acá adentro, con el mismo client;
            // el correo sale después del COMMIT (mismo patrón que nivel bajo).
            const destinatarios = await service.destinatariosDeAlertasDeTanque(
              client,
              tenantId,
              anulada.lectura.combustible_id
            );
            return { estado: "anulada" as const, ...anulada, destinatarios };
          }
          return { estado: "anulada" as const, ...anulada, destinatarios: null };
        }

        // El UPDATE no afectó nada: o la lectura no existe en este tenant,
        // o ya estaba anulada. Hay que distinguirlo para no responder 404
        // ante algo que sí existe (y viceversa).
        const existente = await service.getLecturaPorId(client, tenantId, lecturaId);
        return existente ? { estado: "ya_anulada" as const } : { estado: "inexistente" as const };
      });

      if (resultado.estado === "inexistente") {
        return res.status(404).json({ error: "Lectura no encontrada" });
      }
      if (resultado.estado === "ya_anulada") {
        // 409 y no 400: no es un dato mal formado, es un rechazo por el
        // ESTADO actual del recurso -- mismo criterio que el stock
        // insuficiente de repuestos.
        return res.status(409).json({ error: "Esta lectura ya estaba anulada" });
      }

      await registrarAuditoria({
        accion: "combustible.anular_lectura",
        tenantId,
        usuarioId: req.usuario!.id,
        // Solo ids y la referencia, nunca el contenido de negocio -- mismo
        // criterio que el resto de moduleAudit. El motivo SÍ va: es la
        // razón de una acción correctiva, justo lo que la auditoría tiene
        // que poder responder después.
        detalle: {
          lecturaId,
          combustibleId: resultado.lectura.combustible_id,
          motivo,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.lectura_anulada", {
        lecturaId,
        combustibleId: resultado.lectura.combustible_id,
      });

      if (resultado.destinatarios) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "lectura_anulada",
          combustibleId: resultado.lectura.combustible_id,
        });
        await enviarCorreoLecturaAnulada(resultado.destinatarios, {
          tanqueNombre: resultado.tanque.tanque_nombre,
          unidad: resultado.tanque.unidad,
          nivel: Number(resultado.lectura.nivel),
          leidoEn: new Date(resultado.lectura.leido_en).toISOString(),
          anuladaPor: req.usuario!.nombre,
          motivo,
        });
      }

      res.json({ lectura: resultado.lectura, tanque: resultado.tanque });
    } catch {
      res.status(500).json({ error: "Error al anular la lectura" });
    }
  }

  /** POST /combustible/lecturas -- crea una lectura histórica y, si es la
   *  más reciente, actualiza `nivel_actual` (ver
   *  CombustibleRepository.registrarLectura). Único endpoint de Combustible
   *  que participa de la cola offline: `combustible_id` viaja en el body a
   *  propósito, no en la URL -- el motor offline del cliente
   *  (rutasOffline.ts) solo matchea rutas literales, sin parámetros. */
  async registrarLectura(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as RegistrarLecturaCombustibleInput;

      // Si el grifero toma varilla o no lo decide cada empresa (0085), así
      // que no se puede resolver con requireRole: hay que leer la config.
      // Solo se consulta cuando el que llama es grifero -- para admin y
      // operador la respuesta es siempre sí, y no vale una query por lectura.
      if (req.usuario!.rol === "grifero") {
        const puede = await withTenant(tenantId, (client) =>
          service.grifieroRegistraVarilla(client, tenantId)
        );
        if (!puede) {
          res.status(403).json({
            error: "En esta empresa la varilla la toman el administrador o un operador",
          });
          return;
        }
      }

      const { fila, creado } = await withTenant(tenantId, (client) =>
        service.registrarLectura(client, tenantId, req.usuario!.id, data, alcanceDe(req))
      );

      // Reintento de un envío que ya se había guardado (la respuesta
      // original se perdió en la red). No se publica el evento de nuevo --
      // eso ya pasó la primera vez. 200 y no 201 porque esta llamada no
      // creó nada, pero sí es un éxito para la cola offline del dispositivo.
      if (!creado) {
        res.status(200).json(fila ?? { error: "Esta lectura ya se había registrado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.registrar_lectura",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { lecturaId: fila!.lectura.id, combustibleId: data.combustible_id },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.lectura_registrada", {
        lecturaId: fila!.lectura.id,
        combustibleId: data.combustible_id,
        nivel: data.nivel,
      });
      await this.procesarLecturaRegistrada(tenantId, {
        combustibleId: data.combustible_id,
        lecturaId: Number(fila!.lectura.id),
        nivel: data.nivel,
        // pg devuelve TIMESTAMPTZ como Date; el balance necesita el mismo
        // instante exacto que quedó guardado (no `data.leido_en`, que es
        // opcional en el body y puede venir sin definir).
        leidoEn: new Date(fila!.lectura.leido_en).toISOString(),
        rolQueMidio: req.usuario!.rol,
        quienMidio: req.usuario!.nombre ?? req.usuario!.email ?? "Alguien",
      });
      res.status(201).json(fila);
    } catch (err) {
      // Los dos casos van con 400: son datos que se contradicen a sí mismos
      // (un tanque que no existe, un nivel imposible para ese tanque), no
      // fallas del servidor. El 4xx además hace que la cola offline los
      // descarte sin reintentar y los reporte, en vez de reintentar para
      // siempre algo que nunca va a entrar (ver esErrorPermanente() en
      // client/src/offline/offlineSync.ts).
      if (
        err instanceof Error &&
        (err.message.includes("no existe en este tenant") ||
          err.message.includes("supera la capacidad del tanque") ||
          // Precintos (0095): falta el número de un punto, o el punto no es
          // de este tanque. Corregible con el tanque delante.
          err.message.includes("usa precintos") ||
          // Totalizador (0096): falta la lectura del surtidor, o el surtidor
          // indicado no alimenta a este tanque (0098).
          err.message.includes("usa totalizador") ||
          err.message.includes("no alimenta a este tanque") ||
          err.message.includes("no es de este tanque"))
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      // Un código de la cola reusado para otro registro (409 de idempotentInsert).
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al registrar lectura de combustible" });
    }
  }

  // ── Despachos (Fase B) ─────────────────────────────────────────────────

  /** POST /despachos -- crea el vale digital. Único endpoint de despachos
   *  que participa de la cola offline (ver registry.ts): equipo_id/
   *  combustible_id viajan en el body a propósito, mismo motivo que
   *  combustible_id en /lecturas (rutasOffline.ts solo matchea rutas
   *  literales, sin parámetros). */
  async crearDespacho(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearDespachoCombustibleInput;

      // medidor_omitido lo pone solo el servicio de la compra en ruta.
      if (data.medidor_omitido) {
        res.status(400).json({ error: "medidor_omitido no se envía en un despacho" });
        return;
      }

      if (req.usuario!.rol === "encargado_urea" && data.producto !== "urea") {
        res
          .status(403)
          .json({ error: "El Encargado de Urea solo puede registrar despachos de Urea" });
        return;
      }

      // Los roles de cancha (0085) comparten este endpoint con los de
      // oficina, pero cada uno tiene UN solo origen permitido -- y eso
      // depende del body, no de la ruta, así que requireRole no puede
      // verlo. Antes de tocar la base: un permiso que se evalúa después de
      // escribir no es un permiso.
      const noPermitido = service.motivoOrigenNoPermitido(
        req.usuario!.rol,
        data.origen,
        data.tanqueta_lugar,
        data.origen === "tanque_propio" ? data.tipo_destino : undefined
      );
      if (noPermitido) {
        res.status(403).json({ error: noPermitido });
        return;
      }

      const { fila, creado } = await withTenant(tenantId, (client) =>
        service.crearDespacho(
          client,
          tenantId,
          req.usuario!.id,
          data,
          alcanceDe(req),
          esPerfilConTanqueta(req.usuario!.rol) ? (req.usuario!.dni ?? "") : undefined
        )
      );

      // Reintento de un envío que ya se había guardado -- mismo criterio
      // que registrarLectura: 200 (no 201, no creó nada) para que la cola
      // offline lo dé por sincronizado sin duplicar auditoría ni evento.
      if (!creado) {
        res.status(200).json(fila ?? { error: "Este despacho ya se había registrado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.despacho_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          despachoId: fila!.id,
          origen: data.origen,
          // Uno de los dos pares identifica el papel, según el origen
          // (0109). Los dos van siempre: la bitácora tiene que poder decir
          // QUÉ se registró, y una compra externa sin comprobante en el
          // detalle sería una línea que no se puede cruzar con nada.
          serieTalonario: data.serie_talonario ?? null,
          nVale: data.n_vale ?? null,
          comprobanteTipo: data.comprobante_tipo ?? null,
          comprobanteNumero: data.comprobante_numero ?? null,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      if (data.tanqueta_destino_id !== undefined && data.tanqueta_equipo_id !== undefined) {
        await registrarAuditoria({
          accion: "combustible.tanqueta_asignar",
          tenantId,
          usuarioId: req.usuario!.id,
          detalle: {
            tanquetaId: data.tanqueta_destino_id,
            equipoId: data.tanqueta_equipo_id,
            despachoId: fila!.id,
          },
          contexto: contextoAuditoriaModulo(req),
        });
      }
      await publicarEventoTenant(tenantId, "combustible.despacho_creado", {
        despachoId: fila!.id,
        producto: data.producto,
      });
      await this.procesarAlertasDespachoCreado(
        tenantId,
        fila!.id,
        data,
        fila!.tanque_excedente_id == null ? null : Number(fila!.tanque_excedente_id),
        Number(fila!.cantidad)
      );
      if (data.origen === "tanqueta") {
        await this.procesarAlertaTanquetaSobregirada(tenantId, Number(fila!.id), data);
      }
      res.status(201).json(fila);
      // Solo el vale del almacén mueve el depósito: la compra en ruta no
      // pasa por él y no puede cambiar un conteo. Corre con la respuesta ya
      // enviada: re-evaluar conteos nunca demora el registro del vale.
      if (fila!.producto === "urea" && fila!.origen === "almacen") {
        await this.procesarConteosUreaAlterados(
          tenantId,
          new Date(fila!.despachado_en).toISOString(),
          {
            tipo: "vale",
            id: Number(fila!.id),
            fecha: new Date(fila!.despachado_en).toISOString(),
            descripcion: `el vale ${fila!.serie_talonario}-${fila!.n_vale}`,
          }
        );
      }
    } catch (err) {
      this.responderErrorDeDespacho(err, res);
    }
  }

  /** El mapeo de los errores de un despacho a su código HTTP. Lo comparten el
   *  vale/compra suelto y la compra en ruta unificada: el mismo mensaje tiene que
   *  dar el mismo código, porque `esErrorPermanente` de la cola offline descarta
   *  los 4xx y reintenta los 5xx para siempre. */
  private responderErrorDeDespacho(err: unknown, res: Response) {
    // Los errores de negocio TIPADOS van primero (ver tanquetas.service.ts
    // y resolverFactorPresentacionUrea): traen su propio status y no
    // dependen de que alguien acierte un `includes` acá abajo. Esa lista de
    // strings queda para los errores viejos que todavía no se migraron --
    // lo nuevo sale como AppError.
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (
      err instanceof Error &&
      // "registrado" = vale; "registrada" = boleta/factura (0109). Los dos
      // géneros a propósito: el mensaje nombra el papel que el cargador
      // tiene en la mano, y este `includes` es lo único que separa un 409
      // de un 500 que la cola offline reintentaría para siempre.
      (err.message.includes("ya está registrado") || err.message.includes("ya está registrada"))
    ) {
      // 409: no es un dato mal formado, es el mismo papel cargado dos
      // veces -- mismo criterio que el vale duplicado del punto 5. Y es un
      // 4xx a propósito: `esErrorPermanente` de offlineSync descarta la
      // entrada en vez de reintentarla, que es justo lo que corresponde
      // cuando el despacho YA está en la base.
      res.status(409).json({ error: err.message });
      return;
    }
    if (
      err instanceof Error &&
      (err.message.includes("el contómetro marcó") ||
        // Tanquetas (0114): llenarla desde el tanque o cargar desde ella.
        err.message.includes("la tanqueta") ||
        // Despacho de excedente de cisterna (0112) y de lo que quedó en ella (0168).
        err.message.includes("el excedente") ||
        err.message.includes("no existe en este tenant") ||
        err.message.includes("no tiene tipo de medidor configurado") ||
        err.message.includes("se mide por") ||
        err.message.includes("está desactivado y no puede despachar") ||
        err.message.includes("y el vale dice") ||
        // Grifo del rol equivocado (migrations/0065).
        err.message.includes("no está marcado como") ||
        // Salto de numeración imposible de tipeo (5ª auditoría).
        err.message.includes("salta") ||
        // Totalizador (0094): faltaba en un tanque que lo usa, o vino en uno
        // que no. Sin esto era un 500, y la cola offline reintenta los 5xx
        // para siempre.
        err.message.includes("usa totalizador") ||
        // Surtidor (0098): el indicado no alimentaba al tanque, el tanque
        // tiene varios y no se dijo cuál, o no tenía ninguno conectado.
        err.message.includes("el surtidor indicado") ||
        err.message.includes("más de un surtidor") ||
        err.message.includes("ningún surtidor conectado"))
    ) {
      // Todos estos son datos que se contradicen a sí mismos o a una
      // fila que el propio request referenció mal -- 400, corregible ahí
      // mismo con el papel en la mano (ver el punto 5 del documento).
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: "Error al registrar el despacho" });
  }

  /** POST /compras-ruta -- una boleta o factura con combustible, urea o los
   *  dos (0135). Cada producto queda como su propio despacho, con sus
   *  validaciones, su auditoría y sus alertas de siempre; la cabecera guarda el
   *  total del papel y el cuadre. Todo en UNA transacción: se guardan los dos o
   *  ninguno.
   *
   *  Participa de la cola offline (ver registry.ts): el reintento con el mismo
   *  cliente_uuid devuelve 200 y no duplica nada. */
  async crearCompraRuta(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearCompraRutaInput;
      const usuario = req.usuario!;

      // Cada sección pide SU permiso: el middleware de la ruta solo exige uno
      // de los dos, y un conductor con uno solo no puede colar el otro
      // producto por el body. Antes de tocar la base.
      if (
        data.combustible &&
        !pestanaPermitida(usuario, "combustible", "tanques:registrar_despacho")
      ) {
        res.status(403).json({ error: "Tu perfil no registra compras de combustible" });
        return;
      }
      if (data.urea && !pestanaPermitida(usuario, "combustible", "urea:registrar_compra")) {
        res.status(403).json({ error: "Tu perfil no registra compras de urea" });
        return;
      }
      const noPermitido = service.motivoOrigenNoPermitido(usuario.rol, "compra_externa");
      if (noPermitido) {
        res.status(403).json({ error: noPermitido });
        return;
      }

      const { fila, creado, entradas } = await withTenant(tenantId, (client) =>
        service.crearCompraRuta(client, tenantId, usuario.id, data, alcanceDe(req), usuario.rol)
      );

      // Reintento de un envío que ya se había guardado: 200 y no 201, para que
      // la cola offline lo dé por sincronizado sin duplicar auditoría ni evento.
      if (!creado) {
        res.status(200).json(fila ?? { error: "Esta compra ya se había registrado" });
        return;
      }

      const compra = fila!.compra;
      // La compra YA está guardada: un fallo de bitácora, evento o alertas no la
      // convierte en 500 (la cola reintentaría y recibiría 200 sin rehacerlos).
      try {
        await registrarAuditoria({
          accion: "combustible.compra_ruta_crear",
          tenantId,
          usuarioId: usuario.id,
          detalle: {
            compraId: compra.id,
            comprobanteTipo: compra.comprobante_tipo,
            comprobanteNumero: compra.comprobante_numero,
            proveedorOtro: data.proveedor_otro ?? null,
            totalBoleta: compra.total_boleta,
            totalSistema: compra.total_sistema,
            diferencia: compra.diferencia,
            despachoCombustibleId: compra.despacho_combustible_id,
            despachoUreaId: compra.despacho_urea_id,
          },
          contexto: contextoAuditoriaModulo(req),
        });

        // La compra se acepta siempre; si un conductor con viaje compró para otra
        // unidad (p. ej. el encargado corrigió el viaje sin señal), queda marcado.
        if (usuario.rol === "conductor_ruta") {
          const viaje = await withTenant(tenantId, (client) =>
            viajes.unidadDelViajeActivo(client, tenantId, usuario.dni ?? "")
          );
          // La unidad de la compra es la que quedó en su cabecera: la registrada o, si se escribió, la
          // placa (que en un viaje de unidad escrita sale como `placa_codigo`).
          const mismaUnidad =
            viaje?.equipo_id == null
              ? compra.placa_sin_alta !== null && compra.placa_sin_alta === viaje?.placa_codigo
              : compra.unidad_equipo_id !== null &&
                Number(viaje.equipo_id) === Number(compra.unidad_equipo_id);
          if (viaje && !mismaUnidad) {
            await registrarAuditoria({
              accion: "combustible.compra_ruta_unidad_distinta_viaje",
              tenantId,
              usuarioId: usuario.id,
              detalle: {
                compraId: compra.id,
                viajeId: viaje.viaje_id,
                equipoDelViaje: viaje.equipo_id,
                equipoEnviado: data.equipo_id ?? null,
                placaEnviada: data.placa_sin_alta ?? null,
              },
              contexto: contextoAuditoriaModulo(req),
            });
          }
        }

        // Cada despacho deja su rastro como si se hubiera registrado suelto: la
        // bitácora, el tiempo real y las alertas no distinguen de dónde vino.
        const despachos = [
          { entrada: entradas.combustible, fila: fila!.despacho_combustible },
          { entrada: entradas.urea, fila: fila!.despacho_urea },
        ];
        for (const { entrada, fila: despacho } of despachos) {
          if (!entrada || !despacho) continue;
          await registrarAuditoria({
            accion: "combustible.despacho_crear",
            tenantId,
            usuarioId: usuario.id,
            detalle: {
              despachoId: despacho.id,
              origen: entrada.origen,
              serieTalonario: null,
              nVale: null,
              comprobanteTipo: entrada.comprobante_tipo ?? null,
              comprobanteNumero: entrada.comprobante_numero ?? null,
              compraRutaId: compra.id,
            },
            contexto: contextoAuditoriaModulo(req),
          });
          await publicarEventoTenant(tenantId, "combustible.despacho_creado", {
            despachoId: despacho.id,
            producto: entrada.producto,
          });
          await this.procesarAlertasDespachoCreado(
            tenantId,
            despacho.id,
            entrada,
            null,
            Number(despacho.cantidad)
          );
        }
      } catch (err) {
        logger.warn(
          { err, tenantId, compraId: compra.id },
          "Compra en ruta guardada; falló el rastro posterior"
        );
      }
      res.status(201).json(fila);
    } catch (err) {
      this.responderErrorDeDespacho(err, res);
    }
  }

  /** GET /compras-ruta -- el historial UNIFICADO: una fila por boleta, con su
   *  combustible y su urea juntos y el estado de la foto. El conductor solo ve
   *  lo que él registró; cada producto sale solo si el perfil ve su historial. */
  async listarComprasRuta(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;
      const usuario = req.usuario!;
      const productos: ("combustible" | "urea")[] = [];
      if (pestanaPermitida(usuario, "combustible", "tanques:historial_compras")) {
        productos.push("combustible");
      }
      if (
        pestanaPermitida(usuario, "combustible", "urea:historial_compras") ||
        pestanaPermitida(usuario, "combustible", "urea:vista")
      ) {
        productos.push("urea");
      }
      const boletas = await withTenant(tenantId, (client) =>
        service.listarBoletasRuta(client, tenantId, {
          desde,
          hasta,
          soloUsuarioId: soloSuyas(req),
          productos,
        })
      );
      res.json(boletas);
    } catch {
      res.status(500).json({ error: "Error al listar las compras en ruta" });
    }
  }

  /** POST /compras-ruta/por-uuid/:clienteUuid/comprobante -- la foto única de
   *  la boleta. Se adjunta a cada despacho de la compra (el historial de cada
   *  producto necesita "ver comprobante" sobre su propia fila), pero el
   *  conductor la sube UNA vez. Apunta por el uuid de la compra porque, si se
   *  sacó sin señal, la compra todavía no tiene id. */
  async subirComprobanteCompraRuta(
    req: Request,
    res: Response,
    /** "uuid": la foto encolada offline (la compra aún no tiene id). "despacho":
     *  desde el historial, con el id de CUALQUIERA de los despachos de la boleta. */
    via: "uuid" | "despacho" = "uuid"
  ) {
    try {
      const tenantId = getTenantId(req);
      const archivo = req.file!;
      const { motivo } = req.validatedBody as SubirComprobanteCompraInput;
      const usuario = req.usuario!;
      const compraUuid = (req.params.clienteUuid ?? "").toLowerCase();
      const despachoIdParam = Number(req.params.despachoId);
      if (via === "despacho" && !Number.isInteger(despachoIdParam)) {
        res.status(404).json({ error: "Compra no encontrada" });
        return;
      }
      // Desde el historial se apunta con el id de un despacho: los de la misma
      // boleta se resuelven acá, antes del bucle.
      const hermanos =
        via === "despacho"
          ? await service.resolverDespachosDeLaBoleta(tenantId, despachoIdParam)
          : [];

      const productos = [
        { producto: "combustible" as const, pestana: "tanques:registrar_despacho" },
        { producto: "urea" as const, pestana: "urea:registrar_compra" },
      ];
      const resultados: {
        producto: "combustible" | "urea";
        despachoId: number;
        resultado: Awaited<ReturnType<typeof service.subirComprobante>>;
      }[] = [];
      for (const { producto, pestana } of productos) {
        if (!pestanaPermitida(usuario, "combustible", pestana)) continue;
        const despachoId =
          via === "despacho"
            ? (hermanos.find((h) => h.producto === producto)?.id ?? null)
            : await service.resolverDespachoPorClienteUuid(
                tenantId,
                uuidDerivado(compraUuid, producto),
                ambitoDe(req)
              );
        if (despachoId === null) continue;
        resultados.push({
          producto,
          despachoId,
          resultado: await service.subirComprobante(
            tenantId,
            despachoId,
            {
              buffer: archivo.buffer,
              mimeType: archivo.mimetype,
              nombreOriginal: archivo.originalname,
            },
            usuario.id,
            motivo,
            producto,
            soloSuyas(req)
          ),
        });
      }
      if (resultados.length === 0) {
        res.status(404).json({ error: "Compra no encontrada" });
        return;
      }

      const nuevos = resultados.flatMap(({ producto, despachoId, resultado }) =>
        resultado.estado === "guardado" ? [{ producto, despachoId, resultado }] : []
      );
      for (const { producto, despachoId, resultado } of nuevos) {
        await registrarAuditoria({
          accion: resultado.reemplazo
            ? "combustible.comprobante_reemplazar"
            : "combustible.comprobante_adjuntar",
          tenantId,
          usuarioId: usuario.id,
          detalle: {
            despachoId,
            nombreArchivo: archivo.originalname,
            bytes: archivo.size,
            ...(resultado.reemplazo ? { motivo } : {}),
          },
          contexto: contextoAuditoriaModulo(req),
        });
        await publicarEventoTenant(tenantId, "combustible.comprobante_adjuntado", {
          despachoId,
          producto,
        });
      }
      // Mismos códigos que la foto de un despacho suelto: esta subida viene de
      // la cola offline, que descarta todo 4xx y reintenta todo 5xx.
      for (const { resultado } of resultados) {
        if (resultado.estado === "no_encontrado") {
          res.status(404).json({ error: "Compra no encontrada" });
          return;
        }
        if (resultado.estado === "no_aplica") {
          res.status(400).json({ error: resultado.razon });
          return;
        }
        if (resultado.estado === "falta_motivo") {
          res.status(400).json({
            error:
              "esta compra ya tiene un comprobante adjunto y el que subís es otro archivo -- " +
              "indicá el motivo del reemplazo (la foto anterior era ilegible, estaba cortada, etc.)",
          });
          return;
        }
        if (resultado.estado === "conflicto") {
          res.status(409).json({
            error:
              "se subió otra foto de esta compra al mismo tiempo y quedó esa. Revisala y, " +
              "si hay que reemplazarla, indicá el motivo",
          });
          return;
        }
      }

      const filas = Object.fromEntries(
        resultados.map(({ producto, resultado }) => [
          producto,
          "fila" in resultado ? resultado.fila : null,
        ])
      );
      // Todo era reenvío de la cola: 200 y no 201, no se creó nada.
      res.status(nuevos.length === 0 ? 200 : 201).json(filas);
    } catch (err) {
      logger.warn({ err, tenantId: getTenantId(req) }, "No se pudo subir el comprobante");
      res.status(500).json({ error: "Error al subir el comprobante" });
    }
  }

  /** PATCH /despachos/:despachoId/anular -- la válvula de escape del punto 3
   *  del documento de diseño. Mismo mecanismo exacto que anularLectura y
   *  anularPrecio: 404 si no existe en este tenant, 409 si ya estaba anulada
   *  (para no pisar el motivo y el autor de la anulación original, que son la
   *  evidencia de quién corrigió qué). */
  async anularDespacho(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const despachoId = Number(req.params.despachoId);
      const { motivo } = req.validatedBody as AnularDespachoCombustibleInput;

      const resultado = await withTenant(tenantId, async (client) => {
        const anulado = await service.anularDespacho(
          client,
          tenantId,
          despachoId,
          req.usuario!.id,
          motivo
        );
        if (anulado) return { estado: "anulada" as const, despacho: anulado };

        const existente = await service.getDespachoPorId(client, tenantId, despachoId);
        return existente ? { estado: "ya_anulada" as const } : { estado: "inexistente" as const };
      });

      if (resultado.estado === "inexistente") {
        res.status(404).json({ error: "Despacho no encontrado" });
        return;
      }
      if (resultado.estado === "ya_anulada") {
        res.status(409).json({ error: "Este despacho ya estaba anulado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.despacho_anular",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          despachoId,
          serieTalonario: resultado.despacho.serie_talonario,
          nVale: resultado.despacho.n_vale,
          comprobanteTipo: resultado.despacho.comprobante_tipo,
          comprobanteNumero: resultado.despacho.comprobante_numero,
          motivo,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.despacho_anulado", {
        despachoId,
        producto: resultado.despacho.producto,
      });
      await this.procesarAlertaAnulacion(tenantId, despachoId, motivo, {
        // 0109: una compra externa anulada no tiene vale. El correo y la
        // alerta la nombran por su comprobante.
        serieTalonario: resultado.despacho.serie_talonario,
        nVale: resultado.despacho.n_vale,
        comprobanteTipo: resultado.despacho.comprobante_tipo,
        comprobanteNumero: resultado.despacho.comprobante_numero,
      });
      res.json(resultado.despacho);
      const d = resultado.despacho;
      if (d.producto === "urea" && d.origen === "almacen") {
        await this.procesarConteosUreaAlterados(tenantId, new Date(d.despachado_en).toISOString(), {
          tipo: "vale_anulado",
          id: despachoId,
          fecha: new Date(d.despachado_en).toISOString(),
          descripcion: `la anulación del vale ${d.serie_talonario}-${d.n_vale}`,
        });
      }
    } catch (err) {
      // Un vale de llenado con cargas encima no se anula (409, auditoría H-5).
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al anular el despacho" });
    }
  }

  /** Lo mismo que hace un despacho con el talonario (hueco revelado, vale fuera de
   *  orden, hueco llenado a destiempo), para los vales que NO son un despacho: el
   *  de una asignación de tanqueta (0141) y el de las líneas de un reparto de
   *  excedente (0140). Mismo tipo de alertas y mismos correos; sin despacho al que
   *  anclarlas, van ancladas a la serie y el número. Best-effort: nunca lanza. */
  private async procesarAlertasValesDeTanqueta(
    tenantId: string,
    vales: { serie: string; n: number }[]
  ) {
    try {
      const porSerie = new Map<string, number[]>();
      for (const v of vales) porSerie.set(v.serie, [...(porSerie.get(v.serie) ?? []), v.n]);
      for (const [serie, numeros] of porSerie) {
        const { revision, admins } = await withTenant(tenantId, async (client) => {
          const revision = await revisarValesDeTalonario(client, tenantId, serie, numeros);
          const nuevas = [
            ...revision.huecos.map((h) => ({
              tipo: "hueco_detectado" as const,
              serieTalonario: serie,
              nVale: h.n,
              detalle: { revelado_por_vale: h.reveladoPor } as Record<string, unknown>,
            })),
            ...revision.fueraDeOrden.map((f) => ({
              tipo: "vale_fuera_de_orden" as const,
              serieTalonario: serie,
              nVale: f.n,
              detalle: { maxAnteriorDeLaSerie: f.maximo } as Record<string, unknown>,
            })),
            ...revision.tardios.map((n) => ({
              tipo: "despacho_tardio" as const,
              serieTalonario: serie,
              nVale: n,
              detalle: {
                nota: "El vale llegó después de que el hueco se congelara como anomalía",
              } as Record<string, unknown>,
            })),
          ];
          if (nuevas.length === 0) return { revision, admins: [] };
          const creadas = await service.crearAlertas(client, tenantId, nuevas);
          return {
            revision,
            admins: await service.findDestinatariosAlertasCombustible(
              client,
              tenantId,
              grifoDeAlertas(creadas)
            ),
          };
        });

        const reveladores = [...new Set(revision.huecos.map((h) => h.reveladoPor))];
        for (const revelador of reveladores) {
          const faltantes = revision.huecos.filter((h) => h.reveladoPor === revelador);
          await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
            tipo: "hueco_detectado",
            serieTalonario: serie,
            valesFaltantes: faltantes.map((h) => h.n),
          });
          await enviarCorreoAlertaHueco(admins, {
            serieTalonario: serie,
            valesFaltantes: faltantes.map((h) => h.n),
            nValeQueLoRevelo: revelador,
          });
        }
        for (const f of revision.fueraDeOrden) {
          const papel = { serieTalonario: serie, nVale: f.n };
          await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
            tipo: "vale_fuera_de_orden",
            ...papel,
          });
          await enviarCorreoValeFueraDeOrden(admins, { ...papel, maxAnteriorDeLaSerie: f.maximo });
        }
        for (const n of revision.tardios) {
          const papel = { serieTalonario: serie, nVale: n };
          await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
            tipo: "despacho_tardio",
            ...papel,
          });
          await enviarCorreoDespachoTardio(admins, papel);
        }
      }
    } catch (err) {
      logger.error({ err, tenantId }, "No se pudo revisar el talonario de los vales de tanqueta");
    }
  }

  /** Best-effort, mismo contrato "nunca lanza" que publicarEventoTenant():
   *  corre después de que la transacción de crearDespacho ya confirmó, así
   *  que un fallo acá no puede convertir un 201 real en un 500. */
  private async procesarAlertasDespachoCreado(
    tenantId: string,
    despachoId: number,
    data: CrearDespachoCombustibleInput,
    tanqueExcedenteId: number | null = null,
    /** Los litros que QUEDARON en la fila. Para urea no se pueden recalcular
     *  desde el body: el factor sale del catálogo del tenant (0116) y es el
     *  congelado en la fila el que vale. */
    cantidadDelVale = 0
  ) {
    // UREA: rama completamente separada -- ver procesarAlertasDespachoUrea().
    // Los controles de abajo (sobredespacho, medidor inconsistente, consumo
    // excedido) hablan de conceptos que la urea no tiene (tanque, capacidad
    // en gal/L, horómetro como control PRINCIPAL) y mezclarlos acá sería
    // repetir el mismo error que forzó a reescribir el CHECK de la migración
    // 0092: dos formas de vale distintas no comparten una sola validación.
    if (data.producto === "urea") {
      await this.procesarAlertasDespachoUrea(tenantId, despachoId, data, cantidadDelVale);
      return;
    }

    const serieTalonario = data.serie_talonario;
    const nVale = data.n_vale;

    // Desde 0109 una compra externa de combustible no trae vale: su papel es
    // la boleta o la factura del proveedor. Eso parte los controles de abajo
    // en dos grupos.
    //
    //  - Los del TALONARIO (hueco revelado, vale fuera de orden, vale
    //    recargado, y resolver un hueco ya alertado) miran la SECUENCIA de
    //    una serie. Sin serie no hay secuencia: se saltean. Meterlos igual
    //    no solo sería inútil, sería dañino -- una compra en ruta entrando
    //    en el correlativo del talonario propio genera huecos fantasma en
    //    el único control del módulo que no puede volverse ruidoso.
    //
    //  - Los demás (medidor, consumo, sobredespacho, tope diario,
    //    retroactivo) son del EQUIPO o de la fecha, no del papel, y aplican
    //    exactamente igual. Se anclan en `despachoId`, que 0109 sumó como
    //    ancla válida justo para esto.
    const tieneVale = serieTalonario !== undefined && nVale !== undefined;
    const papel = {
      serieTalonario: serieTalonario ?? null,
      nVale: nVale ?? null,
      comprobanteTipo: data.comprobante_tipo ?? null,
      comprobanteNumero: data.comprobante_numero ?? null,
    };
    try {
      const {
        huecos,
        exceso,
        excedeTanque,
        medidor,
        fueraDeOrden,
        tope,
        retro,
        recargado,
        consumo,
        totalizador,
        llegoTarde,
        admins,
      } = await withTenant(tenantId, async (client) => {
        // El vale que acaba de llegar puede estar llenando un hueco ya
        // alertado (offline que sincronizó) -- esto corre siempre, sin
        // condicionar, y no hace nada si no había ninguna alerta abierta.
        //
        // Si el hueco YA se había congelado como anomalía, no lo resuelve
        // (la anomalía es inmutable): devuelve `llegoTarde` y se registra
        // el despacho_tardio del punto 4 -- que alguien se acuerde de un
        // vale dos días después es una señal, no algo a corregir en
        // silencio.
        const { llegoTarde } = tieneVale
          ? await service.resolverAlertaHuecoSiExiste(
              client,
              tenantId,
              "combustible",
              serieTalonario!,
              nVale!
            )
          : { llegoTarde: false };

        const huecos = tieneVale
          ? await service.detectarHuecosRevelados(
              client,
              tenantId,
              "combustible",
              serieTalonario!,
              despachoId,
              nVale!
            )
          : [];

        // Vale cargado POR DEBAJO del máximo de su serie (0077). Si venía a
        // llenar un hueco alertado, `llegoTarde`/el UPDATE de arriba ya lo
        // explicaron y no hay nada que reportar: lo sospechoso es el vale
        // desordenado que NADIE estaba esperando.
        const maxAnterior = tieneVale
          ? await service.detectarValeFueraDeOrden(
              client,
              tenantId,
              "combustible",
              serieTalonario!,
              despachoId,
              nVale!
            )
          : null;
        const huecoLoEsperaba = tieneVale
          ? await service.existioHuecoPara(client, tenantId, "combustible", serieTalonario!, nVale!)
          : false;
        const fueraDeOrden = maxAnterior !== null && !huecoLoEsperaba ? maxAnterior : null;

        // Sobredespacho (0069/0070): solo aplica si el vale fue a un equipo.
        // Devuelve null en el caso normal -- sin capacidad configurada, sin
        // unidad conocida, o sin exceso (ver evaluarSobredespacho).
        const exceso = data.equipo_id
          ? await service.evaluarSobredespacho(
              client,
              tenantId,
              data.equipo_id,
              // El despacho de un excedente (0112) no tiene tanque: la unidad
              // de `cantidad` es la del tanque de la recepción.
              data.combustible_id ?? tanqueExcedenteId,
              data.cantidad!,
              // La compra en ruta no tiene tanque: la unidad es la de su boleta (0158).
              data.origen === "compra_externa" && data.producto === "combustible"
                ? (data.cantidad_unidad ?? "gal")
                : null
            )
          : null;

        // El vale contra el tanque de ORIGEN (0128): mayor que su capacidad o
        // que su nivel de ese día. No bloquea; el vale es la evidencia.
        const excedeTanque = data.combustible_id
          ? await service.evaluarValeExcedeTanque(
              client,
              tenantId,
              data.combustible_id,
              data.despachado_en ?? new Date().toISOString(),
              data.cantidad!
            )
          : null;

        // Medidor que no cierra con el anterior (punto 5 del documento,
        // migración 0073). Igual que el sobredespacho: no bloquea el vale,
        // solo lo marca. Se evalúa contra el ÚLTIMO despacho vigente de ese
        // equipo, así que el primero de cada equipo nunca alerta.
        const medidor = data.equipo_id
          ? await service.evaluarMedidorInconsistente(client, tenantId, data.equipo_id, {
              lecturaHorometro: data.lectura_horometro ?? null,
              lecturaOdometro: data.lectura_odometro ?? null,
              despachadoEn: data.despachado_en ?? new Date().toISOString(),
              despachoId,
              origen: data.origen,
            })
          : null;

        // Tope diario por actor (0079): lo que le faltaba al sobredespacho,
        // que mira UN vale. Acá el problema es la SUMA de 24 h, así que
        // aplica también a los destinos sin equipo -- planta y reserva no
        // tenían ningún techo hasta ahora.
        // El vale fechado muy atrás (0081): la cola offline produce horas,
        // no semanas. Un vale con tres semanas de atraso no es
        // sincronización, es alguien eligiendo una fecha -- el red team lo
        // usó para sacar un despacho del reporte de controles.
        const retro = await service.evaluarDespachoRetroactivo(
          client,
          tenantId,
          data.combustible_id ?? null,
          despachoId,
          data.despachado_en ?? new Date().toISOString()
        );

        // El número de vale que vuelve con OTRA cantidad (0081). Reutilizar
        // el número es la corrección de un tipeo funcionando; que la
        // cantidad cambie es lo que hay que mirar.
        // "El mismo número de vale vuelve con OTRA cantidad" solo existe si
        // hay número de vale. El equivalente de la compra externa --la misma
        // boleta cargada dos veces-- lo ataja antes el índice único de 0109,
        // que la rechaza de plano en vez de alertar.
        const recargado = tieneVale
          ? await service.evaluarValeRecargado(
              client,
              tenantId,
              "combustible",
              serieTalonario!,
              nVale!,
              data.cantidad!
            )
          : null;

        // Consumo por hora de motor / por km (0088). Es el único control que
        // ve el combustible que sale CON vale y no llega a la máquina.
        const consumo = data.equipo_id
          ? await service.evaluarConsumoExcedido(client, tenantId, data.equipo_id, {
              despachoId,
              lecturaHorometro: data.lectura_horometro ?? null,
              lecturaOdometro: data.lectura_odometro ?? null,
            })
          : null;

        // Totalizador acumulativo contra los litros del vale (0094). null si el
        // tanque no lo usa o si es el primer vale de la cadena.
        const totalizador = await service.evaluarTotalizador(client, tenantId, {
          despachoId,
          combustibleId: data.combustible_id ?? null,
          totalizador: data.totalizador_lectura ?? null,
          cantidad: data.cantidad!,
          despachadoEn: data.despachado_en ?? new Date().toISOString(),
        });

        // Una unidad sin alta no tiene tope propio, y juntar todas las placas libres en
        // un solo "destino" mezclaría camiones distintos y daría alertas falsas.
        const tope =
          data.tipo_destino === "unidad_sin_alta" || data.tipo_destino === "otro"
            ? null
            : await service.evaluarTopeDiario(client, tenantId, {
                despachoId,
                equipoId: data.equipo_id ?? null,
                tipoDestino: data.tipo_destino,
                despachadoEn: data.despachado_en ?? new Date().toISOString(),
              });

        // El equipo es de otro grifo (0100). Solo alerta, sin correo: los
        // equipos se prestan entre plantas.
        const deOtroGrifo = await service.detectarEquipoDeOtroGrifo(client, tenantId, despachoId);

        const nuevas = [
          ...(deOtroGrifo
            ? [
                {
                  tipo: "equipo_de_otro_grifo" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  combustibleId: data.combustible_id ?? null,
                  detalle: { ...deOtroGrifo } as Record<string, unknown>,
                },
              ]
            : []),
          ...(consumo
            ? [
                {
                  tipo: "consumo_excedido" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: { ...consumo, equipoId: data.equipo_id } as Record<string, unknown>,
                },
              ]
            : []),
          ...huecos.map((n) => ({
            tipo: "hueco_detectado" as const,
            serieTalonario,
            nVale: n,
            despachoId,
            detalle: { revelado_por_vale: nVale } as Record<string, unknown>,
          })),
          ...(exceso
            ? [
                {
                  tipo: "sobredespacho" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: { ...exceso, equipoId: data.equipo_id } as Record<string, unknown>,
                },
              ]
            : []),
          ...(excedeTanque
            ? [
                {
                  tipo: "vale_excede_tanque" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  combustibleId: data.combustible_id ?? null,
                  detalle: { ...excedeTanque } as Record<string, unknown>,
                },
              ]
            : []),
          ...(tope
            ? [
                {
                  tipo: "tope_diario_excedido" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: { ...tope } as Record<string, unknown>,
                },
              ]
            : []),
          ...(retro
            ? [
                {
                  tipo: "despacho_retroactivo" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: { ...retro } as Record<string, unknown>,
                },
              ]
            : []),
          ...(recargado
            ? [
                {
                  tipo: "vale_recargado" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: { ...recargado } as Record<string, unknown>,
                },
              ]
            : []),
          ...(fueraDeOrden !== null
            ? [
                {
                  tipo: "vale_fuera_de_orden" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: { maxAnteriorDeLaSerie: fueraDeOrden } as Record<string, unknown>,
                },
              ]
            : []),
          ...(medidor
            ? [
                {
                  tipo: "medidor_inconsistente" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: { ...medidor, equipoId: data.equipo_id } as Record<string, unknown>,
                },
              ]
            : []),
          ...(totalizador
            ? [
                {
                  tipo:
                    totalizador.motivo === "retroceso"
                      ? ("totalizador_retroceso" as const)
                      : ("totalizador_salto" as const),
                  serieTalonario,
                  nVale,
                  despachoId,
                  combustibleId: data.combustible_id ?? null,
                  detalle: { ...totalizador } as Record<string, unknown>,
                },
              ]
            : []),
          ...(llegoTarde
            ? [
                {
                  tipo: "despacho_tardio" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  detalle: {
                    nota: "El vale llegó después de que el hueco se congelara como anomalía",
                  } as Record<string, unknown>,
                },
              ]
            : []),
        ];

        if (nuevas.length === 0) {
          return {
            huecos,
            exceso,
            excedeTanque,
            medidor,
            fueraDeOrden,
            tope,
            retro,
            recargado,
            consumo,
            totalizador,
            llegoTarde,
            admins: [] as { email: string; nombre: string }[],
          };
        }

        // Una compra en ruta no tiene vale: sin esto la alerta se leería "—" en
        // la columna de referencia y nadie sabría de qué compra habla. Se
        // copia al detalle el comprobante, que es lo que el papel dice.
        const detalleDePapel = papel.serieTalonario
          ? {}
          : { comprobante: `${papel.comprobanteTipo} ${papel.comprobanteNumero}` };
        const creadas = await service.crearAlertas(
          client,
          tenantId,
          nuevas.map((n) => ({ ...n, detalle: { ...n.detalle, ...detalleDePapel } }))
        );
        const admins = await service.findDestinatariosAlertasCombustible(
          client,
          tenantId,
          grifoDeAlertas(creadas)
        );
        return {
          huecos,
          exceso,
          excedeTanque,
          medidor,
          fueraDeOrden,
          tope,
          retro,
          recargado,
          consumo,
          totalizador,
          llegoTarde,
          admins,
        };
      });

      if (huecos.length > 0) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "hueco_detectado",
          serieTalonario,
          valesFaltantes: huecos,
        });
        await enviarCorreoAlertaHueco(admins, {
          // `huecos` solo se puebla con vale (ver tieneVale arriba), así que
          // acá los dos están garantizados.
          serieTalonario: serieTalonario!,
          valesFaltantes: huecos,
          nValeQueLoRevelo: nVale!,
        });
      }

      if (exceso) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "sobredespacho",
          ...papel,
        });
        await enviarCorreoAlertaSobredespacho(admins, { ...papel, ...exceso });
      }

      if (excedeTanque) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "vale_excede_tanque",
          ...papel,
        });
        await enviarCorreoValeExcedeTanque(admins, { ...papel, ...excedeTanque });
      }

      if (fueraDeOrden !== null) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "vale_fuera_de_orden",
          ...papel,
        });
        await enviarCorreoValeFueraDeOrden(admins, {
          ...papel,
          maxAnteriorDeLaSerie: fueraDeOrden,
        });
      }

      if (llegoTarde) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "despacho_tardio",
          ...papel,
        });
        await enviarCorreoDespachoTardio(admins, papel);
      }

      if (retro) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "despacho_retroactivo",
          ...papel,
        });
        await enviarCorreoValeRetroactivo(admins, { ...papel, ...retro });
      }

      if (recargado) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "vale_recargado",
          ...papel,
        });
        await enviarCorreoValeRecargado(admins, {
          serieTalonario: serieTalonario!,
          nVale: nVale!,
          ...recargado,
        });
      }

      if (tope) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "tope_diario_excedido",
          ...papel,
        });
        await enviarCorreoTopeDiario(admins, {
          actor: tope.equipoId ? `El equipo #${tope.equipoId}` : `El destino "${tope.tipoDestino}"`,
          acumuladoL: tope.acumuladoL,
          topeL: tope.topeL,
          vales: tope.valesEnLaVentana,
          base: tope.base,
          ...papel,
        });
      }

      if (consumo) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "consumo_excedido",
          ...papel,
        });
        await enviarCorreoConsumoExcedido(admins, { ...consumo, ...papel });
      }

      if (totalizador) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: totalizador.motivo === "retroceso" ? "totalizador_retroceso" : "totalizador_salto",
          ...papel,
        });
        await enviarCorreoTotalizador(admins, {
          serieTalonario: serieTalonario!,
          nVale: nVale!,
          ...totalizador,
        });
      }

      if (medidor) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "medidor_inconsistente",
          ...papel,
        });
        await enviarCorreoAlertaMedidor(admins, { ...papel, ...medidor });
      }
    } catch (err) {
      logger.warn(
        { err, tenantId, despachoId },
        "No se pudieron procesar las alertas del despacho creado"
      );
    }
  }

  /** El equivalente de procesarAlertasDespachoCreado() para UREA (migración
   *  0092) -- mismo contrato "nunca lanza" (corre después de que la
   *  transacción de crearDespacho ya confirmó). Reusa el motor de talonario
   *  (hueco, fuera de orden, recargado) filtrado por producto='urea', y
   *  suma los 3 controles propios: equipo no habilitado, ratio urea/diésel,
   *  tope diario de urea. NO corre sobredespacho, medidor inconsistente ni
   *  consumo excedido -- son conceptos de tanque/horómetro que la urea no
   *  tiene (ver el comentario del branch en procesarAlertasDespachoCreado). */
  private async procesarAlertasDespachoUrea(
    tenantId: string,
    despachoId: number,
    data: CrearDespachoCombustibleInput,
    cantidadDelVale: number
  ) {
    // Los tres son opcionales en el tipo y obligatorios para urea: el
    // schema (exigirVale + la rama de urea) y el CHECK de forma de 0092/0109
    // los garantizan antes de llegar acá. La urea conserva su talonario
    // PROPIO, así que todos los controles de secuencia de abajo siguen
    // aplicando tal cual -- a diferencia de la compra externa de
    // combustible, que desde 0109 ya no tiene vale.
    // Dos clases de salida de urea (0119). Los controles de TALONARIO (hueco,
    // fuera de orden, recargado) y el STOCK BAJO son del almacén: la compra
    // en ruta no tiene vale de la empresa y no toca el depósito. Los del
    // EQUIPO (no habilitado, ratio, tope diario) aplican a las dos -- es urea
    // que recibió la unidad venga de donde venga, y partir la carga entre
    // almacén y ruta no puede servir para esquivar el tope.
    const esAlmacen = data.origen === "almacen";
    const serieTalonario = data.serie_talonario ?? null;
    const nVale = data.n_vale ?? null;
    // Sin unidad registrada (escrita a mano, 0192) no hay umbrales de la unidad que contrastar:
    // los tres controles del equipo (no habilitado, ratio, tope diario) no aplican.
    const equipoId = data.equipo_id ?? null;
    try {
      const {
        huecos,
        fueraDeOrden,
        llegoTarde,
        recargado,
        noHabilitado,
        ratio,
        tope,
        stockBajo,
        precioFuera,
        admins,
      } = await withTenant(tenantId, async (client) => {
        const { llegoTarde } = esAlmacen
          ? await service.resolverAlertaHuecoSiExiste(
              client,
              tenantId,
              "urea",
              serieTalonario!,
              nVale!
            )
          : { llegoTarde: false };

        const huecos = esAlmacen
          ? await service.detectarHuecosRevelados(
              client,
              tenantId,
              "urea",
              serieTalonario!,
              despachoId,
              nVale!
            )
          : [];

        const maxAnterior = esAlmacen
          ? await service.detectarValeFueraDeOrden(
              client,
              tenantId,
              "urea",
              serieTalonario!,
              despachoId,
              nVale!
            )
          : null;
        const huecoLoEsperaba = esAlmacen
          ? await service.existioHuecoPara(client, tenantId, "urea", serieTalonario!, nVale!)
          : false;
        const fueraDeOrden = maxAnterior !== null && !huecoLoEsperaba ? maxAnterior : null;

        // Los litros salen de la FILA ya creada, no de recalcularlos: ahí
        // está el factor que de verdad se congeló (0116, el factor ahora
        // es editable por empresa). Recalcular acá abría la puerta a que
        // este control comparara contra un número distinto del guardado.
        const recargado = esAlmacen
          ? await service.evaluarValeRecargado(
              client,
              tenantId,
              "urea",
              serieTalonario!,
              nVale!,
              cantidadDelVale
            )
          : null;

        const noHabilitado =
          equipoId === null
            ? null
            : await service.evaluarUreaEquipoNoHabilitado(client, tenantId, equipoId);

        const despachadoEn = data.despachado_en ?? new Date().toISOString();
        const ratio =
          equipoId === null
            ? null
            : await service.evaluarUreaRatioExcedido(client, tenantId, equipoId, despachadoEn);

        const tope =
          equipoId === null
            ? null
            : await service.evaluarTopeDiarioUrea(client, tenantId, {
                despachoId,
                equipoId,
                despachadoEn,
              });

        // El vale es lo que BAJA el stock, así que acá es donde se mira si
        // cruzó el mínimo (0117). Se ancla a este despacho: es la única
        // ancla disponible --la urea no tiene fila de tanque-- y además es
        // la útil, porque desde la alerta se llega al movimiento que cruzó
        // la línea. Devuelve null si ya había una alerta abierta: una sola
        // por episodio, mismo mecanismo que nivel_bajo del tanque.
        const stockBajo = esAlmacen
          ? await service.evaluarUreaStockBajo(client, tenantId, despachadoEn)
          : null;

        // La compra en ruta contra el catálogo de precios (0121). Solo la
        // compra: el vale del almacén no declara precio, lleva el costo
        // promedio de lo que la empresa pagó.
        const precioFuera =
          !esAlmacen && data.lineas
            ? await service.evaluarUreaPrecioFueraDeCatalogo(client, tenantId, {
                grifoId: data.grifo_id!,
                fecha: despachadoEn,
                renglones: data.lineas.map((l) => ({
                  presentacion: l.presentacion,
                  // La compra en ruta trae precio en cada renglón (schema).
                  costoPorBulto: l.costo_unitario!,
                })),
              })
            : null;

        const nuevas = [
          ...huecos.map((n) => ({
            tipo: "hueco_detectado" as const,
            serieTalonario,
            nVale: n,
            despachoId,
            producto: "urea" as const,
            detalle: { revelado_por_vale: nVale } as Record<string, unknown>,
          })),
          ...(fueraDeOrden !== null
            ? [
                {
                  tipo: "vale_fuera_de_orden" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  producto: "urea" as const,
                  detalle: { maxAnteriorDeLaSerie: fueraDeOrden } as Record<string, unknown>,
                },
              ]
            : []),
          ...(recargado
            ? [
                {
                  tipo: "vale_recargado" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  producto: "urea" as const,
                  detalle: { ...recargado } as Record<string, unknown>,
                },
              ]
            : []),
          ...(noHabilitado
            ? [
                {
                  tipo: "urea_equipo_no_habilitado" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  producto: "urea" as const,
                  detalle: { ...noHabilitado } as Record<string, unknown>,
                },
              ]
            : []),
          ...(ratio
            ? [
                {
                  tipo: "urea_ratio_excedido" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  producto: "urea" as const,
                  detalle: { ...ratio } as Record<string, unknown>,
                },
              ]
            : []),
          ...(tope
            ? [
                {
                  tipo: "tope_diario_excedido" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  producto: "urea" as const,
                  detalle: { ...tope } as Record<string, unknown>,
                },
              ]
            : []),
          ...(stockBajo
            ? [
                {
                  tipo: "urea_stock_bajo" as const,
                  // SIN serie/n_vale a propósito, aunque el vale las tenga:
                  // esta alerta no es SOBRE el vale, es sobre el depósito.
                  // Ponerle el papel la haría aparecer en los listados
                  // filtrados por talonario como si fuera un problema de
                  // ese vale puntual.
                  despachoId,
                  producto: "urea" as const,
                  detalle: { ...stockBajo } as Record<string, unknown>,
                },
              ]
            : []),
          ...(precioFuera
            ? [
                {
                  tipo: "urea_precio_fuera_de_catalogo" as const,
                  despachoId,
                  producto: "urea" as const,
                  detalle: {
                    ...precioFuera,
                    comprobanteTipo: data.comprobante_tipo ?? null,
                    comprobanteNumero: data.comprobante_numero ?? null,
                  } as Record<string, unknown>,
                },
              ]
            : []),
          ...(llegoTarde
            ? [
                {
                  tipo: "despacho_tardio" as const,
                  serieTalonario,
                  nVale,
                  despachoId,
                  producto: "urea" as const,
                  detalle: {
                    nota: "El vale llegó después de que el hueco se congelara como anomalía",
                  } as Record<string, unknown>,
                },
              ]
            : []),
        ];

        if (nuevas.length === 0) {
          return {
            huecos,
            fueraDeOrden,
            llegoTarde,
            recargado,
            noHabilitado,
            ratio,
            tope,
            stockBajo,
            precioFuera,
            admins: [] as { email: string; nombre: string }[],
          };
        }

        const creadas = await service.crearAlertas(client, tenantId, nuevas);
        const admins = await service.findDestinatariosAlertasCombustible(
          client,
          tenantId,
          grifoDeAlertas(creadas)
        );
        return {
          huecos,
          fueraDeOrden,
          llegoTarde,
          recargado,
          noHabilitado,
          ratio,
          tope,
          stockBajo,
          precioFuera,
          admins,
        };
      });

      if (huecos.length > 0) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "hueco_detectado",
          producto: "urea",
          serieTalonario,
          valesFaltantes: huecos,
        });
      }
      if (fueraDeOrden !== null) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "vale_fuera_de_orden",
          producto: "urea",
          serieTalonario,
          nVale,
        });
      }
      if (llegoTarde) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "despacho_tardio",
          producto: "urea",
          serieTalonario,
          nVale,
        });
      }
      if (recargado) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "vale_recargado",
          producto: "urea",
          serieTalonario,
          nVale,
        });
      }
      if (noHabilitado) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "urea_equipo_no_habilitado",
          serieTalonario,
          nVale,
        });
      }
      if (ratio) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "urea_ratio_excedido",
          serieTalonario,
          nVale,
        });
      }
      if (tope) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "tope_diario_excedido",
          producto: "urea",
          serieTalonario,
          nVale,
        });
      }
      if (precioFuera) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "urea_precio_fuera_de_catalogo",
          producto: "urea",
          despachoId,
        });
      }
      // ── Los correos (0117) ─────────────────────────────────────────────
      //
      // Hasta acá esto era un `void admins` con un "queda para una entrega
      // posterior": las alertas de urea nacían y se publicaban por SSE, pero
      // nadie recibía nada. Se cierra porque Kenif lo dio por supuesto
      // (2026-10-04): quien tiene el check de alertas de combustible recibe
      // también las de urea, porque la urea vive dentro de combustible.
      //
      // Los tres de talonario (hueco, fuera de orden, recargado) reusan los
      // correos de combustible: el hecho es el mismo, cambia el producto.
      // Una compra en ruta (0119) se nombra por su boleta, no por un vale:
      // nombrarPapel ya sabe elegir.
      const papel = {
        serieTalonario,
        nVale,
        comprobanteTipo: data.comprobante_tipo ?? null,
        comprobanteNumero: data.comprobante_numero ?? null,
      };
      if (admins.length > 0) {
        // Hueco y recargado solo nacen en el almacén (ver esAlmacen arriba),
        // así que acá la serie y el número siempre están.
        if (huecos.length > 0) {
          await enviarCorreoAlertaHueco(admins, {
            serieTalonario: serieTalonario!,
            valesFaltantes: huecos,
            nValeQueLoRevelo: nVale!,
          });
        }
        if (fueraDeOrden !== null) {
          await enviarCorreoValeFueraDeOrden(admins, {
            ...papel,
            maxAnteriorDeLaSerie: fueraDeOrden,
          });
        }
        if (llegoTarde) {
          await enviarCorreoDespachoTardio(admins, papel);
        }
        if (recargado) {
          await enviarCorreoValeRecargado(admins, {
            ...recargado,
            serieTalonario: serieTalonario!,
            nVale: nVale!,
          });
        }
        if (noHabilitado) {
          await enviarCorreoUreaEquipoNoHabilitado(admins, {
            papel,
            placa: noHabilitado.placaCodigo,
            cantidadL: cantidadDelVale,
          });
        }
        if (ratio) {
          await enviarCorreoUreaRatioExcedido(admins, {
            papel,
            placa: null,
            ureaL: ratio.litrosUrea,
            dieselL: ratio.litrosDiesel,
            ratioPct: ratio.ratioPct,
            ratioMaxPct: ratio.maxPct,
            diasVentana: ratio.diasVentana,
          });
        }
        if (tope) {
          await enviarCorreoTopeDiario(admins, {
            // `base` lo arma el evaluador de combustible y el de urea no: la
            // urea no tiene "llenados x capacidad del tanque del equipo", su
            // único techo posible es el valor absoluto (ver
            // evaluarTopeDiarioUrea). Se dice así en el correo en vez de
            // dejar el campo vacío.
            actor: `El equipo #${tope.equipoId}`,
            acumuladoL: tope.acumuladoL,
            topeL: tope.topeL,
            vales: tope.valesEnLaVentana,
            base: "tope diario de urea configurado para la empresa",
            ...papel,
          });
        }
        if (precioFuera) {
          await enviarCorreoUreaPrecioFueraDeCatalogo(admins, {
            papel,
            ...precioFuera,
          });
        }
        if (stockBajo) {
          // Lo que queda en físico ("17 cajas y 34 bolsas") se resuelve acá y
          // no en el evaluador: es texto para el correo, no parte del
          // hallazgo. El `detalle` de la alerta guarda litros.
          const composicion = await withTenant(tenantId, (client) =>
            service.composicionStockUrea(client, tenantId)
          );
          await enviarCorreoUreaStockBajo(admins, { ...stockBajo, composicion });
        }
      }
    } catch (err) {
      logger.warn(
        { err, tenantId, despachoId },
        "No se pudieron procesar las alertas del despacho de urea creado"
      );
    }
  }

  /** TODO lo que tiene que pasar después de que una varilla queda guardada.
   *
   *  Existe como método único por la 5ª auditoría: había DOS caminos para
   *  cargar una varilla (POST /lecturas y el viejo PUT /:id/nivel) y solo uno
   *  corría los controles. Por el otro se registró una varilla después de
   *  sacar 3.000 L y no saltó nada. El viejo se eliminó; esto garantiza que si
   *  mañana aparece otra entrada (una importación, una integración), tenga UN
   *  lugar que llamar en vez de copiar la mitad de la lista.
   *
   *  Cada control mantiene su contrato "nunca lanza": la lectura ya se guardó
   *  y se respondió, y un fallo en uno no puede impedir que corran los demás. */
  private async procesarLecturaRegistrada(
    tenantId: string,
    l: {
      combustibleId: number;
      lecturaId: number;
      nivel: number;
      leidoEn: string;
      rolQueMidio: string;
      quienMidio: string;
    }
  ) {
    await this.procesarAlertaPrecintos(tenantId, l.combustibleId, l.lecturaId, l.quienMidio);
    await this.procesarAlertaTotalizadorLectura(tenantId, l);
    await this.procesarAlertaNivelBajo(tenantId, l.combustibleId, l.nivel);
    await this.procesarAlertaDescuadre(tenantId, l.combustibleId, l.lecturaId, l.nivel, l.leidoEn);
    await this.procesarAlertaDescuadreCiclo(
      tenantId,
      l.combustibleId,
      l.lecturaId,
      l.nivel,
      l.leidoEn
    );
    await this.procesarAlertaLecturaRetroactiva(
      tenantId,
      l.combustibleId,
      l.lecturaId,
      l.nivel,
      l.leidoEn
    );
    await this.procesarAlertaDescuadreVentana(tenantId, l.combustibleId, l.lecturaId, l.leidoEn);
    await this.procesarControlesDeVarilla(tenantId, l.combustibleId, l.lecturaId, l.rolQueMidio);
  }

  /** El totalizador de la varilla contra el punto anterior de la cadena
   *  (0096). Mismo contrato "nunca lanza": la lectura ya se guardó.
   *
   *  Sin deduplicar a propósito, a diferencia del precinto: el siguiente
   *  punto de la cadena ya parte de ESTA varilla, así que un mismo faltante no
   *  se repite en la varilla de mañana. Es un hallazgo (se congela como
   *  anomalía si nadie lo explica), igual que el del vale. */
  private async procesarAlertaTotalizadorLectura(
    tenantId: string,
    l: { combustibleId: number; lecturaId: number; leidoEn: string }
  ) {
    try {
      // Una alerta por cada surtidor que no cierra (0098): son contadores
      // distintos y cada uno se explica por separado.
      const resultado = await withTenant(tenantId, async (client) => {
        const hallazgos = await service.evaluarTotalizadoresDeLectura(client, tenantId, {
          lecturaId: l.lecturaId,
          combustibleId: l.combustibleId,
          leidoEn: l.leidoEn,
        });
        if (hallazgos.length === 0) return null;
        await service.crearAlertas(
          client,
          tenantId,
          hallazgos.map((t) => ({
            tipo:
              t.motivo === "retroceso"
                ? ("totalizador_retroceso" as const)
                : ("totalizador_salto" as const),
            combustibleId: l.combustibleId,
            lecturaId: l.lecturaId,
            detalle: { ...t } as Record<string, unknown>,
          }))
        );
        const admins = await service.destinatariosDeAlertasDeTanque(
          client,
          tenantId,
          l.combustibleId
        );
        return { hallazgos, admins };
      });
      if (!resultado) return;
      for (const t of resultado.hallazgos) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: t.motivo === "retroceso" ? "totalizador_retroceso" : "totalizador_salto",
          combustibleId: l.combustibleId,
        });
        await enviarCorreoTotalizador(resultado.admins, t);
      }
    } catch (err) {
      logger.warn(
        { err, tenantId, combustibleId: l.combustibleId },
        "No se pudo procesar la alerta del totalizador de la varilla"
      );
    }
  }

  /** Precinto que no coincide en la varilla (0095). Mismo contrato "nunca
   *  lanza" que el resto: la lectura ya se guardó.
   *
   *  UNA alerta abierta por tanque, como el ciclo: mientras nadie registre el
   *  cambio de precinto, cada varilla va a volver a ver el sello que no
   *  coincide. Cinco varillas no son cinco robos -- es el mismo sello, y
   *  cinco correos iguales son como muere un control. */
  private async procesarAlertaPrecintos(
    tenantId: string,
    combustibleId: number,
    lecturaId: number,
    quienMidio: string
  ) {
    try {
      const resultado = await withTenant(tenantId, async (client) => {
        const fallidas = await service.findVerificacionesFallidas(client, tenantId, lecturaId);
        if (fallidas.length === 0) return null;
        const tanque = await service.getById(client, tenantId, combustibleId);
        const detalle = {
          tanque: tanque?.codigo ?? String(combustibleId),
          quienMidio,
          puntos: fallidas,
        };
        const { nueva, grifoInternoId } = await service.registrarAlertaDeEstadoAcumulado(
          client,
          tenantId,
          {
            tipo: "precinto_alterado",
            combustibleId,
            lecturaId,
            detalle,
          }
        );
        if (!nueva) return null;
        const admins = await service.findDestinatariosAlertasCombustible(
          client,
          tenantId,
          grifoInternoId
        );
        return { detalle, admins };
      });
      if (!resultado) return;
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "precinto_alterado",
        combustibleId,
      });
      await enviarCorreoPrecintoAlterado(resultado.admins, resultado.detalle);
    } catch (err) {
      logger.warn({ err, tenantId, combustibleId }, "No se pudo procesar la alerta de precinto");
    }
  }

  /** Los dos controles sobre QUIÉN y CÓMO se mide (5ª auditoría).
   *
   *  - Una varilla tomada por alguien que NO despacha (no grifero) cierra la
   *    alerta de "varilla sin control": ese es el hecho que la alerta pedía.
   *  - Varillas que cuadran con el teórico AL LITRO varias veces seguidas: una
   *    varilla real no da exacto (se lee en una regla y se convierte con la
   *    tabla de aforo), así que es la huella de alguien que copia el número
   *    que el sistema espera en vez de medir. */
  private async procesarControlesDeVarilla(
    tenantId: string,
    combustibleId: number,
    lecturaId: number,
    rolQueMidio: string
  ) {
    try {
      const { exacta, admins } = await withTenant(tenantId, async (client) => {
        if (rolQueMidio !== "grifero") {
          await service.resolverVarillaSinControlSiExiste(client, tenantId, combustibleId);
        }
        const exacta = await service.evaluarVarillaExacta(
          client,
          tenantId,
          combustibleId,
          lecturaId
        );
        if (!exacta) return { exacta, admins: [] as { email: string; nombre: string }[] };
        const { nueva, grifoInternoId } = await service.registrarAlertaDeEstadoAcumulado(
          client,
          tenantId,
          {
            tipo: "varilla_exacta",
            combustibleId,
            lecturaId,
            detalle: { ...exacta },
          }
        );
        const admins = nueva
          ? await service.findDestinatariosAlertasCombustible(client, tenantId, grifoInternoId)
          : [];
        return { exacta: nueva ? exacta : null, admins };
      });
      if (!exacta) return;
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "varilla_exacta",
        combustibleId,
      });
      await enviarCorreoVarillaExacta(admins, exacta);
    } catch (err) {
      logger.warn(
        { err, tenantId, combustibleId },
        "No se pudieron evaluar los controles de varilla"
      );
    }
  }

  /** Nivel bajo de tanque (migración 0073). Mismo contrato best-effort que
   *  los demás: corre después de que la lectura ya se guardó, así que un
   *  fallo acá no puede convertir un 201 real en un 500.
   *
   *  `evaluarNivelBajo` devuelve null en el caso normal -- tanque sin
   *  mínimo configurado, nivel por encima, o ya con una alerta abierta (la
   *  deduplicación). Y si el nivel volvió a subir, resuelve la alerta
   *  anterior por dentro, sin que nadie la cierre a mano. */
  private async procesarAlertaNivelBajo(tenantId: string, combustibleId: number, nivel: number) {
    try {
      const { bajo, admins } = await withTenant(tenantId, async (client) => {
        const bajo = await service.evaluarNivelBajo(client, tenantId, combustibleId, nivel);
        if (!bajo) return { bajo, admins: [] as { email: string; nombre: string }[] };

        await service.crearAlertas(client, tenantId, [
          {
            tipo: "nivel_bajo",
            combustibleId,
            detalle: { ...bajo },
          },
        ]);
        const admins = await service.destinatariosDeAlertasDeTanque(
          client,
          tenantId,
          combustibleId
        );
        return { bajo, admins };
      });

      if (!bajo) return;

      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "nivel_bajo",
        combustibleId,
      });
      await enviarCorreoAlertaNivelBajo(admins, bajo);
    } catch (err) {
      logger.warn({ err, tenantId, combustibleId }, "No se pudo procesar la alerta de nivel bajo");
    }
  }

  /** Descuadre de inventario (migración 0074). Mismo contrato "nunca lanza"
   *  que el resto de los procesar*: la lectura ya se guardó y se respondió
   *  201 -- que falle el correo o la alerta no puede tirar abajo un dato que
   *  el operario ya dio por cargado, sobre todo viniendo de la cola offline.
   *
   *  `evaluarDescuadre` devuelve null en el caso normal: tanque sin umbral
   *  configurado (el default), primera lectura del tanque, o descuadre
   *  dentro de la tolerancia. */
  private async procesarAlertaDescuadre(
    tenantId: string,
    combustibleId: number,
    lecturaId: number,
    nivel: number,
    leidoEn: string
  ) {
    try {
      const { descuadre, admins } = await withTenant(tenantId, async (client) => {
        const descuadre = await service.evaluarDescuadre(
          client,
          tenantId,
          combustibleId,
          lecturaId,
          nivel,
          leidoEn
        );
        if (!descuadre) return { descuadre, admins: [] as { email: string; nombre: string }[] };

        await service.crearAlertas(client, tenantId, [
          {
            tipo: "descuadre_inventario",
            combustibleId,
            lecturaId,
            detalle: { ...descuadre },
          },
        ]);
        const admins = await service.destinatariosDeAlertasDeTanque(
          client,
          tenantId,
          combustibleId
        );
        return { descuadre, admins };
      });

      if (!descuadre) return;

      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "descuadre_inventario",
        combustibleId,
      });
      await enviarCorreoAlertaDescuadre(admins, descuadre);
    } catch (err) {
      logger.warn({ err, tenantId, combustibleId }, "No se pudo procesar la alerta de descuadre");
    }
  }

  /** Saldo acumulado del ciclo (migración 0076). Corre junto al descuadre
   *  por tramo y con el mismo contrato "nunca lanza": son dos preguntas
   *  distintas sobre la misma lectura -- "¿cerró este tramo?" y "¿cierra el
   *  ciclo desde que se cargó el tanque?" -- y la segunda es la que atrapa
   *  el faltante repartido en pedazos chicos.
   *
   *  También resuelve la alerta de "sin medir" si había una abierta: acaba
   *  de llegar una lectura, así que el problema que esa alerta reportaba
   *  dejó de existir. */
  private async procesarAlertaDescuadreCiclo(
    tenantId: string,
    combustibleId: number,
    lecturaId: number,
    nivel: number,
    leidoEn: string
  ) {
    try {
      const { ciclo, admins } = await withTenant(tenantId, async (client) => {
        await service.resolverAlertaSinMedirSiExiste(client, tenantId, combustibleId);

        const ciclo = await service.evaluarDescuadreCiclo(
          client,
          tenantId,
          combustibleId,
          lecturaId,
          nivel,
          leidoEn
        );
        if (!ciclo) return { ciclo, admins: [] as { email: string; nombre: string }[] };

        // UNA alerta abierta por tanque, no una por varilla (5ª auditoría):
        // mientras el acumulado siga pasado, cada varilla nueva actualiza la
        // misma alerta con los números al día y la vuelve a marcar como no
        // leída, pero no manda otro correo. Cinco varillas eran cinco alertas
        // y cinco correos iguales -- el ruido que hace que nadie las mire.
        const { nueva, grifoInternoId } = await service.registrarAlertaDeEstadoAcumulado(
          client,
          tenantId,
          {
            tipo: "descuadre_ciclo",
            combustibleId,
            lecturaId,
            detalle: { ...ciclo },
          }
        );
        if (!nueva) return { ciclo: null, admins: [] as { email: string; nombre: string }[] };
        const admins = await service.findDestinatariosAlertasCombustible(
          client,
          tenantId,
          grifoInternoId
        );
        return { ciclo, admins };
      });

      if (!ciclo) return;

      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "descuadre_ciclo",
        combustibleId,
      });
      await enviarCorreoAlertaDescuadreCiclo(admins, ciclo);
    } catch (err) {
      logger.warn(
        { err, tenantId, combustibleId },
        "No se pudo procesar la alerta de descuadre del ciclo"
      );
    }
  }

  /** Descuadre acumulado de la ventana deslizante (migración 0080). Se
   *  evalúa en cada lectura, igual que los otros dos descuadres, pero mira
   *  N días para atrás sin cortar en ninguna recepción -- es el único
   *  acumulado del módulo que no se reinicia con nada. */
  private async procesarAlertaDescuadreVentana(
    tenantId: string,
    combustibleId: number,
    lecturaId: number,
    leidoEn: string
  ) {
    try {
      const { ventana, admins } = await withTenant(tenantId, async (client) => {
        const ventana = await service.evaluarDescuadreVentana(
          client,
          tenantId,
          combustibleId,
          leidoEn
        );
        if (!ventana) return { ventana, admins: [] as { email: string; nombre: string }[] };

        // Misma deduplicación que el ciclo: una alerta abierta por tanque.
        const { nueva, grifoInternoId } = await service.registrarAlertaDeEstadoAcumulado(
          client,
          tenantId,
          {
            tipo: "descuadre_ventana",
            combustibleId,
            lecturaId,
            detalle: { ...ventana },
          }
        );
        if (!nueva) return { ventana: null, admins: [] as { email: string; nombre: string }[] };
        const admins = await service.findDestinatariosAlertasCombustible(
          client,
          tenantId,
          grifoInternoId
        );
        return { ventana, admins };
      });

      if (!ventana) return;

      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "descuadre_ventana",
        combustibleId,
      });
      await enviarCorreoAlertaDescuadreVentana(admins, ventana);
    } catch (err) {
      logger.warn(
        { err, tenantId, combustibleId },
        "No se pudo procesar la alerta de descuadre de la ventana"
      );
    }
  }

  /** Varilla cargada hacia atrás (migración 0078). Mismo contrato "nunca
   *  lanza" que el resto: la lectura ya se guardó y se respondió 201. */
  private async procesarAlertaLecturaRetroactiva(
    tenantId: string,
    combustibleId: number,
    lecturaId: number,
    nivel: number,
    leidoEn: string
  ) {
    try {
      const { retro, tanque, admins } = await withTenant(tenantId, async (client) => {
        const retro = await service.detectarLecturaRetroactiva(
          client,
          tenantId,
          combustibleId,
          lecturaId,
          leidoEn
        );
        if (!retro) {
          return { retro, tanque: null, admins: [] as { email: string; nombre: string }[] };
        }
        const tanque = await service.getById(client, tenantId, combustibleId);
        await service.crearAlertas(client, tenantId, [
          {
            tipo: "lectura_retroactiva",
            combustibleId,
            lecturaId,
            detalle: {
              tanqueNombre: tanque?.tanque_nombre ?? "",
              unidad: tanque?.unidad ?? "",
              nivel,
              leidoEn,
              posteriores: retro.posteriores,
            },
          },
        ]);
        const admins = await service.destinatariosDeAlertasDeTanque(
          client,
          tenantId,
          combustibleId
        );
        return { retro, tanque, admins };
      });

      if (!retro) return;

      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "lectura_retroactiva",
        combustibleId,
      });
      await enviarCorreoLecturaRetroactiva(admins, {
        tanqueNombre: tanque?.tanque_nombre ?? "",
        unidad: tanque?.unidad ?? "",
        nivel,
        leidoEn,
        posteriores: retro.posteriores,
      });
    } catch (err) {
      logger.warn(
        { err, tenantId, combustibleId },
        "No se pudo procesar la alerta de lectura retroactiva"
      );
    }
  }

  /** Mismo contrato "nunca lanza" que procesarAlertasDespachoCreado(). */
  private async procesarAlertaAnulacion(
    tenantId: string,
    despachoId: number,
    motivo: string,
    papel: PapelDeAlerta
  ) {
    try {
      const admins = await withTenant(tenantId, async (client) => {
        const creadas = await service.crearAlertas(client, tenantId, [
          {
            tipo: "vale_anulado",
            ...papel,
            despachoId,
            detalle: { motivo },
          },
        ]);
        return service.findDestinatariosAlertasCombustible(
          client,
          tenantId,
          grifoDeAlertas(creadas)
        );
      });

      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "vale_anulado",
        ...papel,
      });
      await enviarCorreoAlertaAnulacion(admins, { ...papel, motivo });
    } catch (err) {
      logger.warn({ err, tenantId, despachoId }, "No se pudo procesar la alerta de vale anulado");
    }
  }

  // ── Comprobante de la compra externa: el archivo (0109) ──────────────

  /** POST /despachos/:despachoId/comprobante -- adjunta la foto o el PDF de
   *  la boleta/factura. `req.file` lo deja combustible.upload.ts.
   *
   *  Los códigos importan más de lo habitual acá: esta subida puede venir de
   *  la cola offline, y `esErrorPermanente` descarta todo 4xx y reintenta
   *  todo 5xx. Un código mal elegido es una foto perdida en silencio o una
   *  cola que no drena nunca. */
  async ultimoMedidorEquipo(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const equipoId = Number(req.params.equipoId);
      if (!Number.isInteger(equipoId) || equipoId <= 0) {
        res.status(400).json({ error: "equipoId inválido" });
        return;
      }
      const { antes_de } = req.validatedQuery as UltimoMedidorEquipoQuery;
      const ultimo = await service.getUltimoMedidorEquipo(tenantId, equipoId, antes_de ?? null);
      res.json({ ultimo });
    } catch {
      res.status(500).json({ error: "Error al consultar el último medidor de la unidad" });
    }
  }

  async subirComprobante(
    req: Request,
    res: Response,
    producto: "combustible" | "urea" = "combustible"
  ) {
    try {
      const tenantId = getTenantId(req);
      const archivo = req.file!;
      const { motivo } = req.validatedBody as SubirComprobanteCompraInput;

      // Dos formas de apuntar a la compra: por id (online) o por el
      // cliente_uuid con que se registró (la foto encolada offline, cuando la
      // compra todavía no tenía id). La cola drena en orden, así que el
      // registro ya está guardado cuando llega la foto.
      const despachoId = req.params.clienteUuid
        ? await service.resolverDespachoPorClienteUuid(
            tenantId,
            req.params.clienteUuid,
            ambitoDe(req)
          )
        : Number(req.params.despachoId);
      if (despachoId === null) {
        res.status(404).json({ error: "Compra no encontrada" });
        return;
      }

      const resultado = await service.subirComprobante(
        tenantId,
        despachoId,
        {
          buffer: archivo.buffer,
          mimeType: archivo.mimetype,
          nombreOriginal: archivo.originalname,
        },
        req.usuario!.id,
        motivo,
        producto,
        soloSuyas(req)
      );

      if (resultado.estado === "no_encontrado") {
        res.status(404).json({ error: "Compra no encontrada" });
        return;
      }
      if (resultado.estado === "no_aplica") {
        res.status(400).json({ error: resultado.razon });
        return;
      }
      if (resultado.estado === "falta_motivo") {
        res.status(400).json({
          error:
            "esta compra ya tiene un comprobante adjunto y el que subís es otro archivo -- " +
            "indicá el motivo del reemplazo (la foto anterior era ilegible, estaba cortada, etc.)",
        });
        return;
      }
      if (resultado.estado === "conflicto") {
        // 4xx a propósito: la cola offline lo descarta en vez de reintentar.
        // Ya HAY una foto -- la que ganó --, así que no se pierde evidencia.
        res.status(409).json({
          error:
            "se subió otra foto de esta compra al mismo tiempo y quedó esa. Revisala y, " +
            "si hay que reemplazarla, indicá el motivo",
        });
        return;
      }
      if (resultado.estado === "reintento") {
        // Mismo archivo que el ya guardado: es el reenvío de la cola, no un
        // reemplazo. 200 y no 201 -- esta llamada no creó nada, pero para el
        // dispositivo es un éxito y saca la entrada de la cola. Mismo
        // criterio que el reintento de documentos.subirVersion.
        res.status(200).json(resultado.fila);
        return;
      }

      await registrarAuditoria({
        accion: resultado.reemplazo
          ? "combustible.comprobante_reemplazar"
          : "combustible.comprobante_adjuntar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          despachoId,
          nombreArchivo: archivo.originalname,
          bytes: archivo.size,
          // Solo en el reemplazo: el adjunto inicial no es una acción
          // correctiva y pedirle un motivo sería ruido. Cambiar la
          // evidencia de una compra sí lo es.
          ...(resultado.reemplazo ? { motivo } : {}),
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.comprobante_adjuntado", {
        despachoId,
        producto,
      });
      res.status(201).json(resultado.fila);
    } catch (err) {
      logger.warn({ err, tenantId: getTenantId(req) }, "No se pudo subir el comprobante");
      res.status(500).json({ error: "Error al subir el comprobante" });
    }
  }

  /** GET /despachos/:despachoId/comprobante -- redirect a una URL firmada de
   *  R2 (driver s3) o los bytes servidos acá (driver local). Mismo reparto
   *  que la descarga de Documentos: con s3 el navegador baja del bucket sin
   *  pasar por el servidor. */
  async descargarComprobante(
    req: Request,
    res: Response,
    producto: "combustible" | "urea" = "combustible"
  ) {
    try {
      const tenantId = getTenantId(req);
      const despachoId = Number(req.params.despachoId);

      const resultado = await service.obtenerDescargaComprobante(
        tenantId,
        despachoId,
        producto,
        soloSuyas(req)
      );
      if (!resultado) {
        res.status(404).json({ error: "Esta compra no tiene comprobante adjunto" });
        return;
      }

      const { descarga, nombreOriginal, mimeType } = resultado;
      if (descarga.tipo === "redirect") {
        res.redirect(302, descarga.url);
        return;
      }
      res.setHeader("Content-Type", mimeType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${sanearNombreArchivo(nombreOriginal)}"`
      );
      res.send(descarga.contenido);
    } catch {
      res.status(500).json({ error: "Error al descargar el comprobante" });
    }
  }

  /** GET /despachos -- listado paginado, con filtro opcional por equipo,
   *  serie de talonario y período. Sin conciliación ni anomalías acá: eso
   *  es Fase D. */
  async listarDespachos(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const equipoIdRaw = req.query.equipo_id;
      const equipoId =
        typeof equipoIdRaw === "string" && equipoIdRaw.trim() !== ""
          ? Number(equipoIdRaw)
          : undefined;
      // La serie se guarda en mayúsculas: se busca igual. Una serie con caracteres
      // que nunca se guardan (byte nulo, otro alfabeto) no encuentra nada: 400.
      const serieTalonario =
        typeof req.query.serie_talonario === "string"
          ? req.query.serie_talonario.trim().toUpperCase()
          : undefined;
      if (serieTalonario !== undefined && !SERIE_VALIDA.test(serieTalonario)) {
        res.status(400).json({ error: MENSAJE_SERIE });
        return;
      }
      const origenRaw = req.query.origen;
      const origen =
        origenRaw === "tanque_propio" ||
        origenRaw === "compra_externa" ||
        origenRaw === "excedente_recepcion" ||
        origenRaw === "tanqueta" ||
        // 0119: el reparto del almacén de urea.
        origenRaw === "almacen"
          ? origenRaw
          : undefined;
      // Migración 0092: sin filtro, la pestaña de urea (y la de combustible)
      // verían los vales del otro producto mezclados en el mismo listado.
      const producto =
        req.query.producto === "urea" || req.query.producto === "combustible"
          ? req.query.producto
          : undefined;
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;

      const filas = await withTenant(tenantId, (client) =>
        service.listarDespachos(
          client,
          tenantId,
          {
            equipoId,
            serieTalonario,
            origen,
            producto,
            desde,
            hasta,
            soloUsuarioId: soloSuyas(req),
          },
          paginacion,
          ambitoDe(req)
        )
      );
      const respuesta = armarRespuestaPaginada(filas, paginacion);
      // Lo que el conductor ve de las cargas que sacó de una tanqueta: sin el
      // costo interno de lo que ella lleva ni lo que escribió quien anuló.
      if (soloSuyas(req) !== undefined && origen === "tanqueta") {
        res.json({ ...respuesta, data: respuesta.data.map(sinDatosInternosDelVale) });
        return;
      }
      res.json(respuesta);
    } catch {
      res.status(500).json({ error: "Error al listar despachos" });
    }
  }

  /** Días/semana/mes/año, o nada (todo el rango junto). Mismo criterio que
   *  origen en listarDespachos: se valida a mano contra un allowlist fijo
   *  en vez de con Zod, porque es un solo query param suelto que no
   *  justifica un schema aparte -- y el repository lo vuelve a chequear
   *  contra el mismo allowlist antes de tocar el SQL (ver TRUNC_SQL). */
  /** `?sede_id=` o `?grifo_interno_id=` en los reportes de consumo (entrega
   *  4): acota por la copia del grifo de cada vale. El grifo gana si vienen
   *  los dos. Un número inválido se ignora, como agrupar_por. */
  private leerFiltroSede(req: Request): { sede_id?: number; grifo_interno_id?: number } {
    const entero = (v: unknown) =>
      typeof v === "string" && /^[1-9][0-9]*$/.test(v) ? Number(v) : undefined;
    return {
      sede_id: entero(req.query.sede_id),
      grifo_interno_id: entero(req.query.grifo_interno_id),
    };
  }

  private leerAgruparPor(req: Request): string | undefined {
    const valor = req.query.agrupar_por;
    return valor === "dia" || valor === "semana" || valor === "mes" || valor === "anio"
      ? valor
      : undefined;
  }

  /** `?producto=` en los tres rankings de consumo -- bug encontrado
   *  2026-09-17: sumaban litros de combustible y de urea juntos porque
   *  nadie filtraba. Default 'combustible' porque es el comportamiento que
   *  ya tenían estos tres endpoints antes de que la urea existiera --
   *  HistoricoCliente.tsx (que no manda el parámetro) sigue viendo
   *  exactamente lo mismo que veía. */
  private leerProductoConsumo(req: Request): "combustible" | "urea" {
    return req.query.producto === "urea" ? "urea" : "combustible";
  }

  /** GET /consumo-por-conductor -- Histórico -> Consumo por conductor, la
   *  pestaña que mira el cliente. Sin paginar (ver el repository), por eso
   *  no arma respuesta paginada como el resto de los listados. */
  async getConsumoPorConductor(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;
      const agruparPor = this.leerAgruparPor(req);
      const producto = this.leerProductoConsumo(req);
      const filas = await withTenant(tenantId, async (client) =>
        service.listarConsumoPorConductor(
          client,
          tenantId,
          producto,
          { desde, hasta },
          agruparPor,
          ambitoDe(req, await grifosDelFiltro(client, tenantId, this.leerFiltroSede(req)))
        )
      );
      res.json({ data: filas });
    } catch {
      res.status(500).json({ error: "Error al calcular el consumo por conductor" });
    }
  }

  /** GET /consumo-por-vehiculo -- Histórico -> Consumo por vehículo/unidad. */
  async getConsumoPorVehiculo(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;
      const agruparPor = this.leerAgruparPor(req);
      const producto = this.leerProductoConsumo(req);
      const filas = await withTenant(tenantId, async (client) =>
        service.listarConsumoPorEquipo(
          client,
          tenantId,
          producto,
          { desde, hasta },
          agruparPor,
          ambitoDe(req, await grifosDelFiltro(client, tenantId, this.leerFiltroSede(req)))
        )
      );
      res.json({ data: filas });
    } catch {
      res.status(500).json({ error: "Error al calcular el consumo por vehículo" });
    }
  }

  /** GET /consumo-por-grifo -- Histórico -> Ranking por grifo (interno y
   *  cada externo). Sumar sus filas por tipo_grifo es la conciliación
   *  interno-vs-externo que pidió Kenif, sin tener que sumarla a mano. */
  async getConsumoPorGrifo(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;
      const agruparPor = this.leerAgruparPor(req);
      const producto = this.leerProductoConsumo(req);
      const filas = await withTenant(tenantId, async (client) =>
        service.listarConsumoPorGrifo(
          client,
          tenantId,
          producto,
          { desde, hasta },
          agruparPor,
          ambitoDe(req, await grifosDelFiltro(client, tenantId, this.leerFiltroSede(req)))
        )
      );
      res.json({ data: filas });
    } catch {
      res.status(500).json({ error: "Error al calcular el consumo por origen" });
    }
  }

  /** GET /despachos/huecos?serie_talonario=XXX -- punto 1 reescrito: una
   *  consulta bajo demanda, sin paginar ni filtrar por fecha (a propósito,
   *  ver el diseño de Fase B). `validate()` solo parsea el body, así que
   *  el query param se valida acá a mano, mismo patrón que el resto del
   *  repo (ver ordenes_trabajo.controller.ts / documentos.controller.ts). */
  async getHuecosTalonario(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const serieCruda = req.query.serie_talonario;
      if (typeof serieCruda !== "string" || serieCruda.trim() === "") {
        res.status(400).json({ error: "El query param serie_talonario es obligatorio" });
        return;
      }
      // La serie se guarda en mayúsculas: se busca igual.
      const serieTalonario = serieCruda.trim().toUpperCase();
      if (!SERIE_VALIDA.test(serieTalonario)) {
        res.status(400).json({ error: MENSAJE_SERIE });
        return;
      }
      // Migración 0092: sin este filtro, un talonario de urea con el mismo
      // NOMBRE que uno de combustible mezclaría sus huecos.
      const producto = req.query.producto === "urea" ? "urea" : "combustible";

      const resultado = await withTenant(tenantId, (client) =>
        service.detectarHuecos(client, tenantId, serieTalonario, producto)
      );
      res.json(resultado);
    } catch {
      res.status(500).json({ error: "Error al calcular huecos de talonario" });
    }
  }

  /** GET /despachos/talonarios -- el reporte de vales por serie del período:
   *  rango, usados, litros y los tramos que faltan con el vale de antes y de
   *  después. Solo lectura; la misma gente que ve /despachos/huecos. */
  async getTalonarios(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;
      const series = await withTenant(tenantId, (client) =>
        service.talonariosDelPeriodo(client, tenantId, { desde, hasta })
      );
      res.json({ series });
    } catch (err) {
      logger.error({ err }, "No se pudo armar el reporte de talonarios");
      res.status(500).json({ error: "Error al armar el reporte de talonarios" });
    }
  }

  /** POST /despachos/talonarios/bajas -- regulariza vales que faltan (0185), con su motivo: uno,
   *  varios o todo un tramo. Queda en la Bitácora con quién, cuándo y por qué. Solo admin y
   *  operador. */
  async postBajaVales(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const input = req.validatedBody as BajaValesCombustibleInput;
      const resultado = await withTenant(tenantId, (client) =>
        service.darDeBajaVales(client, tenantId, req.usuario!.id, input)
      );
      if (resultado.estado === "con_vales") {
        res.status(409).json({
          error: `Estos vales ya tienen movimiento: ${resultado.registrados.join(", ")}. No se pueden regularizar.`,
        });
        return;
      }
      if (resultado.estado === "ya_dada_de_baja") {
        res.status(409).json({ error: "Alguno de estos vales ya está regularizado." });
        return;
      }
      await registrarAuditoria({
        accion: "combustible.vales_baja",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          serie: input.serie,
          cantidad: resultado.cantidad,
          numeros: input.numeros,
          motivo: input.motivo,
          detalle: input.detalle ?? null,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      res.status(201).json({ cantidad: resultado.cantidad });
    } catch (err) {
      logger.error({ err }, "No se pudo regularizar los vales");
      res.status(500).json({ error: "Error al regularizar los vales" });
    }
  }

  /** POST /despachos/talonarios/bajas/deshacer -- deshace la regularización de vales (0186), con el
   *  motivo. No borra nada: queda anulada con quién, cuándo y por qué, y en la Bitácora. Solo admin
   *  y operador. */
  async postDeshacerRegularizacion(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const input = req.validatedBody as DeshacerBajaValesCombustibleInput;
      const resultado = await withTenant(tenantId, (client) =>
        service.deshacerRegularizacion(client, tenantId, req.usuario!.id, input)
      );
      if (resultado.estado === "no_regularizados") {
        res.status(409).json({
          error: `Estos vales no están regularizados: ${resultado.noRegularizados.join(", ")}.`,
        });
        return;
      }
      await registrarAuditoria({
        accion: "combustible.vales_baja_deshecha",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          serie: input.serie,
          cantidad: resultado.cantidad,
          numeros: input.numeros,
          motivo: input.motivo,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      res.status(201).json({ cantidad: resultado.cantidad });
    } catch (err) {
      logger.error({ err }, "No se pudo deshacer la regularización de vales");
      res.status(500).json({ error: "Error al deshacer la regularización" });
    }
  }

  // ── Alertas (migrations/0068) ─────────────────────────────────────────

  /** GET /alertas -- la campanita, la Bandeja y el panel de Tanques
   *  comparten este listado (la campanita solo pide ?solo_no_leidas=true).
   *  Visibilidad de gerencia, no del operador (ver combustible.routes.ts). */
  async listarAlertas(req: Request, res: Response) {
    const filtros = filtrosAlertasDe(req.query);
    if ("error" in filtros) {
      res.status(400).json({ error: filtros.error });
      return;
    }
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const filas = await withTenant(tenantId, (client) =>
        service.listarAlertas(client, tenantId, filtros, paginacion, alcanceDe(req))
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ error: "Error al listar alertas" });
    }
  }

  /** GET /alertas/resumen -- los contadores de la Bandeja (sin leer,
   *  pendientes, por revisar, resueltas), con los mismos filtros que el
   *  listado salvo el estado, y dentro del alcance de quien mira. */
  async resumenAlertas(req: Request, res: Response) {
    const filtros = filtrosAlertasDe(req.query);
    if ("error" in filtros) {
      res.status(400).json({ error: filtros.error });
      return;
    }
    try {
      const tenantId = getTenantId(req);
      const resumen = await withTenant(tenantId, (client) =>
        service.contarAlertas(client, tenantId, filtros, alcanceDe(req))
      );
      res.json(resumen);
    } catch {
      res.status(500).json({ error: "Error al contar alertas" });
    }
  }

  /** PATCH /alertas/leidas -- sin `ids` marca TODAS las no leídas QUE ESTÁN
   *  EN EL ALCANCE de quien aprieta (el botón "marcar todas como leídas" de
   *  la campanita). El estado de leída es compartido entre quienes las ven,
   *  no por usuario (ver migrations/0068), y justamente por eso el alcance
   *  importa: sin él, el usuario de una sede marcaba como leída la alerta de
   *  otra, que él no podía ni abrir, y la hacía desaparecer del tablero de
   *  quien sí tenía que atenderla. */
  async marcarAlertasLeidas(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { ids } = req.validatedBody as MarcarAlertasLeidasCombustibleInput;
      await withTenant(tenantId, (client) =>
        service.marcarAlertasLeidas(client, tenantId, alcanceDe(req), ids)
      );
      await publicarEventoTenant(tenantId, "combustible.alertas_actualizadas", {
        ids: ids ?? null,
      });
      res.status(204).send();
    } catch {
      res.status(500).json({ error: "Error al marcar alertas como leídas" });
    }
  }

  /** PATCH /alertas/:alertaId/resolver -- revisión manual, con MOTIVO
   *  obligatorio (0077). Aplica a los siete tipos que necesitan que alguien
   *  los mire; los que se resuelven solos (hueco, nivel bajo, sin medir) no
   *  están en la lista -- ver TIPOS_REVISABLES en el repository.
   *
   *  404 si no existe o es de otro tipo/ya estaba resuelta: el repository no
   *  distingue esos casos porque acá no hace falta, no hay nada que corregir
   *  aparte de reintentar. */
  async resolverAlertaManual(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const alertaId = Number(req.params.alertaId);
      const { motivo } = req.validatedBody as ResolverAlertaCombustibleInput;

      const resuelta = await withTenant(tenantId, (client) =>
        service.resolverAlertaManual(
          client,
          tenantId,
          alertaId,
          req.usuario!.id,
          motivo,
          alcanceDe(req)
        )
      );
      if (!resuelta) {
        res
          .status(404)
          .json({ error: "Alerta no encontrada, ya revisada, o no es de tipo revisable" });
        return;
      }

      // CERRAR UNA ALERTA NO SE AUDITABA. Quedaba el `resuelta_por` en la
      // propia fila, pero nada en la bitácora -- así que "¿quién dio por
      // revisados los faltantes de agosto?" no se podía contestar desde la
      // pantalla que existe para contestar justamente eso.
      //
      // Y cuando el que cierra es el mismo que cargó el movimiento, va con
      // acción propia: es el hallazgo de segregación de funciones, y tiene
      // que poder filtrarse sin leer todos los cierres uno por uno.
      await registrarAuditoria({
        accion: resuelta.autorevision
          ? "combustible.alerta_autorevisada"
          : "combustible.alerta_resuelta",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          alertaId,
          tipo: resuelta.tipo,
          motivo,
          autorevision: resuelta.autorevision,
        },
        contexto: contextoAuditoriaModulo(req),
      });

      await publicarEventoTenant(tenantId, "combustible.alerta_resuelta", {
        alertaId,
        tipo: resuelta.tipo,
      });

      res.json(resuelta);
    } catch {
      res.status(500).json({ error: "Error al resolver la alerta" });
    }
  }

  /** GET /bitacora -- el historial de cambios del módulo, para el PROPIO
   *  tenant.
   *
   *  Hasta acá todo quedaba registrado pero solo lo podía ver el dueño del
   *  software desde el panel de plataforma. Un control que únicamente puede
   *  revisar el proveedor no es un control de la empresa: gerencia tiene que
   *  poder responder "¿quién cambió esto?" sin pedirle nada a nadie.
   *
   *  Reusa `listarAuditoriaService` en vez de consultar `platform_audit_log`
   *  desde acá, y no es casualidad: esa tabla NO tiene RLS, y el servicio ya
   *  resuelve bien las dos trampas que trae -- filtrar por tenant a mano, y
   *  resolver los nombres de `usuarios` (que SÍ tiene RLS) agrupando por
   *  tenant dentro de withTenant(). Duplicar esa lógica acá era la forma
   *  segura de equivocarse. El lint del repo directamente prohíbe importar
   *  `pool` en un controller de módulo, por este mismo motivo.
   *
   *  El `tenantId` sale de la sesión, nunca del query: si viniera del
   *  cliente, un admin podría pedir la bitácora de otra empresa.
   *
   *  Solo admin, como el resto de la visibilidad de gerencia. */
  async listarBitacora(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const desde = typeof req.query.desde === "string" ? req.query.desde : undefined;
      const hasta = typeof req.query.hasta === "string" ? req.query.hasta : undefined;

      const pagina = await listarAuditoriaService({
        tenantId,
        accionPrefijo: "combustible.",
        // Vive en el módulo de Equipos pero afloja un control de combustible
        // (el techo diario por equipo), así que tiene que verse acá: es la
        // pantalla donde gerencia busca quién tocó qué de la vigilancia.
        accionesExtra: ["equipos.capacidad_tanque_ampliada"],
        desde,
        hasta,
        limit: paginacion.pageSize,
      });

      // Se traduce a la forma que ya usa el resto del módulo (snake_case y
      // un `usuario` legible) en vez de filtrar el shape del panel de
      // plataforma hacia la pantalla del tenant.
      const filas = pagina.entradas.map((e) => ({
        id: e.id,
        accion: e.accion,
        // null = lo hizo el sistema (un worker), no una persona. Decirlo
        // explícitamente evita que se lea como un dato faltante.
        usuario: e.usuarioId ? (e.usuarioEmail ?? "Usuario eliminado") : "Sistema",
        detalle: e.detalle,
        creado_en: e.creadoEn,
      }));

      // Sin `armarRespuestaPaginada`: ese helper espera un `total_count` que
      // la auditoría no calcula (pagina por cursor, no por offset). La forma
      // `{ data }` es la que el panel ya consume.
      res.json({ data: filas, pagination: { pageSize: paginacion.pageSize } });
    } catch {
      res.status(500).json({ error: "Error al obtener la bitácora" });
    }
  }

  // ── Conciliación (migraciones 0071/0072) ──────────────────────────────

  /** GET /config -- hoy solo la ventana de gracia. Un tenant que nunca la
   *  tocó igual recibe el default (72h), no un 404: para quien consulta no
   *  hay diferencia entre "no configurada" y "configurada en el default". */
  async getConfig(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const config = await withTenant(tenantId, (client) => service.getConfig(client, tenantId));
      res.json(config);
    } catch {
      res.status(500).json({ error: "Error al obtener la configuración de combustible" });
    }
  }

  /** PUT /config -- subir la ventana AFLOJA el control (los hallazgos
   *  tardan más en congelarse), así que se audita con el "quién" como
   *  cualquier acción correctiva. */
  async guardarConfig(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const nueva = req.validatedBody as ConfigCombustibleInput;

      // Qué se afloja hay que medirlo ANTES de guardar, contra lo que había.
      // Subir la ventana o los días sin medir, y subir o apagar cualquiera de
      // los dos topes de 0079, debilitan la vigilancia sin tocar un solo vale
      // ni un solo tanque -- que era la forma más cómoda de robar que quedaba.
      // Qué se afloja se decide ANTES de guardar, y si afloja sin motivo no se
      // guarda nada: mismo trato que la ficha del tanque. Hasta la 5ª
      // auditoría la config era la excepción -- apagar un tope o alargar la
      // ventana de gracia se guardaba sin explicar nada.
      const antesDeGuardar = await withTenant(tenantId, (client) =>
        service.getConfig(client, tenantId)
      );
      const aflojaSinMotivo = service.evaluarAflojamientoConfig(antesDeGuardar, nueva);
      if (aflojaSinMotivo.length > 0 && !nueva.motivo_ajuste) {
        const detalle = aflojaSinMotivo.map((c) => `${c.control}: ${c.de} → ${c.a}`).join("; ");
        res.status(400).json({
          error:
            `Este cambio reduce la vigilancia del módulo (${detalle}). ` +
            `Indicá el motivo para dejarlo registrado.`,
          requiere_motivo: true,
          aflojados: aflojaSinMotivo,
        });
        return;
      }

      const { guardada, aflojados } = await withTenant(tenantId, async (client) => {
        const antes = await service.getConfig(client, tenantId);
        const aflojados = service.evaluarAflojamientoConfig(antes, nueva);
        const guardada = await service.guardarConfig(
          client,
          tenantId,
          {
            ventanaGraciaHoras: nueva.ventana_gracia_horas,
            diasSinMedir: nueva.dias_sin_medir,
            diasVentanaDescuadre: nueva.dias_ventana_descuadre,
            diasCargaRetroactiva: nueva.dias_carga_retroactiva,
            diasSinVigilancia: nueva.dias_sin_vigilancia,
            llenadosPorDiaMax: nueva.llenados_por_dia_max,
            topeSinCapacidadL: nueva.tope_diario_sin_capacidad_l,
            grifieroRegistraVarilla: nueva.grifero_registra_varilla,
            recepcionRequiereValidacion: nueva.recepcion_requiere_validacion,
            horasParaValidarRecepcion: nueva.horas_para_validar_recepcion,
            diasSinVarillaDeControl: nueva.dias_sin_varilla_de_control,
            diasCisternaConSaldo: nueva.dias_cisterna_con_saldo,
            topeDiarioUreaL: nueva.tope_diario_urea_l,
            ratioUreaDieselMaxPct: nueva.ratio_urea_diesel_max_pct,
            diasSinConteoUrea: nueva.dias_sin_conteo_urea,
            stockMinimoUreaL: nueva.stock_minimo_urea_l,
            stockMaximoUreaL: nueva.stock_maximo_urea_l,
            toleranciaPrecioUreaPct: nueva.tolerancia_precio_urea_pct,
            despachoPideMedidor: nueva.despacho_pide_medidor,
          },
          req.usuario!.id
        );
        return { guardada, aflojados };
      });

      await registrarAuditoria({
        // Misma distinción que en el tanque (#143): una acción propia para
        // "acá se redujo la vigilancia" hace que buscar quién apagó un
        // control no obligue a leer todos los cambios de config uno por uno.
        accion:
          aflojados.length > 0
            ? "combustible.config_vigilancia_reducida"
            : "combustible.config_actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle:
          aflojados.length > 0
            ? { ...nueva, aflojados, motivo: nueva.motivo_ajuste }
            : { ventanaGraciaHoras: nueva.ventana_gracia_horas },
        contexto: contextoAuditoriaModulo(req),
      });

      if (aflojados.length > 0) {
        // Nunca bloquea: el cambio ya está guardado y auditado (mismo
        // criterio que el aflojamiento del tanque).
        try {
          const admins = await withTenant(tenantId, (client) =>
            service.findDestinatariosAlertasCombustible(client, tenantId, null)
          );
          await enviarCorreoVigilanciaReducida(admins, {
            quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un administrador",
            objeto: "la configuración del módulo de combustible",
            motivo: nueva.motivo_ajuste ?? "",
            cambios: aflojados,
          });
        } catch (err) {
          logger.warn({ err, tenantId }, "No se pudo avisar del aflojamiento de configuración");
        }
      }
      await publicarEventoTenant(tenantId, "combustible.config_actualizada", {
        ventanaGraciaHoras: nueva.ventana_gracia_horas,
      });
      res.json(guardada);
    } catch {
      res.status(500).json({ error: "Error al guardar la configuración de combustible" });
    }
  }

  /** GET /:id/kardex?desde=&hasta= -- el movimiento del tanque en UNA línea
   *  de tiempo, con saldo corriente. Es lo primero que pide un auditor y
   *  hasta ahora el módulo solo tenía tres historiales separados.
   *
   *  Solo admin, igual que la bitácora y las alertas: es visibilidad de
   *  gerencia, no trabajo de cancha.
   *
   *  Sin paginar a propósito. Un kardex paginado no sirve: el saldo corriente
   *  y el descuadre acumulado solo tienen sentido si se ve el período
   *  entero. El período se acota con las fechas, no con páginas -- por eso
   *  el schema exige las dos y limita el rango. */
  async getKardex(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;

      const kardex = await withTenant(tenantId, (client) =>
        service.armarKardex(client, tenantId, id, desde, hasta)
      );
      if (!kardex) {
        res.status(404).json({ error: "Tanque no encontrado" });
        return;
      }
      res.json(kardex);
    } catch {
      res.status(500).json({ error: "Error al armar el kardex del tanque" });
    }
  }

  /** GET /:id/kardex/csv -- el mismo kardex, para llevárselo.
   *
   *  Reusa `armarKardex` entero: el archivo y la pantalla no pueden salir de
   *  dos cálculos distintos, o el día que difieran nadie va a saber cuál
   *  creer. Acá solo se serializa.
   *
   *  El .xlsx con formato queda pendiente (Kenif lo pidió como segunda
   *  opción). Cuando llegue, se le enchufa otro serializador a estos mismos
   *  datos -- por eso el armado vive en el service y no acá. */
  async getKardexCsv(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;

      const kardex = await withTenant(tenantId, (client) =>
        service.armarKardex(client, tenantId, id, desde, hasta)
      );
      if (!kardex) {
        res.status(404).json({ error: "Tanque no encontrado" });
        return;
      }

      const u = kardex.tanque.unidad;
      const csv = armarCsv(
        [
          "Fecha",
          "Movimiento",
          "Documento",
          "Detalle",
          `Entrada (${u})`,
          `Salida (${u})`,
          `Saldo teórico (${u})`,
          `Medido (${u})`,
          `Dif. tramo (${u})`,
          `Dif. acumulada (${u})`,
          "Quién",
          "Anulado / histórico",
          "Motivo de anulación",
          `Totalizador (${u})`,
        ],
        kardex.filas.map((f) => [
          // Fecha local y no ISO: con el ISO, Excel trata la columna como
          // texto y el auditor no puede ordenar por fecha, que es lo primero
          // que hace.
          new Date(f.ocurrido_en).toLocaleString("es-PE", { timeZone: "America/Lima" }),
          f.tipo === "recepcion"
            ? "Recepción"
            : f.tipo === "despacho"
              ? "Despacho"
              : f.tipo === "traspaso_tanqueta"
                ? "Traspaso a tanqueta"
                : f.tipo === "cisterna_al_tanque"
                  ? "Cisterna al tanque"
                  : f.tipo === "retorno_tanqueta"
                    ? "Retorno de tanqueta"
                    : f.tipo === "precinto"
                      ? "Precinto"
                      : "Varilla",
          f.documento,
          f.detalle,
          f.entrada || "",
          f.salida || "",
          f.saldo_teorico,
          f.nivel_medido,
          f.dif_tramo,
          f.dif_acumulada,
          f.usuario,
          f.anulada ? "SÍ" : f.historico ? "HISTÓRICO" : "",
          f.motivo_anulacion,
          f.totalizador,
        ])
      );

      // Se audita ANTES de entregar el archivo, no después. Dos motivos: es
      // la convención del módulo entero (auditar y recién ahí responder), y
      // acá además importa el orden -- si el registro se escribiera después
      // del `send`, la respuesta ya salió y una falla del registro dejaría
      // el dato afuera sin rastro de quién se lo llevó.
      //
      // Llevarse el movimiento del tanque ES una acción de auditoría, no una
      // consulta más: si mañana ese archivo aparece circulando, el registro
      // dice de dónde salió.
      await registrarAuditoria({
        accion: "combustible.kardex_exportar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          combustibleId: id,
          codigo: kardex.tanque.codigo,
          desde,
          hasta,
          filas: kardex.filas.length,
          descuadreFinal: kardex.resumen.descuadre_final,
        },
        contexto: contextoAuditoriaModulo(req),
      });

      const archivo = sanearNombreArchivo(
        `kardex-${kardex.tanque.codigo}-${desde.slice(0, 10)}-a-${hasta.slice(0, 10)}.csv`
      );
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${archivo}"`);
      res.send(csv);
    } catch {
      res.status(500).json({ error: "Error al exportar el kardex" });
    }
  }

  /** GET /:id/kardex/xlsx -- el mismo kardex, en planilla de verdad.
   *
   *  Convive con el CSV, no lo reemplaza: el CSV lo abre cualquier cosa y
   *  sirve para pegar en otro sistema. Lo que agrega el .xlsx es lo que el
   *  CSV no puede dar por definición -- números que son números (un faltante
   *  de -300 se SUMA, no es texto), dos hojas, y totales como fórmulas vivas
   *  que se recalculan si el auditor filtra o borra filas.
   *
   *  Sale del mismo `armarKardex` que la pantalla y que el CSV, por la misma
   *  razón de siempre: tres cálculos distintos para el mismo número es tener
   *  tres versiones de la verdad. */
  async getKardexXlsx(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;

      const kardex = await withTenant(tenantId, (client) =>
        service.armarKardex(client, tenantId, id, desde, hasta)
      );
      if (!kardex) {
        res.status(404).json({ error: "Tanque no encontrado" });
        return;
      }

      const u = kardex.tanque.unidad;
      const encabezados: CeldaXlsx[] = [
        "Fecha",
        "Movimiento",
        "Documento",
        "Detalle",
        `Entrada (${u})`,
        `Salida (${u})`,
        `Saldo teórico (${u})`,
        `Medido (${u})`,
        `Dif. tramo (${u})`,
        `Dif. acumulada (${u})`,
        "Quién",
        "Anulado / histórico",
        "Motivo de anulación",
        // Al FINAL a propósito: las fórmulas del resumen apuntan a E, F, H y L.
        `Totalizador (${u})`,
      ].map((t) => ({ valor: t, negrita: true }));

      // Litros con 2 decimales: sin formato, una planilla muestra los números
      // como vienen ("17650" o "385.925925925926") y quien la abre no sabe
      // qué decimales importan.
      const litros = (v: number | null | undefined): CeldaXlsx =>
        v === null || v === undefined ? null : { valor: v, formato: "decimal" };

      const filas: CeldaXlsx[][] = kardex.filas.map((f) => [
        fechaLima(f.ocurrido_en),
        f.tipo === "recepcion"
          ? "Recepción"
          : f.tipo === "despacho"
            ? "Despacho"
            : f.tipo === "traspaso_tanqueta"
              ? "Traspaso a tanqueta"
              : f.tipo === "cisterna_al_tanque"
                ? "Cisterna al tanque"
                : f.tipo === "retorno_tanqueta"
                  ? "Retorno de tanqueta"
                  : f.tipo === "precinto"
                    ? "Precinto"
                    : "Varilla",
        f.documento,
        f.detalle,
        litros(f.entrada || null),
        litros(f.salida || null),
        litros(f.saldo_teorico),
        litros(f.nivel_medido),
        litros(f.dif_tramo),
        litros(f.dif_acumulada),
        f.usuario,
        f.anulada ? "SÍ" : f.historico ? "HISTÓRICO" : null,
        f.motivo_anulacion,
        f.totalizador === null ? null : { valor: f.totalizador, formato: "decimal" },
      ]);

      // Los totales del resumen van como FÓRMULA sobre la hoja de detalle, no
      // como número calculado acá. Así el auditor que filtra o borra filas ve
      // el total moverse con lo que está mirando -- que es exactamente para lo
      // que se lleva la planilla.
      const ultima = filas.length + 1; // +1 por la fila de encabezados
      const rango = (col: string) =>
        filas.length > 0 ? `Kardex!${col}2:${col}${ultima}` : `Kardex!${col}2`;

      const resumen: CeldaXlsx[][] = [
        [
          {
            valor: `Kardex ${kardex.tanque.codigo} -- ${kardex.tanque.tanque_nombre}`,
            negrita: true,
          },
        ],
        [],
        ["Período desde", desde.slice(0, 10)],
        ["Período hasta", hasta.slice(0, 10)],
        [`Capacidad (${u})`, { valor: kardex.tanque.capacidad_total, formato: "entero" }],
        [],
        [{ valor: "TOTALES DEL PERÍODO", negrita: true }],
        // Las filas HISTÓRICAS (anteriores a la primera varilla) también se
        // saltean: se ven, pero no mueven el saldo -- ver `armarKardex`.
        // Las filas anuladas se SALTEAN (columna L = "SÍ"), igual que en
        // `armarKardex`. Siguen en la hoja de detalle porque son evidencia,
        // pero un vale anulado no sacó combustible: sumarlo daba otro total
        // que el de la pantalla. Lo encontró la verificación contra el tenant
        // redteam -- 12.170 L en el archivo contra 11.270 en pantalla, y la
        // diferencia era exactamente el vale de 900 L anulado.
        [
          `Entradas (${u})`,
          {
            formula: `SUMIFS(${rango("E")},${rango("L")},"<>SÍ",${rango("L")},"<>HISTÓRICO")`,
            formato: "decimal",
          },
        ],
        [
          `Salidas (${u})`,
          {
            formula: `SUMIFS(${rango("F")},${rango("L")},"<>SÍ",${rango("L")},"<>HISTÓRICO")`,
            formato: "decimal",
          },
        ],
        [
          "Mediciones (varillas)",
          { formula: `COUNTIFS(${rango("H")},"<>",${rango("L")},"<>SÍ")`, formato: "entero" },
        ],
        [`Saldo al inicio (${u})`, litros(kardex.saldo_inicial)],
        [
          `Descuadre final (${u})`,
          // El acumulado de la ÚLTIMA varilla, que es el número que va al
          // informe. `null` cuando no hubo ninguna medición: decir "0" ahí
          // sería afirmar que cuadra, y lo cierto es que no se midió.
          litros(kardex.resumen.descuadre_final),
        ],
        [],
        [{ valor: "SOLO LOS FALTANTES", negrita: true }],
        [
          `Suma de los tramos en negativo (${u})`,
          { formula: `SUMIF(${rango("I")},"<0")`, formato: "decimal" },
        ],
        ["Tramos con faltante", { formula: `COUNTIF(${rango("I")},"<0")`, formato: "entero" }],
      ];

      const libro = armarXlsx([
        {
          nombre: "Kardex",
          filas: [encabezados, ...filas],
          anchos: [19, 12, 16, 18, 12, 12, 14, 12, 12, 14, 18, 9, 26],
        },
        { nombre: "Resumen", filas: resumen, anchos: [34, 18] },
      ]);

      // Mismo criterio que el CSV: se audita ANTES de entregar el archivo.
      // Llevarse el movimiento del tanque es una acción de auditoría, no una
      // consulta -- si mañana ese archivo aparece circulando, el registro
      // dice de dónde salió.
      await registrarAuditoria({
        accion: "combustible.kardex_exportar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          combustibleId: id,
          codigo: kardex.tanque.codigo,
          desde,
          hasta,
          filas: kardex.filas.length,
          descuadreFinal: kardex.resumen.descuadre_final,
          formato: "xlsx",
        },
        contexto: contextoAuditoriaModulo(req),
      });

      const archivo = sanearNombreArchivo(
        `kardex-${kardex.tanque.codigo}-${desde.slice(0, 10)}-a-${hasta.slice(0, 10)}.xlsx`
      );
      res.setHeader("Content-Type", CONTENT_TYPE_XLSX);
      res.setHeader("Content-Disposition", `attachment; filename="${archivo}"`);
      res.send(libro);
    } catch {
      res.status(500).json({ error: "Error al exportar el kardex" });
    }
  }

  /** GET /urea/kardex?desde=&hasta= -- el libro de la urea con saldo
   *  corriente. Sin paginar, por la misma razón que el del tanque: un saldo
   *  corriente cortado en páginas no significa nada. */
  async getKardexUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;
      const kardex = await withTenant(tenantId, (client) =>
        service.armarKardexUrea(client, tenantId, desde, hasta)
      );
      res.json(kardex);
    } catch {
      res.status(500).json({ error: "Error al armar el kardex de urea" });
    }
  }

  /** GET /urea/kardex/xlsx -- el mismo kardex en planilla. Sale del MISMO
   *  `armarKardexUrea` que la pantalla (tres cálculos del mismo saldo serían
   *  tres versiones de la verdad), con totales como fórmulas vivas. Se
   *  audita ANTES de entregar: llevarse el libro es una acción de auditoría. */
  async getKardexUreaXlsx(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;
      const kardex = await withTenant(tenantId, (client) =>
        service.armarKardexUrea(client, tenantId, desde, hasta)
      );

      const encabezados: CeldaXlsx[] = [
        "Fecha",
        "Movimiento",
        "Documento",
        "Detalle",
        "Presentación",
        "Bultos",
        "Factor (L/bulto)",
        "Entrada (L)",
        "Salida (L)",
        "Saldo teórico (L)",
        "Contado (L)",
        "Diferencia (L)",
        "Quién",
        "Anulado",
        "Motivo de anulación",
      ].map((t) => ({ valor: t, negrita: true }));
      const l = (v: number | null): CeldaXlsx =>
        v === null ? null : { valor: v, formato: "decimal" };
      const filas: CeldaXlsx[][] = kardex.filas.map((f) => [
        fechaLima(f.ocurrido_en),
        f.tipo === "entrada" ? "Entrada" : f.tipo === "vale" ? "Vale" : "Conteo",
        f.documento,
        f.detalle,
        // Las columnas no se mueven (las fórmulas de abajo apuntan a H, I y
        // K): "Presentación" lleva el detalle de los renglones (0131), los
        // bultos son la suma, y el factor sale solo si hay un único renglón.
        f.renglones.length
          ? f.renglones.map((r) => `${r.bultos} × ${r.nombre} (${r.factor_litros} L)`).join(" + ")
          : null,
        f.renglones.length
          ? { valor: f.renglones.reduce((a, r) => a + r.bultos, 0), formato: "decimal" }
          : null,
        f.renglones.length === 1 ? l(f.renglones[0].factor_litros) : null,
        l(f.entrada || null),
        l(f.salida || null),
        l(f.saldo_teorico),
        l(f.contado),
        l(f.diferencia),
        f.usuario,
        f.anulada ? "SÍ" : null,
        f.motivo_anulacion,
      ]);
      const ultima = filas.length + 1;
      const rango = (c: string) =>
        filas.length > 0 ? `Kardex!${c}2:${c}${ultima}` : `Kardex!${c}2`;
      const resumen: CeldaXlsx[][] = [
        [{ valor: "Kardex de urea", negrita: true }],
        [],
        ["Período desde", desde.slice(0, 10)],
        ["Período hasta", hasta.slice(0, 10)],
        [],
        [{ valor: "TOTALES DEL PERÍODO", negrita: true }],
        ["Saldo al inicio (L)", l(kardex.saldo_inicial)],
        // Las anuladas ya vienen con 0 en entrada/salida, así que la suma
        // simple coincide con la pantalla; siguen en el detalle como evidencia.
        ["Entradas (L)", { formula: `SUM(${rango("H")})`, formato: "decimal" }],
        ["Salidas (L)", { formula: `SUM(${rango("I")})`, formato: "decimal" }],
        ["Saldo final (L)", l(kardex.resumen.saldo_final)],
        ["Conteos físicos", { formula: `COUNT(${rango("K")})`, formato: "entero" }],
        // null = no se contó: decir 0 afirmaría que cuadra.
        ["Diferencia del último conteo (L)", l(kardex.resumen.diferencia_final)],
      ];
      const libro = armarXlsx([
        {
          nombre: "Kardex",
          filas: [encabezados, ...filas],
          anchos: [19, 10, 16, 26, 13, 9, 12, 12, 12, 14, 12, 12, 18, 9, 26],
        },
        { nombre: "Resumen", filas: resumen, anchos: [34, 18] },
      ]);

      await registrarAuditoria({
        accion: "combustible.urea_kardex_exportar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          desde,
          hasta,
          filas: kardex.filas.length,
          diferenciaFinal: kardex.resumen.diferencia_final,
          formato: "xlsx",
        },
        contexto: contextoAuditoriaModulo(req),
      });
      const archivo = sanearNombreArchivo(
        `kardex-urea-${desde.slice(0, 10)}-a-${hasta.slice(0, 10)}.xlsx`
      );
      res.setHeader("Content-Type", CONTENT_TYPE_XLSX);
      res.setHeader("Content-Disposition", `attachment; filename="${archivo}"`);
      res.send(libro);
    } catch {
      res.status(500).json({ error: "Error al exportar el kardex de urea" });
    }
  }

  /** GET /reportes/controles?desde=&hasta= -- ESTADO DE LA VIGILANCIA
   *  DURANTE EL PERÍODO, que no es lo mismo que su estado de hoy.
   *
   *  Sale de la conversación sobre qué hace un auditor. El correo de
   *  aflojamiento avisa en el momento, pero se esquiva eligiendo la hora:
   *  bajar el umbral un viernes a la noche, sacar el sábado, reponerlo el
   *  domingo. El lunes la ficha del tanque se ve impecable y nadie tiene por
   *  qué sospechar.
   *
   *  Lo que el ladrón NO puede hacer es reescribir el registro. Este reporte
   *  lee esa historia y le pone al lado el número que la vuelve un hallazgo:
   *  cuánto combustible salió DESPUÉS de cada aflojamiento, dentro del
   *  período. "Alguien subió el umbral el viernes" es una anécdota; "y en esa
   *  ventana salieron 14.000 L" es una pregunta que alguien tiene que
   *  contestar.
   *
   *  Dos mitades:
   *  - La PELÍCULA: cada evento que redujo la vigilancia en el período, con
   *    quién, qué control, de cuánto a cuánto, el motivo declarado, y los
   *    litros que se movieron después.
   *  - La FOTO: cómo está cada tanque HOY. Un control apagado hoy no aparece
   *    como evento si se apagó antes del período. */
  async getReporteControles(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;

      // Se reusa el servicio de auditoría por el mismo motivo que la
      // bitácora: `platform_audit_log` NO tiene RLS, y ese servicio ya
      // resuelve el filtrado por tenant y los nombres de usuario.
      const pagina = await listarAuditoriaService({
        tenantId,
        accionPrefijo: "combustible.",
        accionesExtra: ["equipos.capacidad_tanque_ampliada"],
        desde,
        hasta,
        limit: 200,
      });

      const ACCIONES_QUE_AFLOJAN = new Set([
        "combustible.tanque_vigilancia_reducida",
        "combustible.config_vigilancia_reducida",
        "combustible.alerta_autorevisada",
        "equipos.capacidad_tanque_ampliada",
      ]);

      const crudos = pagina.entradas.filter((e) => ACCIONES_QUE_AFLOJAN.has(e.accion));

      const { eventos, tanques } = await withTenant(tenantId, async (client) => {
        const eventos = [];
        for (const e of crudos) {
          const d = (e.detalle ?? {}) as Record<string, unknown>;
          const combustibleId = typeof d.combustibleId === "number" ? d.combustibleId : null;
          // Desde el instante del aflojamiento hasta el fin del período: la
          // ventana en la que el control estuvo debilitado, salvo que se haya
          // repuesto antes (eso se ve mirando el evento siguiente).
          const desdeEvento = new Date(e.creadoEn).toISOString();
          const movimiento = await service.findDespachadoEntre(
            client,
            tenantId,
            desdeEvento,
            hasta,
            combustibleId
          );

          // LO QUE DICE LA VARILLA, que es la mitad que faltaba. Un red team
          // subió los tres umbrales a 60 %, sacó 3.000 L sin emitir vale, y
          // este reporte informó "0 L": contaba despachos DECLARADOS, y
          // aflojar el umbral sirve justamente para no declarar.
          //
          // Se calcula ignorando el umbral configurado. El umbral decide si
          // se ALERTA en el momento; nunca si el número existe después.
          const medido = await service.findDescuadreEntre(
            client,
            tenantId,
            desdeEvento,
            hasta,
            combustibleId
          );
          eventos.push({
            cuando: e.creadoEn,
            accion: e.accion,
            quien: e.usuarioId ? (e.usuarioEmail ?? "Usuario eliminado") : "Sistema",
            combustible_id: combustibleId,
            motivo: (d.motivo as string) ?? null,
            aflojados:
              (d.aflojados as unknown[]) ??
              (d.de ? [{ control: "Capacidad de tanque del equipo", de: d.de, a: d.a }] : []),
            detalle: d,
            despachado_despues_l: Number(movimiento.litros.toFixed(2)),
            vales_despues: movimiento.vales,
            // null y no 0 cuando no hubo mediciones: "no se midió" y "cuadra"
            // no son lo mismo, y confundirlos sería repetir el error que este
            // arreglo corrige.
            descuadre_medido_l: medido.tramos === 0 ? null : Number(medido.descuadre.toFixed(2)),
            mediciones_despues: medido.tramos,
          });
        }
        const tanques = await service.findEstadoVigilancia(client, tenantId);
        return { eventos, tanques };
      });

      res.json({
        periodo: { desde, hasta },
        eventos,
        // La foto de hoy: qué controles tiene apagados cada tanque. `activo`
        // incluido -- un tanque desactivado sale del aviso por falta de
        // medición, así que su estado es parte de la respuesta.
        tanques: tanques.map((t: Record<string, unknown>) => {
          const apagados: string[] = [];
          if (t.umbral_descuadre_pct === null) apagados.push("descuadre entre varillas");
          if (t.umbral_descuadre_ciclo_pct === null) apagados.push("acumulado del ciclo");
          if (t.umbral_descuadre_ventana_pct === null) apagados.push("acumulado de la ventana");
          if (t.umbral_diferencia_pct === null) apagados.push("diferencia con la factura");
          return {
            id: t.id,
            codigo: t.codigo,
            tanque_nombre: t.tanque_nombre,
            activo: t.activo,
            controles_apagados: apagados,
            vigilancia:
              apagados.length === 0 ? "completa" : apagados.length === 4 ? "ninguna" : "parcial",
          };
        }),
        resumen: {
          eventos: eventos.length,
          litros_bajo_vigilancia_reducida: Number(
            eventos.reduce((a, e) => a + e.despachado_despues_l, 0).toFixed(2)
          ),
          // El número que un auditor copia al informe: cuánto NO se puede
          // explicar de lo que pasó mientras la vigilancia estuvo baja. Se
          // toma el peor evento y no la suma, porque las ventanas de dos
          // eventos se superponen y sumarlas contaría el mismo faltante dos
          // veces.
          peor_descuadre_medido_l: eventos.reduce<number | null>((peor, e) => {
            if (e.descuadre_medido_l === null) return peor;
            if (peor === null) return e.descuadre_medido_l;
            return Math.abs(e.descuadre_medido_l) > Math.abs(peor) ? e.descuadre_medido_l : peor;
          }, null),
          sin_mediciones: eventos.filter((e) => e.descuadre_medido_l === null).length,
        },
      });
    } catch {
      res.status(500).json({ error: "Error al armar el reporte de controles" });
    }
  }

  /** GET /reportes/segregacion?desde=&hasta= -- QUIÉN HACE Y QUIÉN CONTROLA.
   *
   *  El último de los cuatro reportes que salieron de la charla sobre el rol
   *  del auditor. La pregunta que contesta es la que un auditor hace siempre:
   *  ¿la misma persona que despacha es la que anula, corrige y da por
   *  revisados los faltantes?
   *
   *  NO ACUSA, CUENTA. En una operación chica la respuesta suele ser "sí", y
   *  eso no es un delito -- es un riesgo que hay que conocer para
   *  compensarlo (que alguien más revise el reporte, por ejemplo). Un
   *  reporte que gritara "fraude" cada vez que hay un solo operador se
   *  ignoraría en una semana, que es como mueren los controles.
   *
   *  La distinción que importa está en las dos columnas de "propias": no es
   *  lo mismo anular el vale de otro --que deja dos personas en la
   *  historia-- que anular el propio, donde el que se equivoca y el que
   *  corrige son la misma persona y nadie más se entera. */
  async getReporteSegregacion(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;

      const filas = await withTenant(tenantId, (client) =>
        service.findSegregacion(client, tenantId, desde, hasta)
      );

      const personas = filas.map((f: Record<string, unknown>) => ({
        persona: f.persona,
        usuario_id: f.usuario_id,
        vales_cargados: Number(f.vales_cargados),
        recepciones_cargadas: Number(f.recepciones_cargadas),
        lecturas_cargadas: Number(f.lecturas_cargadas),
        precintos_colocados: Number(f.precintos_colocados),
        conteos_urea: Number(f.conteos_urea),
        conteos_urea_sobre_lo_propio: Number(f.conteos_urea_sobre_lo_propio),
        anulaciones: Number(f.anulaciones),
        anulaciones_propias: Number(f.anulaciones_propias),
        alertas_revisadas: Number(f.alertas_revisadas),
        autorevisiones: Number(f.autorevisiones),
      }));

      // Los conteos de urea cuentan como cargas: son el acto de control de la
      // urea, y dejarlos afuera bajaba la concentración justo en la operación
      // donde el cliente confirmó que una sola persona hace todo.
      const cargasDe = (p: (typeof personas)[number]) =>
        p.vales_cargados + p.recepciones_cargadas + p.lecturas_cargadas + p.conteos_urea;
      const totalCargas = personas.reduce((a, p) => a + cargasDe(p), 0);

      res.json({
        periodo: { desde, hasta },
        personas,
        resumen: {
          personas: personas.length,
          // Si UNA sola persona hizo todo, no hay segregación posible: es el
          // dato que ordena la conversación, mucho antes que cualquier
          // sospecha puntual.
          concentracion_pct:
            totalCargas === 0
              ? null
              : Number(((Math.max(...personas.map(cargasDe), 0) / totalCargas) * 100).toFixed(1)),
          anulaciones_propias: personas.reduce((a, p) => a + p.anulaciones_propias, 0),
          autorevisiones: personas.reduce((a, p) => a + p.autorevisiones, 0),
          conteos_urea_sobre_lo_propio: personas.reduce(
            (a, p) => a + p.conteos_urea_sobre_lo_propio,
            0
          ),
        },
      });
    } catch {
      res.status(500).json({ error: "Error al armar el reporte de segregación" });
    }
  }

  // ── Tanquetas / cubetas (migración 0111) ─────────────────────────────
  //
  // Mismo criterio que surtidores: los errores de negocio salen como AppError
  // desde tanquetas.service. Fuera del alcance es 404, igual que inexistente.

  /** Se cargó desde una tanqueta más de lo que el sistema cree que tenía
   *  (0114). No bloquea --los galones en ruta son estimados-- pero queda
   *  dicho: o la estimación está mal, o entró a la tanqueta combustible que no
   *  se registró. Mismo contrato "nunca lanza" que el resto de los procesar*. */
  private async procesarAlertaTanquetaSobregirada(
    tenantId: string,
    despachoId: number,
    data: CrearDespachoCombustibleInput
  ) {
    try {
      const creada = await withTenant(tenantId, async (client) => {
        // Primero el bloqueo: con cargas simultáneas la segunda espera a que la
        // primera confirme su alerta, y así ve que el aviso ya salió.
        await service.bloquearTanqueta(client, tenantId, data.tanqueta_origen_id!);
        const t = await service.saldoDeTanqueta(client, tenantId, data.tanqueta_origen_id!);
        if (!t || t.saldo >= -0.001) return null;
        const creadas = await service.crearAlertas(client, tenantId, [
          {
            tipo: "tanqueta_sobregirada",
            despachoId,
            detalle: {
              tanqueta: t.codigo,
              saldo: t.saldo,
              cantidad: data.cantidad,
              equipoId: data.equipo_id,
            },
          },
        ]);
        // Un correo por sobregiro, no por vale: solo la primera alerta del
        // episodio avisa; las siguientes, con la tanqueta ya en rojo, quedan
        // en el panel. Una entrada a la tanqueta abre un episodio nuevo.
        const cruzo = !(await service.sobregiroYaAvisado(
          client,
          tenantId,
          data.tanqueta_origen_id!,
          Number(creadas[0].id)
        ));
        const admins = cruzo
          ? await service.findDestinatariosAlertasCombustible(
              client,
              tenantId,
              grifoDeAlertas(creadas)
            )
          : [];
        return { t, cruzo, admins };
      });
      if (creada) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "tanqueta_sobregirada",
          despachoId,
        });
        if (creada.cruzo) {
          await enviarCorreoTanquetaSobregirada(creada.admins, {
            tanqueta: creada.t.codigo,
            saldo: creada.t.saldo,
            cantidad: Number(data.cantidad),
          });
        }
      }
    } catch (err) {
      logger.warn({ err, tenantId, despachoId }, "No se pudo evaluar el saldo de la tanqueta");
    }
  }

  /** GET /despachos/ultimo-medidor?equipo_id= (0115): la última lectura de
   *  horómetro/odómetro de la unidad, para que el formulario la muestre. */
  async ultimoMedidorDeEquipo(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const equipoId = Number(req.query.equipo_id);
    if (!Number.isInteger(equipoId) || equipoId <= 0) {
      res.status(400).json({ error: "equipo_id inválido" });
      return;
    }
    const fila = await withTenant(tenantId, (client) =>
      service.ultimoMedidorDeEquipo(client, tenantId, equipoId)
    );
    res.json(fila ?? null);
  }

  /** GET /tanquetas/formulario (0114): las tanquetas activas del alcance con
   *  saldo y espacio, para los formularios del vale. Lo lee quien registra
   *  despachos (el conductor no tiene el panel de Tanquetas). */
  async listarTanquetasParaFormulario(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    // El conductor sin ninguna unidad a su cargo en Equipos (su DNI no
    // coincide) recibe la lista vacía y esta marca, para decírselo (H-10).
    if (esPerfilConTanqueta(req.usuario!.rol)) {
      const sinUnidad = await withTenant(tenantId, (client) =>
        tanquetas.conductorSinUnidad(client, tenantId, req.usuario!.dni ?? "")
      );
      if (sinUnidad) res.setHeader("X-Conductor-Sin-Unidad", "1");
    }
    res.json(
      await withTenant(tenantId, (client) =>
        tanquetas.tanquetasParaFormulario(
          client,
          tenantId,
          alcanceDe(req),
          esPerfilConTanqueta(req.usuario!.rol) ? (req.usuario!.dni ?? "") : undefined
        )
      )
    );
  }

  /** GET /tanquetas/mias: las tanquetas de la unidad del conductor para su pantalla
   *  (cilindro y selector), incluida la que ya se vació. Sin costos. */
  async listarMisTanquetas(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const { sinUnidad, tanquetas: suyas } = await withTenant(tenantId, (client) =>
      tanquetas.tanquetasDelConductor(client, tenantId, alcanceDe(req), req.usuario!.dni ?? "")
    );
    // Su DNI no coincide con ninguna unidad de Equipos: la lista vacía lleva la marca (H-10).
    if (sinUnidad) res.setHeader("X-Conductor-Sin-Unidad", "1");
    res.json(suyas);
  }

  /** GET /tanquetas/mias/cerradas: las tanquetas que fueron de una unidad suya y ya no, con el
   *  cierre de cada salida. Su historial no desaparece al devolverla. */
  async listarMisTanquetasCerradas(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, (client) =>
        tanquetas.tanquetasCerradasDelConductor(
          client,
          tenantId,
          alcanceDe(req),
          req.usuario!.dni ?? ""
        )
      )
    );
  }

  /** GET /tanquetas/:id/kardex: lo que pasó con la tanqueta mientras fue de su unidad, con el saldo
   *  después de cada fila. Una tanqueta que no existe, está fuera de su alcance o va con otra
   *  unidad da el mismo 404. */
  async kardexDeMiTanqueta(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    // Solo dígitos: Number() también acepta "2940.0", "+2940", "2940e0" o "0xb7c".
    const crudo = String(req.params.tanquetaId);
    const id = /^[1-9][0-9]{0,14}$/.test(crudo) ? Number(crudo) : NaN;
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "tanquetaId debe ser un número entero válido" });
      return;
    }
    const { desde, hasta, unidad, conductor } = req.validatedQuery as KardexTanquetaQuery;
    const kardex = (await this.tanquetaVisible(req, id))
      ? await withTenant(tenantId, (client) =>
          tanquetas.kardexParaConductor(client, tenantId, req.usuario!.dni ?? "", id, {
            desde: desde ? new Date(desde) : undefined,
            hasta: hasta ? new Date(hasta) : undefined,
            unidad,
            conductor,
          })
        )
      : null;
    if (!kardex) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    res.json(kardex);
  }

  /** GET /config/formulario-despacho (0113): lo único de la config que el
   *  formulario del vale necesita, legible por quien registra despachos (la
   *  config completa es solo del admin). */
  async getConfigFormularioDespacho(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const pide = await withTenant(tenantId, (client) =>
      service.getDespachoPideMedidor(client, tenantId)
    );
    res.json({ despacho_pide_medidor: pide });
  }

  /** GET /despachos/excedentes-pendientes (0112): lo cargado directo de la
   *  cisterna a una unidad que todavía no tiene su vale. Solo los de las
   *  sedes del alcance. */
  async listarExcedentesPendientes(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const alcance = alcanceDe(req);
    res.json(
      await withTenant(tenantId, (client) =>
        service.listarExcedentesPendientes(client, tenantId, alcance.todo ? null : alcance.grifos)
      )
    );
  }

  /** GET /despachos/cisternas-con-saldo (0168): lo que quedó en la cisterna
   *  del proveedor y todavía se puede repartir. Solo las sedes del alcance. */
  async listarCisternasConSaldo(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const alcance = alcanceDe(req);
    res.json(
      await withTenant(tenantId, (client) =>
        service.listarCisternasConSaldo(client, tenantId, alcance.todo ? null : alcance.grifos)
      )
    );
  }

  /** GET /despachos/cisternas: la pestaña "Cisternas". `estado=saldo` (por defecto) son las que
   *  aún tienen combustible; `historial`, las vaciadas y las de una recepción anulada. Solo las
   *  sedes del alcance. La placa de las unidades solo viaja si el usuario tiene Flota o Mantenimiento. */
  async listarCisternas(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const alcance = alcanceDe(req);
    const { estado, proveedor_id } = req.validatedQuery as CisternasListadoQuery;
    const conPlaca = tieneUnidades(req.usuario);
    res.json(
      await withTenant(tenantId, (client) =>
        service.listarCisternas(client, tenantId, alcance.todo ? null : alcance.grifos, {
          estado,
          proveedorId: proveedor_id ?? null,
          conPlaca,
        })
      )
    );
  }

  /** POST /despachos/cisterna-al-tanque (0169): pasa lo que quedó en la cisterna
   *  a un tanque con espacio. Idempotente por cliente_uuid (sin señal se encola). */
  async trasladarCisternaAlTanque(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as TrasladarCisternaInput;
      const { fila, creado } = await withTenant(tenantId, (client) =>
        service.trasladarCisternaAlTanque(client, tenantId, req.usuario!.id, data, alcanceDe(req))
      );
      // Un reintento ya guardado: 200, sin duplicar auditoría ni evento.
      if (!creado) {
        res.status(200).json(fila ?? { error: "Este pase ya se había registrado" });
        return;
      }
      await registrarAuditoria({
        accion: "combustible.cisterna_al_tanque",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          trasladoId: fila!.id,
          lineaId: data.linea_id,
          tanqueId: data.combustible_id,
          cantidad: data.cantidad,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
      await publicarEventoTenant(tenantId, "combustible.despacho_creado", {});
      res.status(201).json(fila);
    } catch (err) {
      this.responderErrorDeDespacho(err, res);
    }
  }

  /** GET /compras-cisterna (0171): las compras de cisterna de las sedes del alcance. Quien no las
   *  gestiona (la cancha) solo ve las que ya están por llegar. */
  async listarComprasCisterna(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const gestiona = pestanaPermitida(req.usuario!, "combustible", "cisternas:registrar_compra");
    res.json(
      await withTenant(tenantId, (client) =>
        compras.listarCompras(client, tenantId, alcanceDe(req), gestiona)
      )
    );
  }

  /** POST /compras-cisterna: la encargada registra una compra. Idempotente por cliente_uuid
   *  (sin señal se encola). */
  async crearCompraCisterna(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as CrearCompraCisternaInput;
    const { fila, creado } = await withTenant(tenantId, (client) =>
      compras.crearCompra(client, tenantId, req.usuario!.id, data, alcanceDe(req))
    );
    // Un reintento ya guardado: 200, sin duplicar auditoría ni evento.
    if (!creado) {
      res.status(200).json(fila);
      return;
    }
    await registrarAuditoria({
      accion: "combustible.compra_cisterna_crear",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { compraId: fila.id, ...data },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.compra_cisterna_actualizada", {});
    res.status(201).json(fila);
  }

  /** PATCH /compras-cisterna/:compraId/habilitar: abre la compra a la cancha antes del día. */
  async habilitarCompraCisterna(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.compraId);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "El identificador de la compra no es válido" });
      return;
    }
    const fila = await withTenant(tenantId, (client) =>
      compras.habilitarCompra(client, tenantId, req.usuario!.id, id, alcanceDe(req))
    );
    await registrarAuditoria({
      accion: "combustible.compra_cisterna_habilitar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { compraId: id },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.compra_cisterna_actualizada", {});
    res.json(fila);
  }

  /** PATCH /compras-cisterna/:compraId/anular: con motivo; nunca se borra. */
  async anularCompraCisterna(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.compraId);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "El identificador de la compra no es válido" });
      return;
    }
    const { motivo } = req.validatedBody as AnularCompraCisternaInput;
    const fila = await withTenant(tenantId, (client) =>
      compras.anularCompra(client, tenantId, req.usuario!.id, id, motivo, alcanceDe(req))
    );
    await registrarAuditoria({
      accion: "combustible.compra_cisterna_anular",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { compraId: id, motivo },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.compra_cisterna_actualizada", {});
    res.json(fila);
  }

  /** PATCH /compras-cisterna/:compraId/vincular: la compra se vincula a una recepción que se hizo
   *  antes (la cancha descargó sin que la compra estuviera registrada). */
  async vincularCompraCisterna(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.compraId);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "El identificador de la compra no es válido" });
      return;
    }
    const { recepcion_id } = req.validatedBody as VincularCompraCisternaInput;
    const fila = await withTenant(tenantId, (client) =>
      compras.vincularCompra(client, tenantId, id, recepcion_id, alcanceDe(req))
    );
    await registrarAuditoria({
      accion: "combustible.compra_cisterna_vincular",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { compraId: id, recepcionId: recepcion_id },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.compra_cisterna_actualizada", {});
    res.json(fila);
  }

  /** GET /compras-cisterna/formulario: proveedores de tanque, sedes y precios para el formulario. */
  async datosFormularioCompraCisterna(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, (client) =>
        compras.datosParaElFormulario(client, tenantId, alcanceDe(req))
      )
    );
  }

  /** GET /compras-cisterna/tolerancia: los galones de diferencia que se aceptan entre el documento
   *  y lo descargado. */
  async obtenerToleranciaCompras(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    res.json({
      tolerancia_galones: await withTenant(tenantId, (client) =>
        compras.obtenerTolerancia(client, tenantId)
      ),
    });
  }

  /** PUT /compras-cisterna/tolerancia: la administradora fija la tolerancia (la evaporación del
   *  viaje todavía no está medida). Subirla afloja el control: queda en la auditoría con el valor
   *  anterior. */
  async fijarToleranciaCompras(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const { tolerancia_galones } = req.validatedBody as ToleranciaCompraCisternaInput;
    const { antes, ahora } = await withTenant(tenantId, async (client) => ({
      antes: await compras.obtenerTolerancia(client, tenantId),
      ahora: await compras.fijarTolerancia(client, tenantId, req.usuario!.id, tolerancia_galones),
    }));
    await registrarAuditoria({
      accion: "combustible.compra_cisterna_tolerancia",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { antes, ahora },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json({ tolerancia_galones: ahora });
  }

  /** null si no existe o si su grifo está fuera del alcance del usuario. */
  private async tanquetaVisible(req: Request, id: number) {
    const tenantId = getTenantId(req);
    const alcance = alcanceDe(req);
    const t = await withTenant(tenantId, (client) => tanquetas.getTanqueta(client, tenantId, id));
    if (!t) return null;
    if (!alcance.todo && !alcance.grifos.includes(Number(t.grifo_interno_id))) return null;
    return t;
  }

  async listarTanquetas(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const grifo = req.query.grifo_interno_id ? Number(req.query.grifo_interno_id) : undefined;
    res.json(
      await withTenant(tenantId, (client) =>
        tanquetas.listarTanquetas(client, tenantId, alcanceDe(req), {
          grifoInternoId: Number.isInteger(grifo) ? grifo : undefined,
        })
      )
    );
  }

  async crearTanqueta(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as CrearTanquetaInput;
    const alcance = alcanceDe(req);
    if (!alcance.todo && !alcance.grifos.includes(data.grifo_interno_id)) {
      res.status(404).json({ error: "El grifo no existe" });
      return;
    }
    const creada = await withTenant(tenantId, (client) =>
      tanquetas.crearTanqueta(client, tenantId, req.usuario!.id, data)
    );
    await registrarAuditoria({
      accion: "combustible.tanqueta_crear",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { tanquetaId: creada.id, codigo: creada.codigo, ...data },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.status(201).json(creada);
  }

  async actualizarTanqueta(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.tanquetaId);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "tanquetaId debe ser un número entero válido" });
      return;
    }
    const data = req.validatedBody as ActualizarTanquetaInput;
    const antes = await this.tanquetaVisible(req, id);
    if (!antes) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    const despues = await withTenant(tenantId, (client) =>
      tanquetas.actualizarTanqueta(client, tenantId, id, data)
    );
    await registrarAuditoria({
      accion: "combustible.tanqueta_actualizar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: {
        tanquetaId: id,
        antes: { codigo: antes.codigo, capacidad: antes.capacidad, activa: antes.activa },
        cambios: data,
      },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.json(despues);
  }

  /** Asignar o reasignar la tanqueta a una unidad (0139). La bitácora guarda a
   *  qué unidad iba antes: reasignar cambia quién recibe el combustible. */
  async asignarTanqueta(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.tanquetaId);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "tanquetaId debe ser un número entero válido" });
      return;
    }
    const { equipo_id, serie_talonario, n_vale } = req.validatedBody as AsignarTanquetaInput;
    const antes = await this.tanquetaVisible(req, id);
    if (!antes) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    const despues = await withTenant(tenantId, (client) =>
      tanquetas.asignarTanqueta(
        client,
        tenantId,
        id,
        equipo_id,
        { serie: serie_talonario, numero: n_vale, usuarioId: req.usuario!.id },
        alcanceDe(req)
      )
    );
    await registrarAuditoria({
      accion: "combustible.tanqueta_asignar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: {
        tanquetaId: id,
        codigo: antes.codigo,
        equipoAntes: antes.asignada_vigente ? antes.equipo_asignado_id : null,
        equipoId: equipo_id,
        serieTalonario: serie_talonario,
        nVale: n_vale,
        cantidad: Number(despues?.saldo),
      },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    await this.procesarAlertasValesDeTanqueta(tenantId, [{ serie: serie_talonario, n: n_vale }]);
    res.json(despues);
  }

  /** El grifero recibe la tanqueta de vuelta (0143). La bitácora guarda el saldo
   *  calculado, el validado y el motivo: es lo que explica una diferencia. */
  async retornoTanqueta(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.tanquetaId);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "tanquetaId debe ser un número entero válido" });
      return;
    }
    const {
      saldo_calculado,
      saldo_validado,
      motivo,
      destino,
      tanque_id,
      tanqueta_destino_id,
      equipo_id,
      serie_talonario,
      n_vale,
    } = req.validatedBody as RetornoTanquetaInput;
    const antes = await this.tanquetaVisible(req, id);
    if (!antes) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    const hecho = await withTenant(tenantId, async (client) => {
      const r = await tanquetas.registrarRetornoTanqueta(client, tenantId, id, {
        saldoCalculado: saldo_calculado,
        saldoValidado: saldo_validado,
        motivo,
        usuarioId: req.usuario!.id,
        destino,
        tanqueId: tanque_id,
        tanquetaDestinoId: tanqueta_destino_id,
        alcance: alcanceDe(req),
        unidad:
          destino === "unidad"
            ? { equipoId: equipo_id!, serie: serie_talonario!, numero: n_vale! }
            : undefined,
      });
      const admins = r?.alerta
        ? await service.findDestinatariosAlertasCombustible(
            client,
            tenantId,
            grifoDeAlertas([r.alerta])
          )
        : [];
      return { r, admins };
    });
    const despues = hecho.r?.tanqueta;
    await registrarAuditoria({
      accion: "combustible.tanqueta_retorno",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: {
        tanquetaId: id,
        codigo: antes.codigo,
        equipoId: antes.equipo_asignado_id,
        saldoCalculado: saldo_calculado,
        saldoValidado: saldo_validado,
        motivo: motivo ?? null,
        destino,
        tanqueId: tanque_id ?? null,
        tanquetaDestinoId: tanqueta_destino_id ?? null,
        equipoDestinoId: equipo_id ?? null,
        serieTalonario: serie_talonario ?? null,
        nVale: n_vale ?? null,
      },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    if (hecho.r?.alerta) {
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "tanqueta_retorno_diferencia",
      });
      await enviarCorreoRetornoConDiferencia(hecho.admins, {
        tanqueta: antes.codigo,
        unidad: (hecho.r.alerta.detalle as { unidad?: string | null }).unidad ?? null,
        saldoCalculado: saldo_calculado,
        saldoValidado: saldo_validado,
        motivo: motivo ?? "",
        usuario: req.usuario!.nombre ?? req.usuario!.email,
        acumulado: (
          hecho.r.alerta.detalle as {
            acumulado?: { dias: number; retornos: number; faltante: number; calculado: number };
          }
        ).acumulado,
      });
    }
    // El saldo que pasa a otra unidad lleva el vale de esa salida (#321).
    if (destino === "unidad") {
      await this.procesarAlertasValesDeTanqueta(tenantId, [
        { serie: serie_talonario!, n: n_vale! },
      ]);
    }
    res.status(201).json(despues);
  }

  async historialTanqueta(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.tanquetaId);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "tanquetaId debe ser un número entero válido" });
      return;
    }
    if (!(await this.tanquetaVisible(req, id))) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    res.json(
      await withTenant(tenantId, (client) => tanquetas.historialTanqueta(client, tenantId, id))
    );
  }

  /** El grifero devuelve al tanque (pozo) lo que sobra de una tanqueta sin unidad (0178). */
  async devolverTanquetaAlPozo(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.tanquetaId);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "tanquetaId debe ser un número entero válido" });
      return;
    }
    const { cantidad, tanque_id, motivo } = req.validatedBody as DevolverTanquetaAlPozoInput;
    const antes = await this.tanquetaVisible(req, id);
    if (!antes) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    const hecho = await withTenant(tenantId, (client) =>
      tanquetas.devolverSaldoAlPozo(client, tenantId, id, {
        cantidad,
        tanqueId: tanque_id,
        motivo,
        usuarioId: req.usuario!.id,
      })
    );
    if (!hecho) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    await registrarAuditoria({
      accion: "combustible.tanqueta_devolver_al_pozo",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: {
        tanquetaId: id,
        codigo: antes.codigo,
        cantidad,
        tanqueId: tanque_id,
        motivo: motivo ?? null,
        retornoId: hecho.retornoId,
      },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.status(201).json({ ...hecho.tanqueta, retorno_id: hecho.retornoId });
  }

  /** GET /tanquetas/:id/cuadre -- el cuadre de cada salida a una unidad (solo lectura). */
  async cuadreTanqueta(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.tanquetaId);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "tanquetaId debe ser un número entero válido" });
      return;
    }
    if (!(await this.tanquetaVisible(req, id))) {
      res.status(404).json({ error: "La tanqueta no existe" });
      return;
    }
    res.json(
      await withTenant(tenantId, (client) => tanquetas.cuadreDeTanqueta(client, tenantId, id))
    );
  }

  // ── Surtidores (migración 0098) ──────────────────────────────────────
  //
  // Los errores de negocio salen como AppError desde surtidores.service y
  // los traduce el middleware (asyncHandler): 400, 404 o 409.

  /** Apagar el totalizador de un surtidor, o dar de baja uno que lo usaba,
   *  afloja la vigilancia: misma acción de bitácora y mismo correo que bajar
   *  un umbral del tanque. */
  private async avisarSurtidorAflojado(
    req: Request,
    tenantId: string,
    datos: {
      surtidorId: number;
      nombre: string;
      control: string;
      de: string;
      a: string;
      motivo: string;
    }
  ) {
    const aflojados = [{ control: datos.control, de: datos.de, a: datos.a }];
    await registrarAuditoria({
      accion: "combustible.tanque_vigilancia_reducida",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { surtidorId: datos.surtidorId, aflojados, motivo: datos.motivo },
      contexto: contextoAuditoriaModulo(req),
    });
    try {
      const admins = await withTenant(tenantId, (client) =>
        service.destinatariosDeAlertasDeSurtidor(client, tenantId, datos.surtidorId)
      );
      await enviarCorreoVigilanciaReducida(admins, {
        quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un administrador",
        objeto: `el surtidor ${datos.nombre}`,
        motivo: datos.motivo,
        cambios: aflojados,
      });
    } catch (err) {
      logger.warn(
        { err, tenantId, surtidorId: datos.surtidorId },
        "No se pudo avisar del aflojamiento"
      );
    }
  }

  /** GET /surtidores -- cualquier rol: el vale y la varilla los necesitan. */
  async listarSurtidores(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, (client) =>
        surtidores.listarSurtidores(client, tenantId, alcanceDe(req))
      )
    );
  }

  async crearSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as CrearSurtidorInput;
    const creado = await withTenant(tenantId, (client) =>
      surtidores.crearSurtidor(client, tenantId, req.usuario!.id, data)
    );
    await registrarAuditoria({
      accion: "combustible.surtidor_crear",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { surtidorId: creado.id, ...data },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.status(201).json(creado);
  }

  async actualizarSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.surtidorId);
    const data = req.validatedBody as ActualizarSurtidorInput;
    const antes = await withTenant(tenantId, async (client) => {
      const previo = await service.getSurtidor(client, tenantId, id);
      if (!previo) return null;
      const apaga = previo.usa_totalizador && data.usa_totalizador === false;
      if (apaga && !data.motivo) {
        // 400 y no un guardado silencioso: apagar un control anti-fraude pide
        // decir por qué, igual que en el tanque.
        return { previo, error: "Apagar el totalizador de un surtidor pide un motivo" };
      }
      await surtidores.actualizarSurtidor(client, tenantId, id, data);
      return { previo, error: null };
    });
    if (!antes) {
      res.status(404).json({ error: "Surtidor no encontrado" });
      return;
    }
    if (antes.error) {
      res.status(400).json({ error: antes.error });
      return;
    }
    const apago = antes.previo.usa_totalizador && data.usa_totalizador === false;
    if (apago) {
      await this.avisarSurtidorAflojado(req, tenantId, {
        surtidorId: id,
        nombre: antes.previo.nombre,
        control: "Totalizador del surtidor en cada vale y varilla",
        de: "exigido",
        a: "no exigido",
        motivo: data.motivo!,
      });
    } else {
      await registrarAuditoria({
        accion: "combustible.surtidor_actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { surtidorId: id, cambios: data },
        contexto: contextoAuditoriaModulo(req),
      });
    }
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.json({ ok: true });
  }

  /** PUT /surtidores/:id/calibracion -- el EMP del certificado del contómetro
   *  (0108). No es "aflojar vigilancia" como el totalizador: cargar, corregir
   *  o limpiar un dato de certificado no pide motivo, es información, no un
   *  control que se apaga. */
  async actualizarCalibracionSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.surtidorId);
    const data = req.validatedBody as CalibracionSurtidorInput;
    const actualizado = await withTenant(tenantId, (client) =>
      surtidores.actualizarCalibracionSurtidor(client, tenantId, id, data)
    );
    if (!actualizado) {
      res.status(404).json({ error: "Surtidor no encontrado" });
      return;
    }
    await registrarAuditoria({
      accion: "combustible.surtidor_calibracion_actualizar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { surtidorId: id, ...data },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.json({ ok: true });
  }

  async conectarSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.surtidorId);
    const data = req.validatedBody as ConectarSurtidorInput;
    const conexion = await withTenant(tenantId, (client) =>
      surtidores.conectarTanque(
        client,
        tenantId,
        req.usuario!.id,
        id,
        data.combustible_id,
        data.motivo
      )
    );
    if (!conexion) {
      res.status(404).json({ error: "Surtidor no encontrado" });
      return;
    }
    await registrarAuditoria({
      accion: "combustible.surtidor_conectar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { surtidorId: id, combustibleId: data.combustible_id, motivo: data.motivo },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {
      combustibleId: data.combustible_id,
    });
    res.status(201).json(conexion);
  }

  async desconectarSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.surtidorId);
    const conexionId = Number(req.params.conexionId);
    const { motivo } = req.validatedBody as MotivoSurtidorInput;
    const hecho = await withTenant(tenantId, (client) =>
      surtidores.desconectarTanque(client, tenantId, req.usuario!.id, id, conexionId, motivo)
    );
    if (!hecho) {
      res.status(404).json({ error: "Conexión no encontrada o ya desconectada" });
      return;
    }
    await registrarAuditoria({
      accion: "combustible.surtidor_desconectar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { surtidorId: id, combustibleId: hecho.combustible_id, motivo },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {
      combustibleId: hecho.combustible_id,
    });
    res.json({ ok: true });
  }

  async bajaSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.surtidorId);
    const { motivo } = req.validatedBody as MotivoSurtidorInput;
    const baja = await withTenant(tenantId, (client) =>
      surtidores.bajaSurtidor(client, tenantId, req.usuario!.id, id, motivo)
    );
    if (!baja) {
      res.status(404).json({ error: "Surtidor no encontrado o ya dado de baja" });
      return;
    }
    if (baja.usa_totalizador) {
      await this.avisarSurtidorAflojado(req, tenantId, {
        surtidorId: id,
        nombre: baja.nombre,
        control: `Surtidor "${baja.nombre}" con totalizador`,
        de: "activo",
        a: "dado de baja",
        motivo,
      });
    } else {
      await registrarAuditoria({
        accion: "combustible.surtidor_baja",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { surtidorId: id, motivo },
        contexto: contextoAuditoriaModulo(req),
      });
    }
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.json({ ok: true });
  }

  async reactivarSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.surtidorId);
    const { motivo } = req.validatedBody as MotivoSurtidorInput;
    const ok = await withTenant(tenantId, (client) =>
      surtidores.reactivarSurtidor(client, tenantId, id)
    );
    if (!ok) {
      res.status(404).json({ error: "Surtidor no encontrado o ya activo" });
      return;
    }
    await registrarAuditoria({
      accion: "combustible.surtidor_reactivar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { surtidorId: id, motivo },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {});
    res.json({ ok: true });
  }

  async historialConexionesSurtidor(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.surtidorId);
    res.json(
      await withTenant(tenantId, (client) => surtidores.historialConexiones(client, tenantId, id))
    );
  }

  // ── Grifo interno del tanque (migración 0097) ────────────────────────

  /** POST /:id/mover-grifo -- el único camino para cambiar el grifo de un
   *  tanque. Solo admin, con motivo; la base escribe el movimiento y rechaza
   *  el cambio sin motivo. Los hechos anteriores conservan el grifo donde
   *  ocurrieron: mover no reescribe el pasado. */
  async moverDeGrifo(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const data = req.validatedBody as MoverDeGrifoInput;
    const movido = await withTenant(tenantId, (client) =>
      service.moverDeGrifo(client, tenantId, req.usuario!.id, id, data)
    );
    if (!movido) {
      res.status(404).json({ error: "Tanque no encontrado" });
      return;
    }
    await registrarAuditoria({
      accion: "combustible.tanque_mover_grifo",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: {
        combustibleId: id,
        grifoOrigenId: movido.grifoOrigenId,
        grifoDestinoId: data.grifo_interno_id,
        motivo: data.motivo,
      },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", { combustibleId: id });
    res.json({ ok: true });
  }

  /** GET /:id/movimientos-grifo -- el historial de ubicación del tanque. */
  async listarMovimientosDeGrifo(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const filas = await withTenant(tenantId, (client) =>
      service.listarMovimientosDeGrifo(client, tenantId, Number(req.params.id))
    );
    res.json(filas);
  }

  // ── Precintos numerados (migración 0095) ─────────────────────────────

  /** GET /:id/precintos -- los puntos del tanque con su precinto vigente.
   *  Cualquier rol: el que toma la varilla necesita saber qué puntos mirar. */
  async listarPuntosPrecinto(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const puntos = await withTenant(tenantId, (client) =>
        service.listarPuntosPrecinto(client, tenantId, Number(req.params.id))
      );
      res.json(puntos);
    } catch {
      res.status(500).json({ error: "Error al listar los precintos" });
    }
  }

  /** GET /:id/precintos/historial -- cada colocación y cada varilla que no
   *  coincidió. */
  async historialPrecintos(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const filas = await withTenant(tenantId, (client) =>
        service.historialPrecintos(client, tenantId, Number(req.params.id))
      );
      res.json(filas);
    } catch {
      res.status(500).json({ error: "Error al armar el historial de precintos" });
    }
  }

  /** POST /:id/precintos/puntos -- alta de un punto con su primer precinto.
   *  Es configuración: queda en la bitácora. */
  async crearPuntoPrecinto(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const combustibleId = Number(req.params.id);
      const data = req.validatedBody as CrearPuntoPrecintoInput;
      const creado = await withTenant(tenantId, (client) =>
        service.crearPuntoPrecinto(client, tenantId, req.usuario!.id, combustibleId, data)
      );
      if (!creado) {
        res.status(404).json({ error: "Tanque no encontrado" });
        return;
      }
      await registrarAuditoria({
        accion: "combustible.precinto_punto_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          combustibleId,
          puntoId: creado.puntoId,
          nombre: data.nombre,
          seAbreEnRecepcion: data.se_abre_en_recepcion,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", { combustibleId });
      res.status(201).json({ id: creado.puntoId });
    } catch (err) {
      if (err instanceof Error && err.message.includes("ya tiene un punto llamado")) {
        res.status(409).json({ error: err.message });
        return;
      }
      if (err instanceof Error && err.message.includes("ya se usó")) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al crear el punto de precinto" });
    }
  }

  /** POST /precintos/puntos/:puntoId/cambios -- cambio de precinto FUERA de
   *  una recepción. Se permite, pero siempre deja alerta y correo: es la
   *  puerta que usaría el que roba. */
  async cambiarPrecinto(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const puntoId = Number(req.params.puntoId);
      const data = req.validatedBody as CambiarPrecintoInput;
      const quien = req.usuario!.nombre ?? req.usuario!.email ?? "Alguien";

      const resultado = await withTenant(tenantId, async (client) => {
        const cambio = await service.cambiarPrecinto(
          client,
          tenantId,
          req.usuario!.id,
          puntoId,
          data
        );
        if (!cambio) return null;
        const detalle = {
          tanque: cambio.tanque?.codigo ?? String(cambio.punto.combustible_id),
          punto: cambio.punto.nombre,
          numeroAnterior: cambio.numeroAnterior,
          numeroNuevo: cambio.precinto.numero as string,
          quien,
          motivo: data.motivo,
        };
        await service.crearAlertas(client, tenantId, [
          {
            tipo: "precinto_reemplazado",
            combustibleId: cambio.punto.combustible_id,
            detalle: { ...detalle, puntoId, precintoId: Number(cambio.precinto.id) },
          },
        ]);
        const admins = await service.destinatariosDeAlertasDeTanque(
          client,
          tenantId,
          cambio.punto.combustible_id
        );
        return { cambio, detalle, admins };
      });
      if (!resultado) {
        res.status(404).json({ error: "Punto de precinto no encontrado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.precinto_cambiar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          combustibleId: resultado.cambio.punto.combustible_id,
          puntoId,
          numeroAnterior: resultado.cambio.numeroAnterior,
          numeroNuevo: resultado.detalle.numeroNuevo,
          motivo: data.motivo,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "precinto_reemplazado",
        combustibleId: resultado.cambio.punto.combustible_id,
      });
      try {
        await enviarCorreoPrecintoReemplazado(resultado.admins, resultado.detalle);
      } catch (err) {
        logger.warn({ err, tenantId, puntoId }, "No se pudo avisar del cambio de precinto");
      }
      res.status(201).json(resultado.cambio.precinto);
    } catch (err) {
      if (err instanceof Error && err.message.includes("ya se usó")) {
        res.status(409).json({ error: err.message });
        return;
      }
      if (
        err instanceof Error &&
        (err.message.includes("está dado de baja") || err.message.includes("se colocó después"))
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al cambiar el precinto" });
    }
  }

  /** PATCH /precintos/puntos/:puntoId/baja -- dejar de vigilar un punto.
   *  Cuenta como aflojar la vigilancia: misma acción de auditoría y mismo
   *  correo que bajar un umbral. */
  async bajaPuntoPrecinto(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const puntoId = Number(req.params.puntoId);
      const { motivo } = req.validatedBody as BajaPuntoPrecintoInput;
      const baja = await withTenant(tenantId, (client) =>
        service.bajaPuntoPrecinto(client, tenantId, puntoId, motivo)
      );
      if (!baja) {
        res.status(404).json({ error: "Punto no encontrado o ya dado de baja" });
        return;
      }
      const aflojados = [
        { control: `Precinto "${baja.nombre}"`, de: "verificado", a: "dado de baja" },
      ];
      await registrarAuditoria({
        accion: "combustible.tanque_vigilancia_reducida",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { combustibleId: baja.combustible_id, puntoId, aflojados, motivo },
        contexto: contextoAuditoriaModulo(req),
      });
      try {
        const { admins, tanque } = await withTenant(tenantId, async (client) => ({
          admins: await service.destinatariosDeAlertasDeTanque(
            client,
            tenantId,
            baja.combustible_id
          ),
          tanque: await service.getById(client, tenantId, baja.combustible_id),
        }));
        await enviarCorreoVigilanciaReducida(admins, {
          quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un administrador",
          objeto: tanque
            ? `${tanque.codigo} — ${tanque.tanque_nombre}`
            : `Tanque ${baja.combustible_id}`,
          motivo,
          cambios: aflojados,
        });
      } catch (err) {
        logger.warn({ err, tenantId, puntoId }, "No se pudo avisar de la baja del precinto");
      }
      await publicarEventoTenant(tenantId, "combustible.tanque_actualizado", {
        combustibleId: baja.combustible_id,
      });
      res.json({ message: "Punto dado de baja" });
    } catch {
      res.status(500).json({ error: "Error al dar de baja el punto" });
    }
  }

  /** GET /reportes/consumo-equipos?desde=&hasta= -- CONSUMO POR EQUIPO.
   *
   *  El control del robo que sale CON vale (se declaran 400 L y se cargan
   *  380): ni la varilla ni el totalizador lo ven, porque del tanque salieron
   *  400 de verdad. Lo único que lo delata es el trabajo que ese combustible
   *  tendría que haber hecho. Compara cada equipo contra sus pares y contra
   *  su propio pasado; el detalle está en service.reporteConsumoEquipos. */
  async getReporteConsumoEquipos(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as KardexCombustibleQuery;
      const reporte = await withTenant(tenantId, (client) =>
        service.reporteConsumoEquipos(client, tenantId, desde, hasta)
      );
      res.json(reporte);
    } catch {
      res.status(500).json({ error: "Error al armar el reporte de consumo" });
    }
  }

  /** GET /anomalias -- los hallazgos ya congelados. Solo lectura: la tabla
   *  es append-only a propósito (ver migrations/0072), no hay endpoint para
   *  editarlas ni borrarlas. */
  async listarAnomalias(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const filas = await withTenant(tenantId, (client) =>
        service.listarAnomalias(client, tenantId, paginacion, alcanceDe(req))
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ error: "Error al listar anomalías" });
    }
  }

  // ── Grifos externos (migrations/0063) ─────────────────────────────────

  async listarGrifos(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const grifos = await withTenant(tenantId, (client) => service.listarGrifos(client, tenantId));
      res.json(grifos);
    } catch {
      res.status(500).json({ error: "Error al listar proveedores" });
    }
  }

  async listarGrifosParaFormulario(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const grifos = await withTenant(tenantId, (client) =>
        service.listarGrifosDeRutaParaFormulario(client, tenantId)
      );
      res.json(grifos);
    } catch {
      res.status(500).json({ error: "Error al listar proveedores" });
    }
  }

  async crearGrifo(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearGrifoCombustibleInput;
      const grifo = await withTenant(tenantId, (client) =>
        service.crearGrifo(client, tenantId, req.usuario!.id, data)
      );
      await registrarAuditoria({
        accion: "combustible.grifo_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          grifoId: grifo.id,
          nombre: data.nombre,
          ruc: data.ruc,
          abasteceRuta: data.abastece_ruta,
          abasteceTanque: data.abastece_tanque,
          abasteceUrea: data.abastece_urea,
          abasteceUreaRuta: data.abastece_urea_ruta,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      res.status(201).json(grifo);
    } catch (err) {
      if (err instanceof Error && err.message.includes("ya existe un proveedor")) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al crear el proveedor" });
    }
  }

  async actualizarGrifo(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as ActualizarGrifoCombustibleInput;
      const grifo = await withTenant(tenantId, (client) =>
        service.actualizarGrifo(client, tenantId, id, data, {
          estadoSoloEnProveedores: tieneModulo(req.usuario, "proveedores"),
        })
      );
      if (!grifo) {
        res.status(404).json({ error: "Proveedor no encontrado" });
        return;
      }
      await registrarAuditoria({
        accion: "combustible.grifo_actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          grifoId: id,
          nombre: data.nombre,
          activo: data.activo,
          abasteceRuta: data.abastece_ruta,
          abasteceTanque: data.abastece_tanque,
          abasteceUrea: data.abastece_urea,
          abasteceUreaRuta: data.abastece_urea_ruta,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      res.json(grifo);
    } catch (err) {
      if (err instanceof Error && err.message.includes("ya existe un proveedor")) {
        res.status(409).json({ error: err.message });
        return;
      }
      if (err instanceof EstadoSoloEnProveedoresError) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al actualizar el proveedor" });
    }
  }

  // ── Precios de combustible (migrations/0063) ──────────────────────────

  async listarPrecios(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const precios = await withTenant(tenantId, (client) =>
        service.listarPrecios(client, tenantId)
      );
      res.json(precios);
    } catch {
      res.status(500).json({ error: "Error al listar precios" });
    }
  }

  /** GET /precios/ultimo-grifero -- el último precio puesto por el grifero, por tanque. */
  async ultimoPrecioGrifero(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const filas = await withTenant(tenantId, (client) =>
        service.ultimoPrecioGrifero(client, tenantId)
      );
      res.json(filas);
    } catch {
      res.status(500).json({ error: "Error al leer el último precio del grifero" });
    }
  }

  /** POST /precios/masivo -- el mismo precio a varios tanques o proveedores
   *  de ruta, todo o nada. Una entrada de bitácora por precio creado, con la
   *  misma acción que el alta individual, para que la bitácora no distinga
   *  cómo se cargó. */
  async crearPreciosMasivo(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearPreciosCombustibleMasivoInput;
      const precios = await withTenant(tenantId, (client) =>
        service.crearPreciosMasivo(client, tenantId, req.usuario!.id, data)
      );
      for (const precio of precios) {
        await registrarAuditoria({
          accion: "combustible.precio_crear",
          tenantId,
          usuarioId: req.usuario!.id,
          detalle: {
            precioId: precio.id,
            tipoCombustible: data.tipo_combustible,
            precioUnitario: data.precio_unitario,
            masivo: true,
          },
          contexto: contextoAuditoriaModulo(req),
        });
      }
      res.status(201).json(precios);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes("no existe en este tenant") ||
          err.message.includes("no está marcado como proveedor"))
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al crear los precios" });
    }
  }

  /** GET /precios/vigente -- el que el frontend llama para autocompletar
   *  el C.U del despacho ANTES de mandar el POST. Devuelve 200 con
   *  `precio: null` si no hay ninguno cargado todavía -- no es un error,
   *  el operador simplemente tipea el costo a mano esta vez. */
  async getPrecioVigente(req: Request, res: Response) {
    return this.responderPrecioVigente(req, res, false);
  }

  /** Mismo cálculo, respuesta mínima y sin el tanque para el conductor. */
  async getPrecioVigenteParaFormulario(req: Request, res: Response) {
    return this.responderPrecioVigente(req, res, true);
  }

  private async responderPrecioVigente(req: Request, res: Response, soloParaFormulario: boolean) {
    try {
      const tenantId = getTenantId(req);
      const tipoCombustible = req.query.tipo_combustible;
      const combustibleIdRaw = req.query.combustible_id;
      const grifoIdRaw = req.query.grifo_id;
      const fecha = typeof req.query.fecha === "string" ? req.query.fecha : undefined;

      if (typeof tipoCombustible !== "string" || !fecha) {
        res
          .status(400)
          .json({ error: "Los query params tipo_combustible y fecha son obligatorios" });
        return;
      }
      // Entrada mal formada = 400, no un 500 del cast de Postgres: tipo fuera
      // del catálogo, fecha que no es una fecha, o un id que no es un entero
      // que quepa en un INTEGER. (0 o negativos pasan: son un id que no existe
      // y la respuesta de siempre es `precio: null`.)
      const instante = new Date(fecha);
      const anio = instante.getUTCFullYear();
      if (
        !(TIPOS_COMBUSTIBLE as readonly string[]).includes(tipoCombustible) ||
        Number.isNaN(instante.getTime()) ||
        anio < 1900 ||
        anio > 2200
      ) {
        res.status(400).json({ error: "tipo_combustible o fecha inválidos" });
        return;
      }
      const fechaIso = instante.toISOString();
      const idDeQuery = (raw: unknown): number | null | "invalido" => {
        if (typeof raw !== "string" || raw === "") return null;
        const n = Number(raw);
        return Number.isInteger(n) && Math.abs(n) <= 2147483647 ? n : "invalido";
      };
      const combustibleId = idDeQuery(combustibleIdRaw);
      const grifoId = idDeQuery(grifoIdRaw);
      if (combustibleId === "invalido" || grifoId === "invalido") {
        res.status(400).json({ error: "combustible_id y grifo_id deben ser números enteros" });
        return;
      }
      if ((combustibleId === null) === (grifoId === null)) {
        res
          .status(400)
          .json({ error: "Mandá exactamente uno de combustible_id o grifo_id, nunca los dos" });
        return;
      }
      // El conductor también carga en el grifo de la empresa (Despacho grifo) y, como el grifero,
      // recibe el precio vigente para el vale. Solo el número: `soloParaFormulario` ya recorta
      // la ficha del precio.
      const precio = await withTenant(tenantId, (client) =>
        soloParaFormulario
          ? service.obtenerPrecioVigenteParaFormulario(
              client,
              tenantId,
              tipoCombustible,
              { combustibleId, grifoId },
              fechaIso
            )
          : service.obtenerPrecioVigente(
              client,
              tenantId,
              tipoCombustible,
              { combustibleId, grifoId },
              fechaIso
            )
      );
      // Para el formulario: solo el número, sin la ficha del precio (quién lo
      // cargó, cuándo, el historial).
      res.json({
        precio: soloParaFormulario && precio ? { precio_unitario: precio.precio_unitario } : precio,
      });
    } catch {
      res.status(500).json({ error: "Error al buscar el precio vigente" });
    }
  }

  async anularPrecio(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const precioId = Number(req.params.precioId);
      // Un id que no es un entero que quepa en un INTEGER es un 400, no el 500
      // del cast de Postgres (mismo criterio que /precios/vigente).
      if (!Number.isInteger(precioId) || precioId < 1 || precioId > 2147483647) {
        res.status(400).json({ error: "precioId debe ser un número entero válido" });
        return;
      }
      const { motivo } = req.validatedBody as AnularPrecioCombustibleInput;

      const resultado = await withTenant(tenantId, async (client) => {
        const anulado = await service.anularPrecio(
          client,
          tenantId,
          precioId,
          req.usuario!.id,
          motivo
        );
        if (anulado) return { estado: "anulada" as const, precio: anulado };

        const existente = await service.getPrecioPorId(client, tenantId, precioId);
        return existente ? { estado: "ya_anulada" as const } : { estado: "inexistente" as const };
      });

      if (resultado.estado === "inexistente") {
        res.status(404).json({ error: "Precio no encontrado" });
        return;
      }
      if (resultado.estado === "ya_anulada") {
        res.status(409).json({ error: "Este precio ya estaba anulado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.precio_anular",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { precioId, motivo },
        contexto: contextoAuditoriaModulo(req),
      });
      res.json(resultado.precio);
    } catch {
      res.status(500).json({ error: "Error al anular el precio" });
    }
  }

  // ── Recepciones (Fase C, ver migrations/0064) ─────────────────────────

  /** POST /recepciones -- registra cuánto ENTRÓ al tanque propio y a qué
   *  costo. Es lo único que escribe `combustible.costo_promedio` (el
   *  recálculo va adentro del service, en la misma transacción).
   *
   *  NO mueve el nivel del tanque: eso sigue siendo exclusivo de una
   *  lectura de varilla (migración 0059). Ver el encabezado de 0064 sobre
   *  por qué esa independencia es deliberada. */
  async crearRecepcion(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearRecepcionCombustibleInput;
      if (req.usuario!.rol === "encargado_urea" && data.producto !== "urea") {
        res
          .status(403)
          .json({ error: "El Encargado de Urea solo puede registrar entradas de Urea" });
        return;
      }
      // Repartir un excedente es una decisión con permiso propio: el Admin
      // elige quién (no nace para el grifero). Sin él, el 409 le avisa que
      // alguien con el permiso tiene que decidir.
      if (
        data.reparto_excedente &&
        !pestanaPermitida(
          { rol: req.usuario!.rol, permisosPestanas: req.usuario!.permisosPestanas },
          "combustible",
          "cisternas:decidir_excedente"
        )
      ) {
        res
          .status(403)
          .json({ error: "Tu perfil no tiene permiso para decidir el excedente de una recepción" });
        return;
      }
      const { fila, creado, excedenteAceptado } = await withTenant(tenantId, (client) =>
        service.crearRecepcion(client, tenantId, req.usuario!.id, data, alcanceDe(req), {
          gestionaCompras: pestanaPermitida(
            { rol: req.usuario!.rol, permisosPestanas: req.usuario!.permisosPestanas },
            "combustible",
            "cisternas:registrar_compra"
          ),
        })
      );

      // Reintento de un envío ya guardado (doble clic sobre el mismo
      // formulario) -- 200, no 201: no creó nada, y así el costo promedio
      // no se vuelve a tocar ni se duplica la auditoría.
      if (!creado) {
        res.status(200).json(fila ?? { error: "Esta recepción ya se había registrado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.recepcion_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          recepcionId: fila!.id,
          combustibleId: data.combustible_id,
          cantidad: data.cantidad,
          costoUnitario: data.costo_unitario,
          compraId: data.compra_id ?? null,
          // Quién decidió a dónde fue el excedente, y qué eligió (0110).
          repartoExcedente: data.reparto_excedente ?? null,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.recepcion_creada", {
        recepcionId: fila!.id,
        combustibleId: data.combustible_id,
        producto: data.producto,
      });
      // La recepción retroactiva (5ª auditoría) compara contra las lecturas
      // de VARILLA de un tanque -- la urea no tiene tanque ni varilla, así
      // que este control no le aplica (ver el conteo físico de urea, que es
      // su propio equivalente, aparte).
      if (data.producto !== "urea") {
        await this.procesarAlertaRecepcionRetroactiva(
          tenantId,
          data.combustible_id!,
          Number(fila!.id),
          new Date(fila!.recibido_en).toISOString()
        );
      }
      // Se aceptó un sobrestock a sabiendas (0102, modo flexible): la
      // recepción YA se guardó completa, esto solo avisa. Mismo contrato
      // "nunca lanza" que el resto de los procesar*.
      if (excedenteAceptado) {
        await this.procesarAlertaSobrestockRecepcion(
          tenantId,
          data.combustible_id!,
          Number(fila!.id),
          excedenteAceptado
        );
        // Las líneas que mandan una tanqueta a una unidad llevan su vale (0140).
        await this.procesarAlertasValesDeTanqueta(
          tenantId,
          (data.reparto_excedente ?? []).flatMap((l) =>
            l.tanqueta_equipo_id !== undefined && l.serie_talonario && l.n_vale
              ? [{ serie: l.serie_talonario, n: l.n_vale }]
              : []
          )
        );
      }
      // Una entrada de urea sube el stock: es el único momento en que puede
      // pasar el techo del depósito, y también el único en que el stock bajo
      // se puede haber resuelto (0117).
      if (data.producto === "urea") {
        await this.procesarAlertasRecepcionUrea(
          tenantId,
          Number(fila!.id),
          new Date(fila!.recibido_en).toISOString(),
          Number(fila!.cantidad)
        );
      }
      res.status(201).json(fila);
      if (data.producto === "urea") {
        await this.procesarConteosUreaAlterados(
          tenantId,
          new Date(fila!.recibido_en).toISOString(),
          {
            tipo: "entrada",
            id: Number(fila!.id),
            fecha: new Date(fila!.recibido_en).toISOString(),
            descripcion: `la entrada #${fila!.id}`,
          }
        );
      }
    } catch (err) {
      // 409, no 400: el combustible YA entró y hay un tanque en modo
      // 'flexible' -- no es un dato mal formado, es una decisión pendiente
      // (0102). El `detalle` es lo que la pantalla necesita para el modal.
      if (err instanceof RecepcionExcedeCapacidadError) {
        res.status(409).json({ error: err.message, requiereDecision: true, detalle: err.detalle });
        return;
      }
      // Errores de negocio tipados, con su propio status -- ver el comentario
      // en el catch de crearDespacho.
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (
        err instanceof Error &&
        (err.message.includes("no existe en este tenant") ||
          err.message.includes("exige factura o guía") ||
          err.message.includes("no tiene ninguna lectura vigente") ||
          err.message.includes("supera la capacidad del tanque") ||
          // Reparto del excedente (0110).
          err.message.includes("el reparto del excedente") ||
          err.message.includes("no hay excedente que repartir") ||
          // Grifo del rol equivocado (migrations/0065).
          err.message.includes("no está marcado como") ||
          // Precintos de la recepción (0095).
          err.message.includes("usa precintos") ||
          err.message.includes("no es de este tanque") ||
          err.message.includes("está dado de baja") ||
          err.message.includes("vino dos veces") ||
          err.message.includes("se colocó después"))
      ) {
        // Todos son datos que se contradicen a sí mismos o a la
        // configuración del tanque que el propio request referenció -- 400,
        // corregible en el momento (punto 5 del documento de diseño).
        res.status(400).json({ error: err.message });
        return;
      }
      if (err instanceof Error && err.message.includes("ya se usó")) {
        // 409, como el vale duplicado: no está mal formado, es un precinto
        // que ya se colocó alguna vez.
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al registrar la recepción" });
    }
  }

  /** Lo que tiene que pasar después de una ENTRADA de urea (0117). Mismo
   *  contrato "nunca lanza" que el resto de los procesar*: la recepción ya se
   *  guardó y se respondió.
   *
   *  Dos cosas, y las dos son del depósito, no de esta entrada en particular:
   *
   *    1. Si el stock proyectado pasó el techo, alerta `urea_stock_excedido`
   *       anclada a esta recepción. Es un HALLAZGO: se congela si nadie lo
   *       explica, porque "esta compra dejó el depósito por encima del
   *       techo" sigue siendo cierto aunque el stock baje mañana.
   *    2. Si el stock volvió a estar sobre el mínimo, cierra la alerta de
   *       stock bajo que estuviera abierta. Eso lo hace `evaluarUreaStockBajo`
   *       solo, por eso se lo llama acá aunque no vayamos a crear nada con
   *       su resultado: una entrada es exactamente el evento que resuelve
   *       ese estado, y sin esta llamada el aviso de "queda poca urea"
   *       quedaría abierto para siempre después de la compra que lo arregló. */
  private async procesarAlertasRecepcionUrea(
    tenantId: string,
    recepcionId: number,
    recibidoEn: string,
    litrosQueEntran: number
  ) {
    try {
      const { excedido, admins, proveedor } = await withTenant(tenantId, async (client) => {
        await service.evaluarUreaStockBajo(client, tenantId, recibidoEn);

        const excedido = await service.evaluarUreaStockExcedido(
          client,
          tenantId,
          recibidoEn,
          litrosQueEntran
        );
        if (!excedido) {
          return {
            excedido: null,
            admins: [] as { email: string; nombre: string }[],
            proveedor: null as string | null,
          };
        }
        await service.crearAlertas(client, tenantId, [
          {
            tipo: "urea_stock_excedido",
            recepcionId,
            producto: "urea",
            detalle: { ...excedido } as Record<string, unknown>,
          },
        ]);
        const recepcion = await service.getRecepcionPorId(client, tenantId, recepcionId);
        return {
          excedido,
          admins: await service.findDestinatariosAlertasCombustible(client, tenantId, null),
          proveedor: (recepcion?.grifo_nombre as string | undefined) ?? null,
        };
      });

      if (excedido) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo: "urea_stock_excedido",
          producto: "urea",
          recepcionId,
        });
        if (admins.length > 0) {
          await enviarCorreoUreaStockExcedido(admins, { ...excedido, proveedor });
        }
      }
    } catch (err) {
      logger.warn(
        { err, tenantId, recepcionId },
        "No se pudieron procesar las alertas de stock de la entrada de urea"
      );
    }
  }

  /** Un movimiento del almacén de urea (vale, entrada o su anulación) con
   *  fecha anterior a un conteo ya hecho cambia lo que los papeles explican a
   *  esa fecha (0132). Re-evalúa esos conteos: la alerta de descuadre pasa a
   *  decir el número de hoy (el original queda adentro) y queda un hallazgo
   *  `urea_conteo_alterado` -- una entrada retroactiva no puede tapar un
   *  faltante ya contado en silencio. Best-effort: corre después del commit
   *  del movimiento y nunca lo tumba. */
  private async procesarConteosUreaAlterados(
    tenantId: string,
    desde: string,
    causa: { tipo: string; id: number; fecha: string; descripcion: string }
  ) {
    try {
      const { creadas, alterados, admins } = await withTenant(tenantId, async (client) => {
        // Esperar poco el candado de los conteos: si otro movimiento lo tiene
        // trabado, mejor un log que una cola que nunca termina.
        await client.query("SET LOCAL lock_timeout = '10s'");
        const r = await service.reevaluarConteosUrea(client, tenantId, desde, causa);
        return {
          ...r,
          admins:
            r.alterados.length > 0
              ? await service.findDestinatariosAlertasCombustible(client, tenantId, null)
              : [],
        };
      });
      for (const tipo of new Set(creadas.map((a) => a.tipo))) {
        await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
          tipo,
          producto: "urea",
        });
      }
      // Un solo correo por movimiento, con todos los conteos que cambió.
      if (admins.length > 0 && alterados.length > 0) {
        await enviarCorreoUreaConteoAlterado(admins, {
          conteos: alterados,
          causa: causa.descripcion,
        });
      }
    } catch (err) {
      logger.warn(
        { err, tenantId, causa },
        "No se pudieron re-evaluar los conteos de urea afectados por un movimiento"
      );
    }
  }

  /** Mismo contrato best-effort que el resto de los procesar*: la recepción
   *  ya se guardó con su reparto, esto solo avisa (0102/0110). */
  private async procesarAlertaSobrestockRecepcion(
    tenantId: string,
    combustibleId: number,
    recepcionId: number,
    excedente: ExcedenteRepartido
  ) {
    try {
      const admins = await withTenant(tenantId, async (client) => {
        await service.crearAlertas(client, tenantId, [
          {
            tipo: "sobrestock_recepcion",
            recepcionId,
            combustibleId,
            detalle: { ...excedente.detalle, reparto: excedente.reparto },
          },
        ]);
        return service.destinatariosDeAlertasDeTanque(client, tenantId, combustibleId);
      });
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "sobrestock_recepcion",
        recepcionId,
      });
      await enviarCorreoSobrestockRecepcion(admins, {
        ...excedente.detalle,
        reparto: excedente.reparto,
      });
    } catch (err) {
      logger.warn({ err, tenantId, combustibleId }, "No se pudo procesar la alerta de sobrestock");
    }
  }

  /** PATCH /recepciones/:recepcionId/validar -- el segundo testigo de la
   *  entrega (5ª auditoría, migración 0088).
   *
   *  Quien valida escribe la cantidad que dice la GUÍA, no confirma la que
   *  cargó el que recibió: la pantalla no se la muestra hasta después de
   *  guardar. Si no coinciden, queda la alerta con los dos números.
   *
   *  404 si no existe, 409 si ya estaba validada o anulada -- mismo criterio
   *  que las anulaciones, para no pisar quién validó primero y con qué. */
  async validarRecepcion(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const recepcionId = Number(req.params.recepcionId);
      const { cantidad_documento } = req.validatedBody as ValidarRecepcionCombustibleInput;

      const resultado = await withTenant(tenantId, async (client) => {
        const validada = await service.validarRecepcion(
          client,
          tenantId,
          recepcionId,
          req.usuario!.id,
          cantidad_documento
        );
        if (validada) return { estado: "validada" as const, ...validada };
        const existente = await service.getRecepcionPorId(client, tenantId, recepcionId);
        return existente ? { estado: "no_aplicable" as const } : { estado: "inexistente" as const };
      });

      if (resultado.estado === "inexistente") {
        res.status(404).json({ error: "Recepción no encontrada" });
        return;
      }
      if (resultado.estado === "no_aplicable") {
        res.status(409).json({ error: "Esta recepción ya estaba validada o fue anulada" });
        return;
      }

      await registrarAuditoria({
        // Acción propia cuando valida el MISMO que registró: no se bloquea
        // --una empresa chica puede tener una sola persona-- pero el auditor
        // tiene que poder encontrarlo sin leer validación por validación.
        accion: resultado.autovalidacion
          ? "combustible.recepcion_autovalidada"
          : "combustible.recepcion_validar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          recepcionId,
          cantidadDocumento: cantidad_documento,
          cantidadRegistrada: Number(resultado.recepcion.cantidad),
          coincide: resultado.discrepancia === null,
          autovalidacion: resultado.autovalidacion,
        },
        contexto: contextoAuditoriaModulo(req),
      });

      if (resultado.discrepancia) {
        await this.procesarAlertaRecepcionDiscrepante(
          tenantId,
          resultado.recepcion,
          resultado.discrepancia
        );
      }

      await publicarEventoTenant(tenantId, "combustible.recepcion_validada", { recepcionId });
      res.json({ recepcion: resultado.recepcion, discrepancia: resultado.discrepancia });
    } catch {
      res.status(500).json({ error: "Error al validar la recepción" });
    }
  }

  /** Mismo contrato best-effort que el resto de los procesar*. */
  private async procesarAlertaRecepcionDiscrepante(
    tenantId: string,
    recepcion: { id: number; combustible_id: number; cantidad: string },
    discrepancia: {
      cantidadRegistrada: number;
      cantidadDocumento: number;
      diferencia: number;
      sentido: string;
    }
  ) {
    try {
      const { admins, tanque } = await withTenant(tenantId, async (client) => {
        const tanque = await service.getById(client, tenantId, recepcion.combustible_id);
        await service.crearAlertas(client, tenantId, [
          {
            tipo: "recepcion_discrepante",
            recepcionId: recepcion.id,
            combustibleId: recepcion.combustible_id,
            detalle: {
              ...discrepancia,
              tanqueNombre: tanque?.tanque_nombre ?? "",
              unidad: tanque?.unidad ?? "",
            },
          },
        ]);
        return {
          admins: await service.destinatariosDeAlertasDeTanque(
            client,
            tenantId,
            recepcion.combustible_id
          ),
          tanque,
        };
      });
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "recepcion_discrepante",
        recepcionId: recepcion.id,
      });
      await enviarCorreoRecepcionDiscrepante(admins, {
        tanqueNombre: tanque?.tanque_nombre ?? "",
        unidad: tanque?.unidad ?? "",
        cantidadRegistrada: discrepancia.cantidadRegistrada,
        cantidadDocumento: discrepancia.cantidadDocumento,
        diferencia: discrepancia.diferencia,
      });
    } catch (err) {
      logger.warn({ err, tenantId }, "No se pudo procesar la alerta de recepción discrepante");
    }
  }

  private async procesarAlertaRecepcionAnulada(
    tenantId: string,
    recepcion: { id: number; combustible_id: number; cantidad: string },
    motivo: string,
    req: Request
  ) {
    try {
      const { admins, tanque } = await withTenant(tenantId, async (client) => {
        const tanque = await service.getById(client, tenantId, recepcion.combustible_id);
        await service.crearAlertas(client, tenantId, [
          {
            tipo: "recepcion_anulada",
            recepcionId: recepcion.id,
            combustibleId: recepcion.combustible_id,
            detalle: {
              motivo,
              cantidad: Number(recepcion.cantidad),
              tanqueNombre: tanque?.tanque_nombre ?? "",
              unidad: tanque?.unidad ?? "",
            },
          },
        ]);
        // La recepción anulada ya no espera validación: el hecho que esa
        // alerta reportaba dejó de existir.
        await service.resolverRecepcionSinValidarSiExiste(client, tenantId, recepcion.id);
        return {
          admins: await service.destinatariosDeAlertasDeTanque(
            client,
            tenantId,
            recepcion.combustible_id
          ),
          tanque,
        };
      });
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "recepcion_anulada",
        recepcionId: recepcion.id,
      });
      await enviarCorreoRecepcionAnulada(admins, {
        tanqueNombre: tanque?.tanque_nombre ?? "",
        unidad: tanque?.unidad ?? "",
        cantidad: Number(recepcion.cantidad),
        motivo,
        quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un usuario",
      });
    } catch (err) {
      logger.warn({ err, tenantId }, "No se pudo procesar la alerta de recepción anulada");
    }
  }

  private async procesarAlertaRecepcionRetroactiva(
    tenantId: string,
    combustibleId: number,
    recepcionId: number,
    recibidoEn: string
  ) {
    try {
      const { retro, admins, tanque } = await withTenant(tenantId, async (client) => {
        const retro = await service.evaluarRecepcionRetroactiva(
          client,
          tenantId,
          combustibleId,
          recepcionId,
          recibidoEn
        );
        if (!retro) {
          return { retro, admins: [] as { email: string; nombre: string }[], tanque: null };
        }
        const tanque = await service.getById(client, tenantId, combustibleId);
        await service.crearAlertas(client, tenantId, [
          {
            tipo: "recepcion_retroactiva",
            recepcionId,
            combustibleId,
            detalle: { ...retro, tanqueNombre: tanque?.tanque_nombre ?? "" },
          },
        ]);
        return {
          retro,
          admins: await service.destinatariosDeAlertasDeTanque(client, tenantId, combustibleId),
          tanque,
        };
      });
      if (!retro) return;
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "recepcion_retroactiva",
        recepcionId,
      });
      await enviarCorreoRecepcionRetroactiva(admins, {
        tanqueNombre: tanque?.tanque_nombre ?? "",
        recibidoEn,
        diasDeAtraso: retro.diasDeAtraso,
        diasTolerados: retro.diasTolerados,
      });
    } catch (err) {
      logger.warn({ err, tenantId }, "No se pudo procesar la alerta de recepción retroactiva");
    }
  }

  /** GET /recepciones -- historial paginado, con filtro opcional por tanque
   *  y por período. Incluye las anuladas (marcadas): son evidencia, no
   *  ruido. */
  async listarRecepciones(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const combustibleIdRaw = req.query.combustible_id;
      const combustibleId =
        typeof combustibleIdRaw === "string" && combustibleIdRaw.trim() !== ""
          ? Number(combustibleIdRaw)
          : undefined;

      const producto =
        req.query.producto === "urea" || req.query.producto === "combustible"
          ? req.query.producto
          : undefined;
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;

      const filas = await withTenant(tenantId, (client) =>
        service.listarRecepciones(
          client,
          tenantId,
          { combustibleId, producto, desde, hasta },
          paginacion,
          alcanceDe(req)
        )
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ error: "Error al listar recepciones" });
    }
  }

  /** PATCH /recepciones/:recepcionId/anular -- mismo mecanismo exacto que
   *  anularLectura/anularPrecio (404 vs 409), con una diferencia: acá el
   *  costo promedio del tanque se recalcula sin la fila anulada, así que la
   *  respuesta devuelve también el tanque con su promedio ya actualizado. */
  async anularRecepcion(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const recepcionId = Number(req.params.recepcionId);
      const { motivo } = req.validatedBody as AnularRecepcionCombustibleInput;

      const resultado = await withTenant(tenantId, async (client) => {
        // Un excedente suyo ya se despachó con vale (0112): anularla dejaría
        // ese vale apuntando a una entrega que "no existió". Primero el vale.
        if ((await service.contarDespachosDeExcedente(client, tenantId, recepcionId)) > 0) {
          return { estado: "con_despachos" as const };
        }
        // Su excedente ya salió de la tanqueta (cargas, o un retorno al pozo o a
        // otra tanqueta): anularla dejaría la tanqueta en negativo y, con un
        // retorno al pozo, combustible en el tanque sin compra que lo respalde.
        const sinSaldo = await tanquetas.tanquetasSinSaldoParaAnular(client, tenantId, recepcionId);
        if (sinSaldo.length > 0) return { estado: "excedente_salido" as const, sinSaldo };
        const anulada = await service.anularRecepcion(
          client,
          tenantId,
          recepcionId,
          req.usuario!.id,
          motivo
        );
        if (anulada) return { estado: "anulada" as const, ...anulada };

        const existente = await service.getRecepcionPorId(client, tenantId, recepcionId);
        return existente ? { estado: "ya_anulada" as const } : { estado: "inexistente" as const };
      });

      if (resultado.estado === "inexistente") {
        res.status(404).json({ error: "Recepción no encontrada" });
        return;
      }
      if (resultado.estado === "ya_anulada") {
        res.status(409).json({ error: "Esta recepción ya estaba anulada" });
        return;
      }
      if (resultado.estado === "excedente_salido") {
        const detalle = resultado.sinSaldo
          .map((t) => `${t.codigo} (le quedan ${t.saldo} gal de los ${t.excedente} que recibió)`)
          .join(", ");
        res.status(409).json({
          error:
            `El excedente de esta recepción ya salió de la tanqueta ${detalle}: no se puede anular. ` +
            "Si salió en cargas, anula primero esas cargas; si volvió al pozo o pasó a otra tanqueta, no se puede deshacer.",
        });
        return;
      }
      if (resultado.estado === "con_despachos") {
        res.status(409).json({
          error:
            "Parte del excedente de esta recepción ya se despachó con vale: anulá primero ese despacho",
        });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.recepcion_anular",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { recepcionId, motivo },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.recepcion_anulada", {
        recepcionId,
        producto: resultado.recepcion.producto,
      });
      // ANULAR UNA RECEPCIÓN NO AVISABA A NADIE, al revés que anular un vale.
      // Y es la maniobra más rentable de las dos: si la entrega sí ocurrió,
      // anularla deja ese combustible fuera de los papeles -- el tanque tiene
      // más de lo que el sistema cree y el sobrante sale sin que falte nada.
      await this.procesarAlertaRecepcionAnulada(tenantId, resultado.recepcion, motivo, req);
      res.json({ recepcion: resultado.recepcion, tanque: resultado.tanque });
      if (resultado.recepcion.producto === "urea") {
        const recibidoEn = new Date(resultado.recepcion.recibido_en).toISOString();
        await this.procesarConteosUreaAlterados(tenantId, recibidoEn, {
          tipo: "entrada_anulada",
          id: recepcionId,
          fecha: recibidoEn,
          descripcion: `la anulación de la entrada #${recepcionId}`,
        });
      }
    } catch {
      res.status(500).json({ error: "Error al anular la recepción" });
    }
  }

  /** GET /urea/proveedores (0119) -- los proveedores activos marcados para
   *  urea, para los desplegables de los tres formularios de urea.
   *
   *  Existe porque el listado completo (`GET /grifos`) es la pantalla de
   *  administración de proveedores y pide "tanques:proveedores", que ni el
   *  encargado de urea ni el conductor tienen: para ellos el desplegable salía
   *  vacío SIEMPRE, aunque hubiera proveedores marcados. Mismo patrón que
   *  `/config/formulario-despacho` (0113): lo justo para llenar un formulario,
   *  a quien llena el formulario. */
  async listarProveedoresUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      // 0133: ?uso=interno (planta) | externo (ruta); sin uso, cualquiera.
      const uso =
        req.query.uso === "interno" || req.query.uso === "externo" ? req.query.uso : undefined;
      const filas = await withTenant(tenantId, (client) =>
        service.listarProveedoresUrea(client, tenantId, uso)
      );
      res.json(filas);
    } catch {
      res.status(500).json({ error: "Error al listar los proveedores de urea" });
    }
  }

  // ── Precios de urea (migración 0121) ──────────────────────────────────

  /** GET /urea/precios -- el catálogo con su historia. Lo lee cualquiera con
   *  algo de Urea: los formularios de compra y de entrada autocompletan el
   *  precio desde acá. */
  async listarPreciosUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const filas = await withTenant(tenantId, (client) =>
        service.listarPreciosUrea(client, tenantId)
      );
      res.json(filas);
    } catch {
      res.status(500).json({ error: "Error al listar los precios de urea" });
    }
  }

  async crearPrecioUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearPrecioUreaInput;
      const fila = await withTenant(tenantId, (client) =>
        service.crearPrecioUrea(client, tenantId, req.usuario!.id, data)
      );
      // El precio de catálogo es la referencia contra la que se compara cada
      // boleta (0121): moverlo es mover el control, así que queda quién y qué.
      await registrarAuditoria({
        accion: "combustible.urea_precio_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          precioId: fila.id,
          grifoId: data.grifo_id,
          presentacion: data.presentacion,
          precioPorBulto: data.precio_por_bulto,
          vigenteDesde: fila.vigente_desde,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.urea_precios_cambiaron", {
        precioId: fila.id,
      });
      res.status(201).json(fila);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (
        err instanceof Error &&
        (err.message.includes("no está marcado como") ||
          err.message.includes("no existe en este tenant"))
      ) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al registrar el precio de urea" });
    }
  }

  async anularPrecioUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.precioUreaId);
      const { motivo } = req.validatedBody as AnularPrecioCombustibleInput;
      const resultado = await withTenant(tenantId, async (client) => {
        const anulado = await service.anularPrecioUrea(
          client,
          tenantId,
          id,
          req.usuario!.id,
          motivo
        );
        if (anulado) return { estado: "anulado" as const, fila: anulado };
        return (await service.existePrecioUrea(client, tenantId, id))
          ? { estado: "ya_anulado" as const }
          : { estado: "inexistente" as const };
      });
      if (resultado.estado === "inexistente") {
        res.status(404).json({ error: "Precio no encontrado" });
        return;
      }
      if (resultado.estado === "ya_anulado") {
        res.status(409).json({ error: "Este precio ya estaba anulado" });
        return;
      }
      await registrarAuditoria({
        accion: "combustible.urea_precio_anular",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { precioId: id, motivo },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.urea_precios_cambiaron", {
        precioId: id,
      });
      res.json(resultado.fila);
    } catch {
      res.status(500).json({ error: "Error al anular el precio de urea" });
    }
  }

  /** GET /urea/compras?desde=&hasta= -- el historial de compras de urea en
   *  ruta (0120), con sus renglones y si tienen foto. El equivalente del
   *  "Historial de compras externas" de combustible: desde acá se ve, se
   *  reemplaza (con motivo) o se anula cada compra. Sin fechas, las últimas
   *  100, mismo criterio que aquel. */
  async listarComprasUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const { desde, hasta } = req.validatedQuery as PeriodoHistorialCombustibleQuery;
      const filas = await withTenant(tenantId, (client) =>
        service.listarComprasUrea(client, tenantId, {
          desde,
          hasta,
          // El conductor solo ve las compras que él registró.
          soloUsuarioId: soloSuyas(req),
        })
      );
      res.json(filas);
    } catch {
      res.status(500).json({ error: "Error al listar las compras de urea" });
    }
  }

  /** GET /urea/hallazgos -- la franja del panel (entrega 4): lo de urea que
   *  sigue abierto. Solo lectura; el cierre con motivo vive en Alertas. */
  async listarHallazgosUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const r = await withTenant(tenantId, (client) =>
        service.listarHallazgosUrea(client, tenantId)
      );
      res.json(r);
    } catch {
      res.status(500).json({ error: "Error al listar los hallazgos de urea" });
    }
  }

  /** GET /urea/sugerencia-umbrales (0117) -- los cuatro números sugeridos
   *  desde el historial. SOLO sugiere: no escribe nada en la config, igual
   *  que /config/sugerencia-topes. Aplicarlos es un PUT /config aparte, con
   *  su propia auditoría y su motivo si afloja algo. */
  async sugerirUmbralesUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const sugerencia = await withTenant(tenantId, (client) =>
        service.sugerirUmbralesUrea(client, tenantId)
      );
      res.json(sugerencia);
    } catch {
      res.status(500).json({ error: "Error al calcular los umbrales sugeridos de urea" });
    }
  }

  // ── Catálogo de presentaciones de urea (migración 0116) ───────────────

  /** GET /urea/presentaciones -- las de esta empresa, activas e inactivas.
   *  Lo consumen los tres formularios de carga (que filtran las activas) y
   *  la pantalla de configuración. */
  async listarPresentacionesUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const filas = await withTenant(tenantId, (client) =>
        service.listarPresentacionesUrea(client, tenantId)
      );
      res.json(filas);
    } catch {
      res.status(500).json({ error: "Error al listar las presentaciones de urea" });
    }
  }

  async crearPresentacionUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearPresentacionUreaInput;

      const fila = await withTenant(tenantId, (client) =>
        service.crearPresentacionUrea(client, tenantId, req.usuario!.id, data)
      );

      await registrarAuditoria({
        accion: "combustible.urea_presentacion_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { presentacionId: fila.id, codigo: data.codigo, litros: data.litros },
        contexto: contextoAuditoriaModulo(req),
      });
      // Mismo criterio que el resto del módulo: el evento se publica igual,
      // lo escuche alguien o no. Hoy el panel recarga el catálogo al abrirlo
      // y después de guardar; cuando alguna pantalla necesite enterarse sin
      // recargar, el evento ya está.
      await publicarEventoTenant(tenantId, "combustible.urea_presentaciones_cambiaron", {
        presentacionId: fila.id,
      });
      res.status(201).json(fila);
    } catch (err) {
      if (err instanceof Error && err.message.includes("ya existe una presentación")) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al crear la presentación de urea" });
    }
  }

  /** POST /urea/presentaciones/:id/correccion/vista-previa -- lo que va a
   *  cambiar si se corrigen los litros del envase, sin escribir nada. Es lo
   *  que la persona confirma antes de aplicar (ver corregirLitrosEnvaseUrea). */
  async vistaPreviaCorreccionUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as CorregirLitrosUreaInput;
      const r = await withTenant(tenantId, (client) =>
        service.corregirLitrosEnvaseUrea(client, tenantId, req.usuario!.id, id, data, false)
      );
      if (!r) {
        res.status(404).json({ error: "Presentación no encontrada" });
        return;
      }
      res.json(r.resumen);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      logger.error({ err }, "No se pudo calcular la vista previa de la corrección de urea");
      res.status(500).json({ error: "Error al calcular la corrección" });
    }
  }

  /** POST /urea/presentaciones/:id/correccion -- corrige los litros del
   *  envase en todo su historial. Bitácora con el resumen, hallazgo para
   *  gerencia y correo al momento: reescribir el historial de un envase nunca
   *  es silencioso. */
  async corregirLitrosUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as CorregirLitrosUreaInput;
      const r = await withTenant(tenantId, (client) =>
        service.corregirLitrosEnvaseUrea(client, tenantId, req.usuario!.id, id, data, true)
      );
      if (!r) {
        res.status(404).json({ error: "Presentación no encontrada" });
        return;
      }
      if (!r.aplicada) throw new Error("la corrección no se aplicó");

      await registrarAuditoria({
        accion: "combustible.urea_litros_corregidos",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          presentacionId: id,
          correccionId: r.correccionId,
          motivo: r.motivo,
          resumen: r.resumen,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.urea_presentaciones_cambiaron", {
        presentacionId: id,
      });
      await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
        tipo: "urea_litros_corregidos",
        producto: "urea",
        correccionId: r.correccionId,
      });

      // El correo no puede tumbar una corrección ya guardada: best-effort,
      // pero con log visible.
      try {
        const destinatarios = await withTenant(tenantId, (client) =>
          service.findDestinatariosAlertasCombustible(client, tenantId, null)
        );
        await enviarCorreoUreaLitrosCorregidos(destinatarios, {
          quien: req.usuario!.nombre ?? req.usuario!.email ?? "Un usuario",
          envase: r.resumen.envase.nombre,
          litrosRegistrados: r.resumen.litrosRegistrados,
          litrosDespues: r.resumen.litrosDespues,
          stockAntesL: r.resumen.stockAlmacenL.antes,
          stockDespuesL: r.resumen.stockAlmacenL.despues,
          filas: r.resumen.filas,
          motivo: r.motivo,
        });
        if (r.stockBajo) {
          await enviarCorreoUreaStockBajo(destinatarios, {
            ...r.stockBajo,
            composicion: await withTenant(tenantId, (client) =>
              service.composicionStockUrea(client, tenantId)
            ),
          });
        }
      } catch (err) {
        logger.warn(
          { err, tenantId, correccionId: r.correccionId },
          "No se pudo enviar el correo de la corrección de litros de urea"
        );
      }

      res.status(201).json({ correccionId: r.correccionId, resumen: r.resumen });
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      logger.error({ err }, "No se pudo corregir los litros del envase de urea");
      res.status(500).json({ error: "Error al corregir los litros del envase" });
    }
  }

  /** GET /urea/correcciones -- el historial de correcciones de litros. */
  async listarCorreccionesUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const filas = await withTenant(tenantId, (client) =>
        service.listarCorreccionesUrea(client, tenantId)
      );
      res.json(filas);
    } catch {
      res.status(500).json({ error: "Error al listar las correcciones de urea" });
    }
  }

  /** PUT /urea/presentaciones/:id -- cambiar los litros de un envase NO
   *  reinterpreta el historial (cada movimiento guardó su factor), pero sí
   *  cambia lo que van a declarar los movimientos nuevos. Por eso el motivo
   *  es obligatorio y el cambio de factor va a la bitácora con los dos
   *  valores y cuántos movimientos ya usan esa presentación: es lo único
   *  que distingue "corregimos el envase" de "alguien movió el número
   *  justo antes del conteo". */
  async actualizarPresentacionUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = idPresentacionUrea(req.params.id);
      if (id === null) {
        res.status(400).json({ error: "El id del envase no es válido" });
        return;
      }
      const data = req.validatedBody as ActualizarPresentacionUreaInput;

      const resultado = await withTenant(tenantId, (client) =>
        service.actualizarPresentacionUrea(client, tenantId, id, req.usuario!.id, data)
      );
      if (!resultado) {
        res.status(404).json({ error: "Presentación no encontrada" });
        return;
      }

      await registrarAuditoria({
        // Acción propia cuando cambia el FACTOR, igual que
        // `combustible.config_vigilancia_reducida` se separa de un cambio de
        // config cualquiera: buscar después "quién cambió los litros de la
        // caja" no debería obligar a leer todas las ediciones del catálogo.
        accion: resultado.cambioDeFactor
          ? "combustible.urea_presentacion_factor_cambiado"
          : "combustible.urea_presentacion_actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          presentacionId: id,
          motivo: data.motivo,
          ...(resultado.cambioDeFactor
            ? {
                litrosDe: resultado.cambioDeFactor.de,
                litrosA: resultado.cambioDeFactor.a,
                movimientosConElFactorViejo: resultado.cambioDeFactor.movimientos,
              }
            : {}),
          ...(resultado.seDesactivo ? { desactivada: true } : {}),
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.urea_presentaciones_cambiaron", {
        presentacionId: id,
      });
      res.json(resultado.fila);
    } catch (err) {
      // 409: litros de un envase con historial, o desactivar con stock.
      // 400: falta el motivo. Ver actualizarPresentacionUrea.
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al actualizar la presentación de urea" });
    }
  }

  /** DELETE /urea/presentaciones/:id -- elimina un envase que nunca se usó.
   *  Con uso, principal o sin motivo se rechaza (409/400) y se da de baja con
   *  el PUT. La fila desaparece, así que la bitácora guarda su foto. */
  async eliminarPresentacionUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = idPresentacionUrea(req.params.id);
      if (id === null) {
        res.status(400).json({ error: "El id del envase no es válido" });
        return;
      }
      const data = req.validatedBody as EliminarPresentacionUreaInput;

      const eliminado = await withTenant(tenantId, (client) =>
        service.eliminarPresentacionUrea(client, tenantId, id)
      );
      if (!eliminado) {
        res.status(404).json({ error: "Presentación no encontrada" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.urea_presentacion_eliminar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          presentacionId: eliminado.id,
          codigo: eliminado.codigo,
          nombre: eliminado.nombre,
          litros: eliminado.litros,
          motivo: data.motivo,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.urea_presentaciones_cambiaron", {
        presentacionId: eliminado.id,
      });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al eliminar el envase de urea" });
    }
  }

  // ── Conteo físico de urea (migración 0092) ────────────────────────────

  /** POST /urea/conteos -- el reemplazo de la varilla para la urea. Cada
   *  conteo dispara el chequeo de descuadre contra el stock teórico (ver
   *  evaluarUreaDescuadreConteo), mismo patrón que registrarLectura con el
   *  tanque de combustible. */
  async crearConteoUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearConteoUreaInput;

      const { fila, creado } = await withTenant(tenantId, (client) =>
        service.crearConteoUrea(client, tenantId, req.usuario!.id, data)
      );

      if (!creado) {
        res.status(200).json(fila ?? { error: "Este conteo ya se había registrado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.urea_conteo_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { conteoId: fila!.id, cantidadLitros: fila!.cantidad_litros },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.urea_conteo_creado", {
        conteoId: fila!.id,
      });

      // Best-effort, mismo contrato "nunca lanza" que el resto del módulo:
      // el conteo ya se guardó y se respondió, un fallo acá no lo revierte.
      try {
        const { descuadre, recargado, admins } = await withTenant(tenantId, async (client) => {
          const conteoId = Number(fila!.id);
          const contadoL = Number(fila!.cantidad_litros);
          const contadoEn = new Date(fila!.contado_en).toISOString();
          // Envase por envase, solo lo contado (0132).
          const descuadre = await service.evaluarUreaDescuadreConteo(client, tenantId, conteoId);
          // 0118: corre SIEMPRE, también cuando el conteo nuevo cuadra -- es
          // justamente el caso que importa. Antes este bloque cortaba con un
          // `return` si no había descuadre; un conteo que cuadra después de
          // anular uno que no cuadraba se habría ido sin dejar rastro.
          const recargado = await service.evaluarUreaConteoRecargado(client, tenantId, {
            id: conteoId,
            contadoL,
            contadoEn,
          });
          const nuevas = [
            ...(descuadre
              ? [
                  {
                    tipo: "urea_descuadre_conteo" as const,
                    producto: "urea" as const,
                    ureaConteoId: conteoId,
                    detalle: { ...descuadre } as Record<string, unknown>,
                  },
                ]
              : []),
            ...(recargado
              ? [
                  {
                    tipo: "urea_conteo_recargado" as const,
                    producto: "urea" as const,
                    ureaConteoId: conteoId,
                    detalle: { ...recargado } as Record<string, unknown>,
                  },
                ]
              : []),
          ];
          if (nuevas.length === 0) {
            return {
              descuadre: null,
              recargado: null,
              admins: [] as { email: string; nombre: string }[],
            };
          }
          const creadas = await service.crearAlertas(client, tenantId, nuevas);
          return {
            descuadre,
            recargado,
            admins: await service.findDestinatariosAlertasCombustible(
              client,
              tenantId,
              grifoDeAlertas(creadas)
            ),
          };
        });
        if (descuadre) {
          await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
            tipo: "urea_descuadre_conteo",
          });
          // 0117: también estaba en "queda para una entrega posterior". Es el
          // equivalente del descuadre de inventario del tanque, que sí
          // avisaba por correo desde 0074 -- el mismo hecho no puede avisar
          // en un producto y callarse en el otro.
          if (admins.length > 0) {
            await enviarCorreoUreaDescuadreConteo(admins, {
              contadoL: descuadre.contadoL,
              esperadoL: descuadre.esperadoL,
              descuadreL: descuadre.descuadreL,
            });
          }
        }
        if (recargado) {
          await publicarEventoTenant(tenantId, "combustible.alerta_creada", {
            tipo: "urea_conteo_recargado",
          });
          if (admins.length > 0) await enviarCorreoUreaConteoRecargado(admins, recargado);
        }
      } catch (err) {
        logger.warn({ err, tenantId }, "No se pudieron evaluar las alertas del conteo de urea");
      }

      res.status(201).json(fila);
    } catch (err) {
      // Una presentación inexistente o desactivada es un 400, no un 500 --
      // ver el comentario en el catch de crearDespacho.
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: "Error al registrar el conteo de urea" });
    }
  }

  async listarConteosUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const filas = await withTenant(tenantId, (client) =>
        service.listarConteosUrea(client, tenantId, paginacion)
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ error: "Error al listar los conteos de urea" });
    }
  }

  /** PATCH /urea/conteos/:id/anular -- mismo mecanismo de siempre: 404 si
   *  no existe, 409 si ya estaba anulado, motivo obligatorio. */
  async anularConteoUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const { motivo } = req.validatedBody as AnularConteoUreaInput;

      const resultado = await withTenant(tenantId, async (client) => {
        const anulado = await service.anularConteoUrea(
          client,
          tenantId,
          id,
          req.usuario!.id,
          motivo
        );
        if (anulado) return { estado: "anulada" as const, conteo: anulado };
        const existente = await service.getConteoUreaPorId(client, tenantId, id);
        return existente ? { estado: "ya_anulada" as const } : { estado: "inexistente" as const };
      });

      if (resultado.estado === "inexistente") {
        res.status(404).json({ error: "Conteo no encontrado" });
        return;
      }
      if (resultado.estado === "ya_anulada") {
        res.status(409).json({ error: "Este conteo ya estaba anulado" });
        return;
      }

      await registrarAuditoria({
        accion: "combustible.urea_conteo_anular",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { conteoId: id, motivo },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "combustible.urea_conteo_anulado", { conteoId: id });
      res.json(resultado.conteo);
    } catch {
      res.status(500).json({ error: "Error al anular el conteo de urea" });
    }
  }

  /** GET /urea/estado -- hace cuánto que nadie cuenta la urea, para el
   *  banner de la pestaña (mismo criterio que el tanque "operando ciego"
   *  de combustible, migración 0082). */
  async getEstadoUrea(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      // Las dos cosas en la misma conexión: la pantalla las muestra juntas
      // (el banner de "hace X días que nadie cuenta" arriba de la barra de
      // stock), así que partirlas en dos endpoints serían dos viajes para
      // pintar una sola fila.
      const { sinConteo, stock } = await withTenant(tenantId, async (client) => ({
        sinConteo: await service.evaluarUreaSinConteo(client, tenantId),
        stock: await service.getEstadoStockUrea(client, tenantId),
      }));
      res.json({ sinConteo: sinConteo ?? null, stock });
    } catch {
      res.status(500).json({ error: "Error al obtener el estado del conteo de urea" });
    }
  }
}
