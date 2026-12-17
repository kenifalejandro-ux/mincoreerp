import { z } from "zod";

import { grifoNoEditable } from "./sedes.schema";

/** Las cantidades de combustible admiten hasta 3 decimales (120.234): es la escala de las
 *  columnas (NUMERIC(…,3)). Un cuarto decimal se rechaza con un mensaje claro en vez de
 *  guardarse redondeado en silencio. */
const hastaTresDecimales = (n: number) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;
const MSG_TRES_DECIMALES = "Usa como máximo 3 decimales (por ejemplo 120.234)";

// ── Tanques / puntos de abastecimiento (Fase A, ver
// docs/architecture/control-de-combustible.md) ─────────────────────────────

export const TIPOS_COMBUSTIBLE = ["diesel_b5", "gasolina_90", "glp"] as const;
const UNIDADES_COMBUSTIBLE = ["gal", "L"] as const;
const TIPOS_PUNTO_COMBUSTIBLE = ["fijo", "cisterna", "surtidor"] as const;

// `nivel_actual` NO está acá a propósito: se gestiona exclusivamente por
// POST /lecturas (ver combustible.repository.ts, registrarLectura) para que
// el historial de combustible_lecturas nunca quede desincronizado del valor
// vigente -- mismo motivo por el que existe 0045_combustible_lecturas.sql.
// `totalizador_actual` tampoco: nace en 0 en esta fase, lo mueve la Fase B
// (despachos). `costo_promedio` TAMPOCO, y sigue sin estar: desde la Fase C
// lo calcula el motor de recepciones (migrations/0064), no se tipea a mano.
export const crearTanqueCombustibleSchema = z.object({
  codigo: z.string().trim().min(1).max(50),
  tanque_nombre: z.string().trim().min(1).max(100),
  tipo_combustible: z.enum(TIPOS_COMBUSTIBLE),
  unidad: z.enum(UNIDADES_COMBUSTIBLE),
  tipo_punto: z.enum(TIPOS_PUNTO_COMBUSTIBLE),
  ubicacion: z.string().trim().max(200).optional(),
  capacidad_total: z.number().positive().refine(hastaTresDecimales, MSG_TRES_DECIMALES),
  nivel_actual: z.number().nonnegative().refine(hastaTresDecimales, MSG_TRES_DECIMALES).default(0),
  nivel_minimo: z.number().nonnegative().refine(hastaTresDecimales, MSG_TRES_DECIMALES).default(0),
  moneda: z.string().trim().length(3).default("PEN"),
  // Configuración de Fase C (migrations/0064). Los defaults reproducen el
  // comportamiento anterior a esa migración -- un tanque creado sin tocar
  // estos campos se comporta igual que siempre.
  tolerancia_capacidad_pct: z.number().min(0).max(100).default(0),
  // Qué hacer cuando una recepción supera capacidad + tolerancia (migración
  // 0102). 'estricto' reproduce el comportamiento de siempre: rechaza. Ver
  // el encabezado de esa migración para el argumento completo.
  modo_excedente_recepcion: z.enum(["estricto", "flexible"]).default("estricto"),
  // Tope adicional (% de capacidad_total) dentro del cual el modo flexible
  // deja decidir. NULL = sin tope, cualquier excedente admite decisión.
  limite_excedente_pct: z.number().min(0).nullable().default(null),
  requiere_documento: z.boolean().default(true),
  // Los dos umbrales son NULLABLE desde 0075, y los tres valores dicen
  // cosas distintas: NULL = sin configurar (no alertar), 0 = estricto
  // (alertar por cualquier diferencia), N = tolerar hasta ese %. Antes el 0
  // significaba "sin configurar" y la tolerancia cero real no se podía
  // expresar -- ver el encabezado de 0075.
  umbral_diferencia_pct: z.number().min(0).max(100).nullable().default(null),
  umbral_descuadre_pct: z.number().min(0).max(100).nullable().default(null),
  // El acumulado del ciclo (migración 0076). Va aparte del de tramo porque
  // el error del contómetro de cada despacho se suma a lo largo del ciclo (el
  // de la varilla no: se cancela entre tramos seguidos).
  umbral_descuadre_ciclo_pct: z.number().min(0).max(100).nullable().default(null),
  // El acumulado de la ventana deslizante (0080): el único que no se
  // reinicia con una recepción, y por eso el que atrapa el robo de a poco.
  umbral_descuadre_ventana_pct: z.number().min(0).max(100).nullable().default(null),
  /** EL PISO FIJO DE CADA UMBRAL (migración 0101), en la unidad del tanque.
   *
   *  La tolerancia de un control es `piso + pct/100 × lo movido`. El piso
   *  cubre el error de la varilla --que no depende del movimiento ni del
   *  tamaño del tanque-- y el porcentaje cubre el de los medidores, que sí
   *  crece con el volumen que pasa por ellos.
   *
   *  El par es ATÓMICO y lo normaliza el service (`normalizarUmbrales`): o
   *  los dos son NULL (sin configurar, no alerta) o los dos son números.
   *  Mandar el pct sin el piso deja el piso en 0 = sin piso, que es el lado
   *  estricto. Sin `.max()`: un piso se mide en litros o galones, no tiene
   *  techo natural más allá del CHECK de no-negativo. */
  umbral_diferencia_piso: z.number().min(0).nullable().default(null),
  umbral_descuadre_piso: z.number().min(0).nullable().default(null),
  umbral_descuadre_ciclo_piso: z.number().min(0).nullable().default(null),
  umbral_descuadre_ventana_piso: z.number().min(0).nullable().default(null),
  /** Qué eligió la persona en el alta: "recomendado" | "personalizado" |
   *  "sin_vigilar". NO se guarda en la tabla -- los umbrales ya dicen cómo
   *  quedó configurado el tanque. Existe para la AUDITORÍA: distingue "eligió
   *  explícitamente no vigilar" de "guardó sin mirar", que era el caso por
   *  defecto y el problema que esta pantalla vino a cerrar.
   *
   *  Opcional en el schema y obligatorio en el formulario: la API no puede
   *  romper a un cliente viejo (la cola offline, un script) por un dato que
   *  solo sirve para el registro. */
  modo_vigilancia: z.enum(["recomendado", "personalizado", "sin_vigilar"]).optional(),
  // Totalizador acumulativo del surtidor (0094). Nace APAGADO: falta confirmar
  // con el cliente que sus surtidores lo tienen y que se anota en cada vale.
  usa_totalizador: z.boolean().default(false),
  totalizador_tolerancia: z.number().min(0).max(1000).default(1),
  // Precintos numerados (0095). Apagado por el mismo motivo que el
  // totalizador: el cliente que no los usa no tiene que ver ni un campo.
  usa_precintos: z.boolean().default(false),
  // El grifo interno donde está el tanque (0097). Opcional: con un solo grifo
  // en la empresa lo asigna la base; con más de uno el servicio lo exige.
  grifo_interno_id: z.number().int().positive().optional(),
});

export type CrearTanqueCombustibleInput = z.infer<typeof crearTanqueCombustibleSchema>;

// PUT reemplaza la fila entera (mismo criterio que actualizarRepuestoSchema):
// omitir un campo no significa "dejalo como está", así que ninguno tiene
// `.default()`. `nivel_actual` sigue sin estar acá -- editar el tanque no es
// el camino para corregir su nivel, eso participa de la cola offline
// (POST /lecturas) y de ese historial no se sale por acá.
export const actualizarTanqueCombustibleSchema = z.object({
  codigo: z.string().trim().min(1).max(50),
  tanque_nombre: z.string().trim().min(1).max(100),
  tipo_combustible: z.enum(TIPOS_COMBUSTIBLE),
  unidad: z.enum(UNIDADES_COMBUSTIBLE),
  tipo_punto: z.enum(TIPOS_PUNTO_COMBUSTIBLE),
  ubicacion: z.string().trim().max(200).optional(),
  capacidad_total: z.number().positive().refine(hastaTresDecimales, MSG_TRES_DECIMALES),
  nivel_minimo: z.number().nonnegative().refine(hastaTresDecimales, MSG_TRES_DECIMALES),
  moneda: z.string().trim().length(3),
  activo: z.boolean(),
  // Sin `.default()`, como el resto de este schema: PUT reemplaza la fila
  // entera, omitir un campo no significa "dejalo como está".
  tolerancia_capacidad_pct: z.number().min(0).max(100),
  modo_excedente_recepcion: z.enum(["estricto", "flexible"]),
  limite_excedente_pct: z.number().min(0).nullable(),
  requiere_documento: z.boolean(),
  umbral_diferencia_pct: z.number().min(0).max(100).nullable(),
  umbral_descuadre_pct: z.number().min(0).max(100).nullable(),
  umbral_descuadre_ciclo_pct: z.number().min(0).max(100).nullable(),
  umbral_descuadre_ventana_pct: z.number().min(0).max(100).nullable(),
  /** Los cuatro pisos (0101) van OPCIONALES, al revés que los porcentajes de
   *  acá arriba: omitirlos CONSERVA el valor actual. Mismo criterio que
   *  `usa_totalizador` y por el mismo motivo -- un cliente viejo que no
   *  conoce el campo (la cola offline, un script, el formulario hasta que se
   *  actualice) no puede bajar un piso a 0 sin querer y llenar de falsos
   *  positivos al tenant. Mandar `null` explícito SÍ apaga el umbral entero,
   *  y eso pide motivo como cualquier aflojamiento. */
  umbral_diferencia_piso: z.number().min(0).nullable().optional(),
  umbral_descuadre_piso: z.number().min(0).nullable().optional(),
  umbral_descuadre_ciclo_piso: z.number().min(0).nullable().optional(),
  umbral_descuadre_ventana_piso: z.number().min(0).nullable().optional(),
  /** Obligatorio SOLO si el cambio AFLOJA una vigilancia (subir un umbral,
   *  apagarlo poniéndolo en null, o dejar de exigir documento). No se puede
   *  validar acá porque depende de los valores actuales del tanque, que Zod
   *  no ve -- lo exige el service. Ver `evaluarAflojamiento`.
   *
   *  Motivo de que exista: hasta 0077, pasar el umbral de 1% a 90% -- que es
   *  APAGAR la detección de fraude -- quedaba en la auditoría igual que
   *  renombrar el tanque. */
  motivo_ajuste: z.string().trim().min(1).max(500).optional(),
  // OPCIONALES a propósito, al revés que el resto de este schema: omitirlos
  // conserva el valor actual. Un cliente viejo (la cola offline, un script) que
  // no los conoce no puede apagar el control sin querer.
  usa_totalizador: z.boolean().optional(),
  totalizador_tolerancia: z.number().min(0).max(1000).optional(),
  usa_precintos: z.boolean().optional(),
  // Cambiar de grifo NO es editar el tanque: tiene su propio endpoint, con
  // motivo y rastro (0097). Mandarlo acá es un error, no algo que se ignora.
  grifo_interno_id: grifoNoEditable,
});

export type ActualizarTanqueCombustibleInput = z.infer<typeof actualizarTanqueCombustibleSchema>;

/** Mismo valor y mismo motivo que MAX_FILAS_CARGA_MASIVA en
 *  repuestos.schema.ts -- pero los tanques son configuración (unos pocos
 *  por tenant, ver el comentario de `cuota` en modules/registry.ts), así
 *  que en la práctica nunca se va a acercar a este techo; existe para
 *  acotar el trabajo de un request, no porque se espere un uso real cerca
 *  del límite. */
export const MAX_FILAS_CARGA_MASIVA_TANQUES = 5000;

export const cargaMasivaTanquesCombustibleSchema = z
  .array(crearTanqueCombustibleSchema)
  .min(1, "La importación no puede estar vacía")
  .max(
    MAX_FILAS_CARGA_MASIVA_TANQUES,
    `No se pueden importar más de ${MAX_FILAS_CARGA_MASIVA_TANQUES} filas de una vez`
  );

export type CargaMasivaTanquesCombustibleInput = z.infer<
  typeof cargaMasivaTanquesCombustibleSchema
>;

// ── Lecturas (ya existía) ───────────────────────────────────────────────

/** La fecha en que ocurrió un hecho (un vale, una lectura, una recepción, un conteo): ni
 *  en el futuro ni de hace más de un año. Hacia el futuro, el margen de una hora cubre el
 *  reloj corrido del celular. Hacia el pasado, una fecha absurda (1900-01-01) ensucia el
 *  kardex, los períodos y todos los reportes; el vale sin señal tarda horas o días en
 *  llegar, no años. */
const MARGEN_FUTURO_MS = 60 * 60 * 1000;
export const MAXIMO_PASADO_MS = 366 * 24 * 60 * 60 * 1000;
const fechaDeUnHecho = (mensajeFuturo: string) =>
  z
    .string()
    .datetime()
    .refine((valor) => new Date(valor).getTime() <= Date.now() + MARGEN_FUTURO_MS, {
      message: mensajeFuturo,
    })
    .refine((valor) => new Date(valor).getTime() >= Date.now() - MAXIMO_PASADO_MS, {
      message: "La fecha no puede ser de hace más de un año",
    });

export const registrarLecturaCombustibleSchema = z.object({
  // Lo genera el dispositivo con crypto.randomUUID() al apretar "Registrar
  // lectura", online u offline (ver client/src/offline/). Opcional a
  // propósito: sin él, la creación se comporta igual que siempre. Con él,
  // un reintento del mismo envío no duplica (ver idempotentInsert.ts).
  cliente_uuid: z.string().uuid().optional(),
  combustible_id: z.number().int().positive(),
  nivel: z.number().nonnegative().refine(hastaTresDecimales, MSG_TRES_DECIMALES),
  // Cuándo se TOMÓ la lectura, no cuándo llegó al servidor -- decide si
  // actualiza nivel_actual (ver combustible.repository.ts). Opcional:
  // sin dato, el service usa now() (siempre "la más reciente" en ese caso).
  //
  // NO puede estar en el FUTURO (0078), por el mismo motivo que
  // `despachado_en` desde 0077 -- pero acá el daño es mayor: el nivel del
  // tanque ES la última lectura vigente, así que una varilla fechada 90 días
  // adelante se vuelve el nivel oficial y NINGUNA medición real posterior la
  // desplaza hasta que llegue esa fecha. La simulación de robo lo aceptó sin
  // una queja.
  //
  // Mismo margen de 1 hora que el despacho: los dispositivos de cancha vienen
  // con el reloj corrido y rechazar una medición real por dos minutos de
  // desfase es peor que el margen.
  leido_en: fechaDeUnHecho("La fecha de la lectura no puede estar en el futuro").optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  // El contador ACUMULATIVO del surtidor leído al medir (0096). Lo exige el
  // servicio si el tanque usa totalizador -- Zod no ve la fila del tanque.
  totalizador_lectura: z.number().nonnegative().optional(),
  // Lo que se leyó en CADA surtidor del tanque (0098). Lo exige el servicio
  // para los que tienen la casilla. `totalizador_lectura` sigue valiendo con un
  // solo surtidor: es lo que manda la app vieja del caché del celular.
  totalizadores: z
    .array(
      z.object({
        surtidor_id: z.number().int().positive(),
        valor: z.number().nonnegative(),
      })
    )
    .max(20)
    .optional(),
  // Lo que se VE en cada punto precintado al tomar la varilla (0095). Solo
  // si el tanque usa precintos; cuáles puntos son obligatorios lo decide el
  // servicio, que ve los puntos del tanque. `numero: null` = "no hay
  // precinto": el sello no está, que es un hallazgo y no un dato que falta.
  precintos: z
    .array(
      z.object({
        punto_id: z.number().int().positive(),
        numero: z.string().trim().min(1).max(40).nullable(),
      })
    )
    .max(20)
    .optional(),
});

export type RegistrarLecturaCombustibleInput = z.infer<typeof registrarLecturaCombustibleSchema>;

/** Anular una lectura mal cargada (ej. se tipeó 500 en vez de 19.000). La
 *  fila NUNCA se borra ni se edita -- ver migrations/0058 y el punto 3 de
 *  docs/architecture/control-de-combustible.md.
 *
 *  `motivo` es OBLIGATORIO, a diferencia del `motivo` opcional del panel de
 *  plataforma: es lo único que distingue "me equivoqué al tipear" de
 *  "estoy tapando un número que no me conviene". Sin él la válvula de
 *  escape no sirve como respaldo de nada. */
export const anularLecturaCombustibleSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la anulación es obligatorio").max(500),
});

export type AnularLecturaCombustibleInput = z.infer<typeof anularLecturaCombustibleSchema>;

// ── Despachos (Fase B, ver docs/architecture/control-de-combustible.md
// puntos 1, 2 y 5, y migrations/0062) ───────────────────────────────────

// 'excedente_recepcion' (0112): la salida del excedente de una cisterna a una unidad o a
// una tanqueta. No sale de ningún tanque.
//
// NO BORRAR NI RENOMBRAR: aunque el formulario «Registrar despacho» ya no lo ofrece, la
// pestaña Cisternas (CisternasConSaldo.tsx) lo manda cada vez que se reparte lo que queda en
// una cisterna, y las salidas guardadas sin señal en los celulares también lo traen. Lo
// protegen tests/combustible-cisternas-origen, combustible-despacho-excedente y
// combustible-cisterna. Si algún día se desacopla, primero se aceptan los dos nombres.
// 'tanqueta' (0114): la carga en ruta desde una tanqueta, que registra el
// conductor con el medidor de la unidad. No sale de ningún tanque.
// 'almacen' (0119): solo urea -- el reparto desde el depósito de la empresa,
// con talonario propio. Es el análogo de tanque_propio y es lo único que baja
// el stock de urea. La urea comprada en ruta es 'compra_externa', con el
// mismo significado que en combustible.
const ORIGENES_DESPACHO = [
  "tanque_propio",
  "compra_externa",
  "excedente_recepcion",
  "tanqueta",
  "almacen",
] as const;
// 'unidad_sin_alta' (0176): el grifero escribe la placa de una unidad que la oficina
// todavía no dio de alta, para no esperar. Solo el vale del tanque propio.
// 'otro' (0181): salida del tanque sin unidad ni tanqueta (galones sueltos al personal, etc.), con un texto libre.
const TIPOS_DESTINO_DESPACHO = [
  "equipo",
  "planta",
  "reserva_cubeta",
  "unidad_sin_alta",
  "otro",
] as const;

/** La placa tal como se guarda: mayúsculas, sin espacios ni guiones. "t8m-821 " y
 *  "T8M 821" son la misma unidad. */
export function normalizarPlaca(texto: string): string {
  return texto.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// Qué papel entrega el proveedor en la ruta (0109). Mismo vocabulario que
// `facturas.comprobante_tipo` de billing (0041), que ya usa 'boleta' y
// 'factura' -- no se inventa un enum paralelo para el mismo concepto.
// 'comprobante_pago' no entra: ese es un documento que EMITE el sistema,
// no uno que recibe el conductor en el grifo.
export const TIPOS_COMPROBANTE_COMPRA = ["boleta", "factura"] as const;

// ── Urea automotriz (migrations/0092) ────────────────────────────────────
// Discriminador nuevo, ortogonal a `tipo_combustible` -- Kenif fue
// explícito: la urea NO entra en ese enum (no es "otro combustible", es
// otro producto que comparte la misma tabla).
const PRODUCTOS_DESPACHO = ["combustible", "urea"] as const;

// ── Presentaciones de urea: SEMILLA, no fuente de verdad (0116) ──────────
//
// Hasta 0116 este mapa ERA la fuente de verdad del factor de conversión, y
// `presentacion` era un enum de tres valores fijos. Dejó de serlo: los
// litros por bulto viven en `combustible_urea_presentaciones`, una por
// empresa y editable desde la pantalla, porque la caja cambió de 16 a 20 L
// a los veinte días de arrancar y el próximo envase no debería costar una
// migración (ver docs/architecture/urea-industrial.md, decisión 3).
//
// Esto queda SOLO como semilla: lo usa el alta de un tenant nuevo
// (platform.service.ts) para crearle su catálogo inicial, igual que el seed
// de la migración. NADIE debe usarlo para calcular litros -- el factor sale
// del catálogo del tenant y se CONGELA en cada fila (combustible.service.ts,
// resolverFactorPresentacionUrea).
export const PRESENTACIONES_UREA_INICIALES = [
  { codigo: "bolsa", nombre: "Bolsa", litros: 4, esReferencia: false },
  { codigo: "caja", nombre: "Caja", litros: 16, esReferencia: true },
  { codigo: "balde", nombre: "Balde", litros: 20, esReferencia: false },
] as const;

/** Forma del código de presentación -- espejo exacto del CHECK
 *  `combustible_urea_presentaciones_codigo_check` de 0116. Que EXISTA en el
 *  catálogo del tenant y esté activa lo valida el service (necesita leer
 *  otra tabla, que es justo lo que Zod no puede hacer); esto solo ataja la
 *  forma, para dar un 400 legible antes de tocar la base. */
const codigoPresentacionUrea = z
  .string()
  .trim()
  .regex(/^[a-z0-9_]{2,20}$/, "El código de presentación va en minúsculas, sin espacios");

/** Reglas cruzadas que Zod no expresa "limpio" solo con tipos -- por eso
 *  van en `.superRefine()` en vez de intentar dos schemas con `.and()`/
 *  discriminated union por dos campos a la vez (origen Y tipo_destino son
 *  independientes entre sí). Espejo de los CHECK de la migración 0062:
 *  esta es la validación que da un 400 legible ANTES de tocar la base: el
 *  CHECK sigue estando, como red de seguridad, para cualquier insert que
 *  no pase por acá.
 *
 *  La rama de urea vive SEPARADA del resto de este `.superRefine()`, no
 *  entrelazada campo por campo con la lógica de combustible: son dos
 *  formas de vale completamente distintas (sin contómetro/horómetro/
 *  odómetro/horas, con presentación/bultos en su lugar) y mezclarlas
 *  campo a campo es como terminó necesitando reescritura el CHECK de la
 *  migración -- ver el comentario de esa migración. */
/** La serie del talonario: letras, números y guiones entre grupos (A-2, HMC, F001),
 *  siempre en mayúsculas. "a3" y "A3" son el mismo talonario; si no, el control de
 *  huecos las tomaría por series distintas. Lo demás se rechaza: una A cirílica, una
 *  É descompuesta o un byte nulo abrirían una serie paralela invisible (o un 500). */
export const SERIE_VALIDA = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;
export const MENSAJE_SERIE = "La serie solo puede llevar letras, números y guion (por ejemplo A-2)";
const serieDelTalonario = (mensajeVacio = "La serie del talonario es obligatoria") =>
  // toUpperCase va antes de max: pasar a mayúsculas puede alargar el texto (ß -> SS).
  z.string().trim().toUpperCase().min(1, mensajeVacio).max(20).regex(SERIE_VALIDA, MENSAJE_SERIE);

/** Serie + número son opcionales a nivel de objeto desde 0109 (la compra
 *  externa ya no los lleva), así que las tres formas que SÍ los exigen
 *  --tanque propio, urea, y la compra externa en formato anterior-- lo
 *  piden por acá en vez de repetir el par de `addIssue`. */
function exigirVale(
  data: { serie_talonario?: string; n_vale?: number },
  ctx: z.RefinementCtx,
  queEs: string
) {
  if (data.serie_talonario === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["serie_talonario"],
      message: `serie_talonario es obligatoria para ${queEs}`,
    });
  }
  if (data.n_vale === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["n_vale"],
      message: `n_vale es obligatorio para ${queEs}`,
    });
  }
}

/** El nombre de un grifo que no está en el catálogo ("Otros", 0164): una sola
 *  forma Unicode (NFC), los espacios repetidos colapsados, sin caracteres
 *  invisibles y con al menos 3 letras o números ("...." o "€€€" no dicen qué
 *  grifo fue). */
const nombreGrifoOtros = z
  .string()
  .transform((s) =>
    s
      .normalize("NFC")
      .replace(/\s+/g, " ")
      .replace(/[\p{Cc}\p{Cf}]/gu, "")
      .trim()
  )
  .refine((s) => s.length <= 80, "El nombre del grifo es muy largo (máximo 80 letras)")
  .refine((s) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length >= 3, "Escribe el nombre del grifo");

export const crearDespachoCombustibleSchema = z
  .object({
    // Mismo mecanismo que registrarLecturaCombustibleSchema -- lo genera
    // el dispositivo, online u offline. Opcional: sin él, siempre crea.
    cliente_uuid: z.string().uuid().optional(),

    // Default 'combustible': todo llamador existente (frontend viejo, cola
    // offline con un vale ya en cola) sigue funcionando exactamente igual
    // sin mandar este campo -- el mismo criterio que grifero_registra_varilla.
    producto: z.enum(PRODUCTOS_DESPACHO).default("combustible"),

    origen: z.enum(ORIGENES_DESPACHO),
    // Solo excedente_recepcion (0112): la línea del reparto que regulariza.
    excedente_linea_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    // 0114: a qué tanqueta va un vale del tanque a "reserva_cubeta", y de qué
    // tanqueta sale una carga en ruta (origen 'tanqueta').
    tanqueta_destino_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    // 0139: la unidad a la que va esa tanqueta; el vale la asigna al llenarla.
    tanqueta_equipo_id: z.number().int().positive().max(2147483647).optional(),
    tanqueta_origen_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    // 0115: dónde se cargó desde la tanqueta. 'ruta' (default): sin vale y con
    // medidor. 'planta': con vale, como el tanque.
    tanqueta_lugar: z.enum(["ruta", "planta"]).optional(),
    // Solo tanque_propio.
    combustible_id: z.number().int().positive().max(2147483647).optional(),
    // compra_externa (combustible) Y urea -- FK al catálogo -- ver
    // migrations/0063: texto libre (0062) no alcanzaba para engancharle un
    // precio de forma confiable. Para urea el proveedor es "aparte"
    // (confirmado por el cliente), marcado con `abastece_urea` en vez de
    // `abastece_ruta`/`abastece_tanque`.
    grifo_id: z.number().int().positive().max(2147483647).optional(),

    // Mismo enum que combustible.tipo_combustible (Fase A) -- se reusa a
    // propósito, ver hallazgo 2 de la memoria de columnas reales. Solo
    // aplica a producto='combustible' -- la urea no tiene un "tipo" que
    // declarar acá (ver PRODUCTOS_DESPACHO arriba).
    tipo_combustible: z.enum(TIPOS_COMBUSTIBLE).optional(),

    tipo_destino: z.enum(TIPOS_DESTINO_DESPACHO),
    // Solo cuando tipo_destino = 'equipo'.
    equipo_id: z.number().int().positive().max(2147483647).optional(),
    // Solo cuando tipo_destino = 'unidad_sin_alta' (0176). Llega normalizada.
    placa_sin_alta: z
      .string()
      .trim()
      .transform(normalizarPlaca)
      .pipe(z.string().min(3, "La placa tiene que tener al menos 3 letras o números").max(20))
      .optional(),

    // Solo cuando tipo_destino = 'otro' (0181): lo que el grifero redacta (a quién y para qué).
    otro_detalle: z.string().trim().min(1, "Escribí a quién o para qué es").max(250).optional(),

    // El talonario -- reinicia por serie/mes, ver hallazgo 6. Desde 0092
    // el espacio de nombres es (serie_talonario, producto): el cliente
    // aceptó un talonario PROPIO para urea, así que dos series con el
    // mismo nombre en productos distintos no compiten por el mismo número.
    //
    // Opcionales DESDE 0109, no por relajación: la obligatoriedad pasó a
    // depender del origen y eso solo se puede expresar en el superRefine.
    // El tanque propio y la urea los siguen exigiendo; la compra externa
    // los prohíbe (ahí nunca hubo talonario de la empresa -- ver 0109).
    serie_talonario: serieDelTalonario().optional(),
    n_vale: z.number().int().positive().max(2147483647).optional(),

    // El comprobante del proveedor (0109) -- el reemplazo del talonario en
    // la compra externa de combustible. Lo que vuelve de la ruta es una
    // boleta o una factura de PRIMAX/PETROPLUS, no un vale de la empresa.
    //
    // El número es texto libre y no `number`: viene impreso con serie y
    // ceros a la izquierda ("F001-00012345") y recortarlo a un entero
    // perdería justo lo que lo hace único y rastreable contra la factura.
    comprobante_tipo: z.enum(TIPOS_COMPROBANTE_COMPRA).optional(),
    comprobante_numero: z
      .string()
      .trim()
      .min(1, "El número del comprobante es obligatorio")
      .max(40)
      .optional(),
    // El grifo no registrado de la compra externa (0164): solo va con el
    // proveedor interno "Otros"; el servicio lo exige.
    proveedor_otro: nombreGrifoOtros.optional(),

    // Litros, siempre -- para combustible lo tipea el cargador; para urea
    // el SERVIDOR lo calcula (cantidad_bultos × factor de la presentación)
    // y por eso acá queda opcional: mandarlo para un vale de urea es un
    // error de forma, no un dato a confiar.
    // Mínimo una milésima: la columna es NUMERIC(12,3) con CHECK (cantidad > 0). Con 0.0004
    // Postgres redondeaba a 0.000, el CHECK fallaba y salía un 500 que una cola sin señal
    // reintenta. Hasta 3 decimales: un cuarto decimal se rechaza (no se guarda redondeado).
    cantidad: z.number().min(0.001).refine(hastaTresDecimales, MSG_TRES_DECIMALES).optional(),

    // Solo tanque_propio -- chequeo intra-vale del punto 5.
    lectura_contometro: z
      .number()
      .nonnegative()
      .refine(hastaTresDecimales, MSG_TRES_DECIMALES)
      .optional(),

    // Solo tanque_propio, y solo si el tanque usa totalizador (lo valida el
    // servicio, que ve la fila del tanque): la lectura del contador
    // ACUMULATIVO del surtidor después de despachar. Ver migración 0094.
    totalizador_lectura: z.number().nonnegative().optional(),

    // Solo tanque_propio (0098): de qué surtidor salió. Opcional: con un solo
    // surtidor en el tanque lo asigna la base.
    surtidor_id: z.number().int().positive().max(2147483647).optional(),

    // Solo compra_externa -- exactamente uno de los dos, según
    // equipos.tipo_medidor (hallazgo 9). horas_abastecidas siempre junto.
    lectura_horometro: z.number().nonnegative().optional(),
    lectura_odometro: z.number().nonnegative().optional(),
    horas_abastecidas: z.number().nonnegative().optional(),
    // Solo lo pone el servicio de la compra en ruta cuando la registra un
    // administrador (0172): el medidor y las horas dejan de ser obligatorios.
    // El endpoint público de despacho lo rechaza.
    medidor_omitido: z.literal(true).optional(),

    // Solo compra_externa de combustible (0158): la unidad que dice la boleta.
    // Sin ella son galones, que es lo que pedía el formulario antes.
    cantidad_unidad: z.enum(["gal", "L"]).optional(),

    // Solo producto='urea' -- cómo se dispensó y cuántas unidades. El
    // factor de conversión NO viaja acá (ver FACTOR_LITROS_UREA): lo
    // resuelve el servidor a partir de `presentacion`, nunca el cliente.
    presentacion: codigoPresentacionUrea.optional(),
    cantidad_bultos: z.number().int().positive().optional(),

    // Urea: "1 caja + 2 bolsas" (la compra en ruta desde 0120, el vale del
    // almacén desde 0131). Cada renglón con su precio por bulto: obligatorio
    // en la compra (es lo que dice la boleta); en el vale del almacén, o van
    // todos o ninguno (sin precio, el vale toma el promedio de las entradas).
    // Hasta 10. La forma de UNA presentación (presentacion + cantidad_bultos +
    // costo_unitario sueltos) se sigue aceptando -- la trae la cola offline de
    // un dispositivo con la app vieja -- y el .transform() la convierte en un
    // renglón.
    lineas: z
      .array(
        z.object({
          presentacion: codigoPresentacionUrea,
          cantidad_bultos: z.number().int().positive(),
          costo_unitario: z.number().positive().optional(),
        })
      )
      .min(1, "el vale necesita al menos un renglón")
      .max(10, "un vale no puede tener más de 10 renglones")
      .optional(),

    // Cuándo se hizo el despacho en cancha -- opcional, mismo criterio que
    // `leido_en` de una lectura: sin dato, el service usa now().
    //
    // NO puede estar en el FUTURO (0077). Un vale fechado adelante queda
    // fuera del intervalo que se está balanceando ahora y entra en uno que
    // todavía no ocurrió: sirve para dejar preparada una explicación de un
    // faltante que aún no pasó. La auditoría adversaria lo aceptó con un mes
    // de adelanto sin ninguna queja.
    //
    // El margen de 1 hora no es capricho: los dispositivos de cancha vienen
    // con el reloj corrido, y rechazar un vale legítimo por dos minutos de
    // desfase dejaría a alguien sin poder registrar lo que sí hizo.
    despachado_en: fechaDeUnHecho("La fecha del despacho no puede estar en el futuro").optional(),

    // Costos (migrations/0063). Obligatorio para COMBUSTIBLE -- Kenif lo
    // confirmó contra su planilla real, donde C.U está lleno en cada fila,
    // para los dos orígenes. El AUTOCOMPLETADO (buscar el precio vigente a
    // despachado_en) es responsabilidad del frontend -- este schema no
    // sabe nada de `combustible_precios`, solo exige el número.
    //
    // Para UREA es OPCIONAL: un vale de urea es un movimiento interno
    // (de almacén a una unidad), no una compra -- el costo de venta no
    // existe como tal. Si se manda, se guarda tal cual; si no, el service
    // lo estima promediando las recepciones de urea vigentes a la fecha
    // (ver resolverCostoUrea) solo para que el kardex quede valorizado,
    // nunca como un precio que alguien "cobra".
    costo_unitario: z.number().positive().optional(),
    observaciones: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.cantidad_unidad !== undefined &&
      !(data.producto === "combustible" && data.origen === "compra_externa")
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cantidad_unidad"],
        message:
          "cantidad_unidad solo aplica a la compra externa de combustible (en el tanque la unidad la da el tanque)",
      });
    }
    // ── UREA: rama separada, ver el comentario de arriba del schema ──────
    if (data.producto === "urea") {
      // Dos orígenes (0119). 'compra_externa' con vale y SIN comprobante es
      // la forma vieja del reparto del almacén -- la puede traer la cola
      // offline de un dispositivo que se quedó sin red antes del deploy. Se
      // acepta y el .transform() de abajo la normaliza a 'almacen'.
      const esCompraEnRuta =
        data.origen === "compra_externa" &&
        (data.comprobante_tipo !== undefined || data.comprobante_numero !== undefined);
      if (data.origen !== "almacen" && data.origen !== "compra_externa") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["origen"],
          message:
            "la urea sale del almacén ('almacen') o se compra en ruta ('compra_externa') -- no hay tanque de urea",
        });
      }
      // A una unidad registrada (tipo_destino='equipo' + equipo_id) o escrita a mano
      // ('unidad_sin_alta' + placa_sin_alta, 0192). Esta rama retorna antes de las reglas comunes
      // de más abajo, así que la regla de la placa se dice acá.
      if (data.tipo_destino === "unidad_sin_alta") {
        if (data.placa_sin_alta === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["placa_sin_alta"],
            message: "La placa es obligatoria cuando la unidad no está dada de alta",
          });
        }
        if (data.equipo_id !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["equipo_id"],
            message: "equipo_id solo aplica cuando tipo_destino es 'equipo'",
          });
        }
      } else {
        if (data.tipo_destino !== "equipo" || data.equipo_id === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["tipo_destino"],
            message:
              "un vale de urea siempre va a una unidad -- tipo_destino='equipo' y equipo_id, o 'unidad_sin_alta' y la placa",
          });
        }
        if (data.placa_sin_alta !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["placa_sin_alta"],
            message: "placa_sin_alta solo aplica cuando tipo_destino es 'unidad_sin_alta'",
          });
        }
      }
      if (data.grifo_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["grifo_id"],
          message: "grifo_id (el proveedor de urea) es obligatorio",
        });
      }
      // Con renglones (0120), la presentación va en cada renglón y no suelta.
      // Las dos formas a la vez serían dos respuestas a la misma pregunta.
      if (data.lineas !== undefined) {
        if (
          data.presentacion !== undefined ||
          data.cantidad_bultos !== undefined ||
          data.costo_unitario !== undefined
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lineas"],
            message:
              "con renglones, la presentación, la cantidad y el precio van en cada renglón, no sueltos",
          });
        }
        const codigos = data.lineas.map((l) => l.presentacion);
        if (new Set(codigos).size !== codigos.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lineas"],
            message: "la misma presentación aparece en dos renglones -- sumalos en uno",
          });
        }
      } else {
        if (data.presentacion === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["presentacion"],
            message: "presentacion es obligatoria para un vale de urea (bolsa, caja o balde)",
          });
        }
        if (data.cantidad_bultos === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["cantidad_bultos"],
            message: "cantidad_bultos es obligatoria para un vale de urea",
          });
        }
      }
      // Campos exclusivos de combustible -- ninguno aplica acá. Que el
      // servidor los rechace y no simplemente los ignore importa: un
      // frontend con un bug que arrastre un valor viejo del formulario de
      // diésel a uno de urea se entera en el 400, no en un dato fantasma
      // guardado en la fila.
      const camposDeCombustible: [string, unknown][] = [
        ["tipo_combustible", data.tipo_combustible],
        ["combustible_id", data.combustible_id],
        ["cantidad", data.cantidad],
        ["lectura_contometro", data.lectura_contometro],
        ["totalizador_lectura", data.totalizador_lectura],
        ["surtidor_id", data.surtidor_id],
        ["lectura_horometro", data.lectura_horometro],
        ["lectura_odometro", data.lectura_odometro],
        ["horas_abastecidas", data.horas_abastecidas],
      ];
      for (const [campo, valor] of camposDeCombustible) {
        if (valor !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [campo],
            message: `${campo} no aplica a un vale de urea`,
          });
        }
      }

      if (esCompraEnRuta) {
        // Compra en ruta (0119): el papel es la boleta o factura del
        // proveedor, nunca un vale de la empresa -- mismo criterio que la
        // compra externa de combustible (0109). Y el costo es OBLIGATORIO:
        // es lo que dice el comprobante, no un promedio que el servidor
        // pueda estimar como en el reparto del almacén.
        if (data.comprobante_tipo === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["comprobante_tipo"],
            message: "comprobante_tipo es obligatorio (boleta o factura)",
          });
        }
        if (data.comprobante_numero === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["comprobante_numero"],
            message: "el número de la boleta o factura es obligatorio",
          });
        }
        if (data.serie_talonario !== undefined || data.n_vale !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["serie_talonario"],
            message:
              "una compra en ruta se identifica con el comprobante del proveedor, no con un vale de la empresa",
          });
        }
        if (data.lineas === undefined && data.costo_unitario === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["costo_unitario"],
            message: "el costo por bulto de la boleta es obligatorio en una compra en ruta",
          });
        }
        if (data.lineas?.some((l) => l.costo_unitario === undefined)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lineas"],
            message: "cada renglón de la compra en ruta lleva el precio por bulto de la boleta",
          });
        }
        return;
      }

      // Vale del almacén con renglones (0131): el precio por bulto va en todos
      // o en ninguno. Mezclado, el costo del vale sería mitad declarado y
      // mitad promedio, y no habría forma de recalcularlo bien después.
      if (data.lineas !== undefined) {
        const conPrecio = data.lineas.filter((l) => l.costo_unitario !== undefined).length;
        if (conPrecio > 0 && conPrecio < data.lineas.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lineas"],
            message:
              "el precio por bulto va en todos los renglones o en ninguno (sin precio, el vale toma el promedio)",
          });
        }
      }

      // Reparto del almacén: el talonario propio (0092), sin comprobante.
      for (const [campo, valor] of [
        ["comprobante_tipo", data.comprobante_tipo],
        ["comprobante_numero", data.comprobante_numero],
      ] as const) {
        if (valor !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [campo],
            message: `${campo} no aplica al reparto del almacén -- es de la compra en ruta`,
          });
        }
      }
      exigirVale(data, ctx, "un vale de urea");
      return;
    }

    // ── COMBUSTIBLE: la validación de siempre, sin cambios ───────────────
    if (data.origen === "almacen") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["origen"],
        message: "'almacen' es el reparto de urea; el combustible sale de 'tanque_propio'",
      });
      return;
    }
    if (data.lineas !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lineas"],
        message: "lineas es de la compra de urea en ruta",
      });
      return;
    }
    if (data.tipo_combustible === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tipo_combustible"],
        message: "tipo_combustible es obligatorio para un vale de combustible",
      });
    }
    if (data.cantidad === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cantidad"],
        message: "cantidad es obligatoria para un vale de combustible",
      });
    }
    // La carga desde tanqueta (0114) no lo lleva: lo calcula el servidor con
    // el costo de lo que entró a la tanqueta, y el conductor no lo conoce.
    if (data.costo_unitario === undefined && data.origen !== "tanqueta") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["costo_unitario"],
        message: "costo_unitario es obligatorio para un vale de combustible",
      });
    }
    if (data.presentacion !== undefined || data.cantidad_bultos !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["presentacion"],
        message: "presentacion/cantidad_bultos solo aplican a un vale de urea",
      });
    }
    if (data.tipo_destino === "equipo" && data.equipo_id === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["equipo_id"],
        message: "equipo_id es obligatorio cuando tipo_destino es 'equipo'",
      });
    }
    if (data.tipo_destino !== "equipo" && data.equipo_id !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["equipo_id"],
        message: "equipo_id solo aplica cuando tipo_destino es 'equipo'",
      });
    }
    if (data.tipo_destino === "unidad_sin_alta") {
      if (data.placa_sin_alta === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["placa_sin_alta"],
          message: "La placa es obligatoria cuando la unidad no está dada de alta",
        });
      }
      // Los vales de combustible que admiten una unidad escrita a mano: el del tanque propio
      // (0176), la carga desde tanqueta EN PLANTA (0192) y el excedente de la recepción (0195); la
      // urea lo dice en su propia rama. La carga en ruta va por la unidad del conductor (dato de
      // Flota): esa sigue pidiendo una unidad registrada.
      const admiteUnidadEscrita =
        (data.producto === "combustible" && data.origen === "tanque_propio") ||
        (data.producto === "combustible" &&
          data.origen === "tanqueta" &&
          data.tanqueta_lugar === "planta") ||
        (data.producto === "combustible" && data.origen === "excedente_recepcion") ||
        (data.producto === "combustible" && data.origen === "compra_externa");
      if (!admiteUnidadEscrita) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tipo_destino"],
          message:
            "La unidad escrita a mano solo aplica a un vale del tanque propio, a un excedente o a una carga desde tanqueta en planta",
        });
      }
    } else if (data.placa_sin_alta !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["placa_sin_alta"],
        message: "placa_sin_alta solo aplica cuando tipo_destino es 'unidad_sin_alta'",
      });
    }

    if (data.tipo_destino === "otro") {
      if (data.otro_detalle === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["otro_detalle"],
          message: "Escribí a quién o para qué es",
        });
      }
      if (data.origen !== "tanque_propio" || data.producto !== "combustible") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tipo_destino"],
          message: "«Otros» solo aplica a un vale de combustible del tanque propio",
        });
      }
    } else if (data.otro_detalle !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["otro_detalle"],
        message: "otro_detalle solo aplica cuando tipo_destino es 'otro'",
      });
    }

    if (
      data.tanqueta_destino_id !== undefined &&
      ((data.origen !== "tanque_propio" && data.origen !== "excedente_recepcion") ||
        data.tipo_destino !== "reserva_cubeta")
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tanqueta_destino_id"],
        message:
          "tanqueta_destino_id solo aplica a un vale del tanque o de la cisterna a 'reserva_cubeta'",
      });
    }
    if (data.tanqueta_equipo_id !== undefined && data.tanqueta_destino_id === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tanqueta_equipo_id"],
        message: "tanqueta_equipo_id solo aplica si el vale llena una tanqueta",
      });
    }
    if (data.origen !== "tanqueta" && data.tanqueta_lugar !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tanqueta_lugar"],
        message: "tanqueta_lugar solo aplica a una carga desde tanqueta",
      });
    }
    if (data.origen !== "tanqueta" && data.tanqueta_origen_id !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tanqueta_origen_id"],
        message: "tanqueta_origen_id solo aplica a una carga desde tanqueta",
      });
    }

    // ── CARGA DESDE TANQUETA (0114/0115) ───────────────────────────────
    // En RUTA la registra el conductor: unidad, medidor y galones, sin vale
    // (la tanqueta salió con el suyo). En PLANTA es como un vale del tanque:
    // con vale del talonario, y el medidor según la config (0113).
    if (data.origen === "tanqueta") {
      const enPlanta = data.tanqueta_lugar === "planta";
      if (data.tanqueta_origen_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tanqueta_origen_id"],
          message: "tanqueta_origen_id es obligatorio: de qué tanqueta se cargó",
        });
      }
      // En planta también puede ir a una unidad escrita a mano (0192); en ruta, solo a una registrada.
      if (
        data.tipo_destino !== "equipo" &&
        !(enPlanta && data.tipo_destino === "unidad_sin_alta")
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tipo_destino"],
          message: "la carga desde tanqueta siempre va a una unidad",
        });
      }
      if (enPlanta) {
        exigirVale(data, ctx, "una carga desde tanqueta en planta");
        if (data.lectura_horometro !== undefined && data.lectura_odometro !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lectura_horometro"],
            message: "Mandá el horómetro o el odómetro, nunca los dos en el mismo vale",
          });
        }
      } else if ((data.lectura_horometro === undefined) === (data.lectura_odometro === undefined)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lectura_horometro"],
          message:
            "la carga en ruta desde tanqueta exige el horómetro o el odómetro de la unidad: con él se calcula su consumo",
        });
      }
      for (const [campo, valor] of [
        ["combustible_id", data.combustible_id],
        ["grifo_id", data.grifo_id],
        ["lectura_contometro", data.lectura_contometro],
        ["totalizador_lectura", data.totalizador_lectura],
        ["surtidor_id", data.surtidor_id],
        ["horas_abastecidas", data.horas_abastecidas],
        // En ruta no hay vale; en planta sí (lo exige exigirVale de arriba).
        ...(enPlanta
          ? []
          : ([
              ["serie_talonario", data.serie_talonario],
              ["n_vale", data.n_vale],
            ] as [string, unknown][])),
        ["comprobante_tipo", data.comprobante_tipo],
        ["comprobante_numero", data.comprobante_numero],
        ["excedente_linea_id", data.excedente_linea_id],
      ] as [string, unknown][]) {
        if (valor !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [campo],
            message: `${campo} no aplica a una carga desde tanqueta${enPlanta ? " en planta" : " en ruta"}`,
          });
        }
      }
      return;
    }

    if (data.origen !== "excedente_recepcion" && data.excedente_linea_id !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["excedente_linea_id"],
        message: "excedente_linea_id solo aplica a un despacho de excedente de recepción",
      });
    }

    // ── EXCEDENTE DE CISTERNA (0112) ───────────────────────────────────
    // Combustible que la cisterna cargó directo a una unidad porque no cabía
    // en el tanque. Lleva vale (misma secuencia que el tanque) y el medidor de
    // la unidad, pero no sale de ningún tanque ni surtidor.
    //
    // Lo que quedó en la cisterna (0168) también puede ir a una tanqueta: como
    // el traspaso del tanque (0161), sin unidad no lleva vale y con unidad sí.
    if (data.origen === "excedente_recepcion") {
      const aTanqueta = data.tipo_destino === "reserva_cubeta";
      if (!aTanqueta || data.tanqueta_equipo_id !== undefined) {
        exigirVale(data, ctx, "un despacho de excedente");
      } else if ((data.serie_talonario === undefined) !== (data.n_vale === undefined)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [data.serie_talonario === undefined ? "serie_talonario" : "n_vale"],
          message: "serie_talonario y n_vale van juntos: los dos o ninguno",
        });
      } else if (data.serie_talonario === undefined && data.cliente_uuid === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cliente_uuid"],
          message:
            "un traspaso sin vale necesita cliente_uuid: evita que un reenvío se cargue dos veces",
        });
      }
      if (data.excedente_linea_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["excedente_linea_id"],
          message: "excedente_linea_id es obligatorio: qué excedente pendiente se despacha",
        });
      }
      if (data.tipo_destino !== "equipo" && data.tipo_destino !== "unidad_sin_alta" && !aTanqueta) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tipo_destino"],
          message: "el excedente va a una unidad o, desde la cisterna, a una tanqueta",
        });
      }
      if (aTanqueta && data.tanqueta_destino_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tanqueta_destino_id"],
          message: "tanqueta_destino_id es obligatorio: a qué tanqueta va el excedente",
        });
      }
      if (
        aTanqueta &&
        (data.lectura_horometro !== undefined || data.lectura_odometro !== undefined)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lectura_horometro"],
          message: "llenar una tanqueta no lleva medidor: el medidor es de la unidad que carga",
        });
      }
      if (data.lectura_horometro !== undefined && data.lectura_odometro !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lectura_horometro"],
          message: "Mandá el horómetro o el odómetro, nunca los dos en el mismo vale",
        });
      }
      for (const [campo, valor] of [
        ["combustible_id", data.combustible_id],
        ["grifo_id", data.grifo_id],
        ["lectura_contometro", data.lectura_contometro],
        ["totalizador_lectura", data.totalizador_lectura],
        ["surtidor_id", data.surtidor_id],
        ["horas_abastecidas", data.horas_abastecidas],
        ["comprobante_tipo", data.comprobante_tipo],
        ["comprobante_numero", data.comprobante_numero],
      ] as [string, unknown][]) {
        if (valor !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [campo],
            message: `${campo} no aplica a un despacho de excedente: no sale de un tanque ni de un grifo de ruta`,
          });
        }
      }
      return;
    }

    if (data.origen === "tanque_propio") {
      // El talonario es EL control del tanque propio (punto 1): su hueco es
      // el único mecanismo real contra la fuga. Acá no es negociable.
      //
      // Única excepción (0161): llenar una tanqueta SIN unidad es un traspaso
      // interno, sin vale; el vale es de la entrega a la unidad. Si viene
      // completo se acepta (cola de un celular con la versión anterior).
      const esTraspasoATanqueta =
        data.tipo_destino === "reserva_cubeta" &&
        data.tanqueta_destino_id !== undefined &&
        data.tanqueta_equipo_id === undefined;
      if (!esTraspasoATanqueta) {
        exigirVale(data, ctx, "un vale de tanque propio");
      } else if ((data.serie_talonario === undefined) !== (data.n_vale === undefined)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [data.serie_talonario === undefined ? "serie_talonario" : "n_vale"],
          message: "serie_talonario y n_vale van juntos: los dos o ninguno",
        });
      } else if (data.serie_talonario === undefined && data.cliente_uuid === undefined) {
        // Sin vale, el reenvío ya no lo frena un número repetido: lo frena el uuid.
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cliente_uuid"],
          message:
            "un traspaso sin vale necesita cliente_uuid: evita que un reenvío se descuente dos veces",
        });
      }
      for (const [campo, valor] of [
        ["comprobante_tipo", data.comprobante_tipo],
        ["comprobante_numero", data.comprobante_numero],
      ] as [string, unknown][]) {
        if (valor !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [campo],
            message: `${campo} no aplica a 'tanque_propio': el comprobante es del proveedor de ruta`,
          });
        }
      }
      if (data.combustible_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["combustible_id"],
          message: "combustible_id es obligatorio cuando origen es 'tanque_propio'",
        });
      }
      if (data.lectura_contometro === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lectura_contometro"],
          message: "lectura_contometro es obligatoria cuando origen es 'tanque_propio'",
        });
      }
      if (data.grifo_id !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["grifo_id"],
          message: "grifo_id no aplica a 'tanque_propio'",
        });
      }
      if (data.horas_abastecidas !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["origen"],
          message: "horas_abastecidas no aplica a 'tanque_propio'",
        });
      }

      // EL HORÓMETRO SÍ APLICA AL VALE DEL TANQUE PROPIO desde la 5ª
      // auditoría (migración 0088). Antes estaba prohibido, y eso dejaba al
      // canal principal de salida sin ningún control de consumo: el robo que
      // sale CON vale --se declaran 400 L y el volquete recibe 380-- no lo
      // puede ver el tanque, porque el tanque cuadra.
      //
      // Es OPCIONAL en la API y obligatorio en el formulario. Si fuera
      // requerido acá, un vale de la cola offline de una app vieja daría 400
      // para siempre y ese despacho se perdería -- y un despacho sin
      // registrar es peor que uno marcado (la regla del módulo). Cuando falta,
      // el service deja la alerta `medidor_inconsistente` con motivo
      // "sin_lectura": no se pierde el vale, pero tampoco pasa en silencio.
      if (data.lectura_horometro !== undefined && data.lectura_odometro !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lectura_horometro"],
          message: "Mandá el horómetro o el odómetro, nunca los dos en el mismo vale",
        });
      }
      if (
        data.tipo_destino !== "equipo" &&
        (data.lectura_horometro !== undefined || data.lectura_odometro !== undefined)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tipo_destino"],
          message:
            "el horómetro/odómetro es una lectura del equipo: no aplica a planta ni a reserva",
        });
      }
    } else {
      // compra_externa
      // El horómetro/odómetro es una lectura del EQUIPO (hallazgo 9) --
      // sin equipo_id (destino planta/reserva_cubeta) esa lectura no
      // correspondería a ningún medidor real. No estaba en el prompt
      // cerrado palabra por palabra, pero se deduce directo de esa misma
      // decisión: no tiene sentido pedir horómetro/odómetro sin equipo.
      // La unidad registrada o, sin Flota, una escrita a mano (0196): el medidor lo omite el servicio.
      if (data.tipo_destino !== "equipo" && data.tipo_destino !== "unidad_sin_alta") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tipo_destino"],
          message:
            "'compra_externa' exige tipo_destino='equipo' -- el horómetro/odómetro es una lectura del equipo, no tiene sentido sin uno",
        });
      }
      if (data.combustible_id !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["combustible_id"],
          message: "combustible_id no aplica a 'compra_externa'",
        });
      }
      if (data.grifo_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["grifo_id"],
          message: "grifo_id es obligatorio cuando origen es 'compra_externa'",
        });
      }
      if (data.lectura_contometro !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lectura_contometro"],
          message: "lectura_contometro no aplica a 'compra_externa' (el grifo ajeno no la incluye)",
        });
      }
      if (data.totalizador_lectura !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["totalizador_lectura"],
          message: "totalizador_lectura no aplica a 'compra_externa' (no hay surtidor propio)",
        });
      }
      if (data.surtidor_id !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["surtidor_id"],
          message: "surtidor_id no aplica a 'compra_externa' (no hay surtidor propio)",
        });
      }
      if (data.horas_abastecidas === undefined && !data.medidor_omitido) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["horas_abastecidas"],
          message: "horas_abastecidas es obligatoria cuando origen es 'compra_externa'",
        });
      }
      const tieneHorometro = data.lectura_horometro !== undefined;
      const tieneOdometro = data.lectura_odometro !== undefined;
      if (tieneHorometro === tieneOdometro && !(data.medidor_omitido && !tieneHorometro)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lectura_horometro"],
          message:
            "'compra_externa' exige exactamente uno de lectura_horometro/lectura_odometro, nunca los dos ni ninguno",
        });
      }

      // ── Comprobante vs. talonario (0109) ────────────────────────────
      // Espejo EXACTO del CHECK de la migración: exactamente una de las dos
      // formas de identificar la compra. Que la API y la base impongan la
      // misma regla no es redundancia -- es que no haya una forma de fila
      // que una acepte y la otra no, que es donde nacen los 500 genéricos.
      //
      // La forma VIEJA (vale, sin comprobante) se sigue aceptando a
      // propósito, y es el único motivo por el que esto no es un simple
      // "comprobante obligatorio": en la cola offline puede haber un
      // despacho armado por la app ANTERIOR, que mandaba vale. Rechazarlo
      // sería un 400, y `esErrorPermanente` de offlineSync descarta todo
      // 4xx: ese despacho se perdería en silencio. Un despacho sin
      // registrar es peor que uno marcado -- la regla del módulo, la misma
      // que dejó `lectura_horometro` opcional en 0088.
      //
      // El frontend nuevo NUNCA produce la forma vieja. Es un camino de
      // entrada que solo la cola puede recorrer, y muere solo cuando se
      // drena.
      const tieneComprobante =
        data.comprobante_tipo !== undefined || data.comprobante_numero !== undefined;
      const tieneVale = data.serie_talonario !== undefined || data.n_vale !== undefined;

      if (tieneComprobante && tieneVale) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["comprobante_numero"],
          message:
            "una compra externa se identifica con el comprobante del proveedor O con un vale (formato anterior), nunca con los dos",
        });
      } else if (tieneComprobante) {
        if (data.comprobante_tipo === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["comprobante_tipo"],
            message: "comprobante_tipo es obligatorio (boleta o factura)",
          });
        }
        if (data.comprobante_numero === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["comprobante_numero"],
            message: "comprobante_numero es obligatorio",
          });
        }
      } else if (tieneVale) {
        exigirVale(data, ctx, "una compra externa en formato anterior");
      } else {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["comprobante_numero"],
          message:
            "una compra externa necesita el comprobante del proveedor (boleta o factura): es lo que la identifica y lo que impide cargarla dos veces",
        });
      }
    }
  })
  // La forma vieja del reparto del almacén de urea ('compra_externa' + vale,
  // anterior a 0119) se normaliza ACÁ, una sola vez, para que el resto del
  // código nunca la vea: el servicio, las alertas y la fila guardada dicen
  // 'almacen'. Si cada lugar tuviera que reconocer las dos formas, el primero
  // que se olvide haría bajar el stock por una compra en ruta o al revés.
  .transform((input) => {
    if (input.producto !== "urea") return input;
    // Primero el origen, DESPUÉS los renglones: si la forma vieja del reparto
    // volviera acá sin pasar a renglones, el vale llegaría al servicio sin
    // detalle (0131) -- justo el que trae la cola offline de la app vieja.
    const data =
      input.origen === "compra_externa" &&
      input.comprobante_tipo === undefined &&
      input.comprobante_numero === undefined
        ? { ...input, origen: "almacen" as const }
        : input;
    // La urea SIEMPRE llega al servicio con renglones (compra en ruta desde
    // 0120, vale del almacén desde 0131): la forma de una sola presentación es
    // un renglón. Un solo camino de código para "de qué está hecho este vale".
    if (data.lineas === undefined) {
      return {
        ...data,
        lineas: [
          {
            presentacion: data.presentacion!,
            cantidad_bultos: data.cantidad_bultos!,
            costo_unitario: data.costo_unitario,
          },
        ],
        presentacion: undefined,
        cantidad_bultos: undefined,
        costo_unitario: undefined,
      };
    }
    return data;
  });

export type CrearDespachoCombustibleInput = z.infer<typeof crearDespachoCombustibleSchema>;

// ── Compra en ruta unificada (migrations/0135) ───────────────────────────
//
// Una boleta o factura con combustible, urea o los dos. Es la cabecera de la
// boleta: cada producto sigue siendo su propio despacho. El servicio arma el
// input de cada uno y lo pasa por `crearDespachoCombustibleSchema`, así que
// las reglas de forma (renglones de urea, horómetro, comprobante) son las de
// siempre y no se copian acá.

export const crearCompraRutaSchema = z
  .object({
    // Lo genera el dispositivo UNA vez por compra. De él se derivan los uuids
    // de los dos despachos (combustible_despachos tiene UNIQUE sobre el suyo).
    cliente_uuid: z.string().uuid(),
    // Un proveedor del catálogo O "Otros" con el nombre del grifo escrito
    // (0163): uno solo de los dos, lo valida el superRefine de abajo.
    grifo_id: z.number().int().positive().max(2147483647).optional(),
    proveedor_otro: nombreGrifoOtros.optional(),
    comprobante_tipo: z.enum(TIPOS_COMPROBANTE_COMPRA),
    comprobante_numero: z
      .string()
      .trim()
      .min(1, "El número del comprobante es obligatorio")
      .max(40),
    // La unidad registrada o, sin Flota, la placa escrita a mano (0196): una de las dos.
    equipo_id: z.number().int().positive().optional(),
    placa_sin_alta: z
      .string()
      .trim()
      .transform(normalizarPlaca)
      .pipe(z.string().min(3, "La placa tiene que tener al menos 3 letras o números").max(20))
      .optional(),
    // Mismo tope de futuro que el despacho (0077): el reloj del celular puede
    // estar corrido una hora, no un mes.
    despachado_en: fechaDeUnHecho("La fecha de la compra no puede estar en el futuro").optional(),
    // Lo que dice el papel. Opcional: el grifo maneja su precio; sin él se
    // guarda la suma del sistema.
    total_boleta: z.number().nonnegative().max(1_000_000).optional(),
    observaciones: z.string().trim().max(500).optional(),

    combustible: z
      .object({
        tipo_combustible: z.enum(TIPOS_COMBUSTIBLE),
        // En la unidad de la boleta (`unidad`); sin ella, galones.
        // Mínimo una milésima, igual que en el despacho (ver allá).
        cantidad: z.number().min(0.001).max(100_000).refine(hastaTresDecimales, MSG_TRES_DECIMALES),
        unidad: z.enum(["gal", "L"]).optional(),
        costo_unitario: z.number().positive().max(10_000),
        // Exactamente uno de los dos según el medidor de la unidad; el
        // servicio lo valida con el resto (validarFormaDespacho).
        lectura_horometro: z.number().nonnegative().optional(),
        lectura_odometro: z.number().nonnegative().optional(),
        horas_abastecidas: z.number().nonnegative().optional(),
      })
      .optional(),

    urea: z
      .object({
        lineas: z
          .array(
            z.object({
              presentacion: codigoPresentacionUrea,
              cantidad_bultos: z.number().int().positive().max(100_000),
              costo_unitario: z.number().positive().max(10_000),
            })
          )
          .min(1, "la urea necesita al menos un renglón")
          .max(10, "una compra no puede tener más de 10 renglones de urea"),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.combustible === undefined && data.urea === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["combustible"],
        message: "la compra necesita combustible, urea o los dos",
      });
    }
    if ((data.grifo_id === undefined) === (data.proveedor_otro === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["grifo_id"],
        message: "elige un proveedor o escribe el nombre del grifo en Otros, no los dos",
      });
    }
    if ((data.equipo_id === undefined) === (data.placa_sin_alta === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["equipo_id"],
        message: "Elige la unidad de la lista o escribe su placa, no las dos",
      });
    }
  });

export type CrearCompraRutaInput = z.infer<typeof crearCompraRutaSchema>;

/** Anular un vale (punto 3 del documento: se mojó con diésel, se tipeó mal).
 *  `motivo` obligatorio, mismo criterio que lecturas, precios y recepciones:
 *  es lo único que distingue "el papel quedó ilegible" de "estoy borrando un
 *  vale que no me conviene".
 *
 *  Anular libera el número dentro de su serie (migración 0067): el mismo vale
 *  físico se puede volver a cargar con el dato corregido. Sin eso, anular un
 *  vale mal tipeado borraría del sistema un despacho que sí ocurrió. */
export const anularDespachoCombustibleSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la anulación es obligatorio").max(500),
});

export type AnularDespachoCombustibleInput = z.infer<typeof anularDespachoCombustibleSchema>;

/** Adjuntar la foto/PDF del comprobante de una compra en ruta (0109).
 *
 *  El archivo viaja en el multipart (campo "archivo", ver
 *  combustible.upload.ts); acá solo va el motivo, y SOLO hace falta cuando
 *  se está REEMPLAZANDO una foto ya adjunta. Por eso es opcional en el
 *  schema y obligatorio en el service, que es el único que sabe si la
 *  compra ya tenía archivo.
 *
 *  Pedirlo en el adjunto inicial sería ruido --no hay nada que corregir--
 *  y no pedirlo en el reemplazo rompería el principio del módulo: cambiar
 *  la evidencia de una compra es una acción correctiva, y toda acción
 *  correctiva dice por qué.
 *
 *  Viene de un FormData, así que todo llega como string: por eso no hay
 *  ningún campo numérico ni booleano acá. */
export const subirComprobanteCompraSchema = z.object({
  motivo: z.string().trim().min(1).max(500).optional(),
});

export type SubirComprobanteCompraInput = z.infer<typeof subirComprobanteCompraSchema>;

// ── Alertas (migrations/0068) ───────────────────────────────────────────
// Sin ids, marca TODAS las no leídas del tenant como leídas -- lo que
// dispara el botón "marcar todas como leídas" de la campanita.
export const marcarAlertasLeidasCombustibleSchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).optional(),
});

export type MarcarAlertasLeidasCombustibleInput = z.infer<
  typeof marcarAlertasLeidasCombustibleSchema
>;

// ── Conciliación (migrations/0071) ──────────────────────────────────────
/** Cuánto tiempo tiene un hueco de talonario para explicarse solo antes de
 *  congelarse como anomalía permanente. Los límites son espejo del CHECK de
 *  la migración: menos de 1h congelaría vales que todavía están
 *  sincronizando; más de un año es no conciliar nunca. */
/** Revisar una alerta a mano. El motivo es OBLIGATORIO por el mismo criterio
 *  que en `anularLecturaCombustibleSchema`: cerrar una alerta anti-fraude sin
 *  decir por qué es indistinguible de taparla, y "todo tiene que tener
 *  sustento". Antes de 0077 esta acción no pedía nada. */
/** Dar de baja un tanque es un AFLOJAMIENTO, no una edición cualquiera: lo
 *  saca de la alerta de "sin medir" y deja de vigilarse su balance. Pedía
 *  menos que subir un umbral, que es exactamente al revés de lo que
 *  corresponde -- lo mostró la simulación de robo (0078). */
export const bajaTanqueCombustibleSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la baja es obligatorio").max(500),
});

export type BajaTanqueCombustibleInput = z.infer<typeof bajaTanqueCombustibleSchema>;

export const resolverAlertaCombustibleSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la revisión es obligatorio").max(500),
});

export type ResolverAlertaCombustibleInput = z.infer<typeof resolverAlertaCombustibleSchema>;

export const configCombustibleSchema = z
  .object({
    ventana_gracia_horas: z.number().int().min(1).max(8760),
    // Cada cuántos días se exige tomar varilla (migración 0076). Sin lecturas
    // no hay descuadre que calcular ni diferencia de recepción que comparar:
    // dejar de medir apaga las dos detecciones de una, y eso es exactamente
    // lo que esta alerta vigila.
    dias_sin_medir: z.number().int().min(1).max(365),
    // Cuántos días mira para atrás el acumulado de 0080. BAJARLO afloja: con 7
    // días en vez de 30 el que roba de a poco nunca junta lo suficiente.
    dias_ventana_descuadre: z.number().int().min(7).max(365),
    // Días tolerados entre la fecha del vale y su carga (0081). A diferencia de
    // los umbrales, acá SÍ hay default: el límite lo pone la tecnología (cuánto
    // tarda una cola offline en sincronizar), no la operación.
    dias_carga_retroactiva: z.number().int().min(1).max(90),
    // Días que un tanque puede despachar con los tres umbrales apagados antes
    // de que el sistema insista (0082). Default 7.
    dias_sin_vigilancia: z.number().int().min(1).max(90),
    // Los dos topes diarios de la migración 0079. Nullable con la misma
    // semántica que los umbrales del tanque desde 0075: null = sin configurar
    // = no alerta. No se les pone default -- un techo inventado o alerta por
    // trabajo normal (y entonces se ignora) o queda tan alto que no atrapa
    // nada. El mínimo de 0.1 en los llenados es a propósito: 0 acá no
    // significa "estricto", significa "nadie puede recibir nada".
    llenados_por_dia_max: z.number().min(0.1).max(50).nullable(),
    tope_diario_sin_capacidad_l: z.number().positive().max(9_999_999).nullable(),
    // Si el rol `grifero` (0085) puede tomar varilla. Decisión de Kenif: en la
    // operación real de este cliente la toma el mismo que despacha, así que la
    // separación entre quien mide y quien despacha es una POLÍTICA que cada
    // empresa elige, no una regla que el sistema imponga.
    //
    // .default(true) y no requerido: es el ÚNICO campo opcional de este schema,
    // a propósito. Agregarlo como requerido rompía todo llamador existente del
    // PUT --incluida la pantalla vieja que siga abierta en un navegador-- y el
    // default coincide con el comportamiento que ya había. El riesgo conocido
    // es el inverso: un cliente viejo que mande la config SIN este campo se lo
    // vuelve a poner en true sin que nadie lo pida. Por eso pasar de false a
    // true cuenta como aflojamiento y queda auditado (ver
    // evaluarAflojamientoConfig).
    grifero_registra_varilla: z.boolean().default(true),
    // ── 5ª auditoría (migración 0088) ──────────────────────────────────────
    //
    // Los tres con default DEL LADO ESTRICTO, y eso es lo que los hace seguros
    // como opcionales: este PUT reemplaza la fila entera, así que un llamador
    // viejo que no los mande solo puede ENDURECER la vigilancia, nunca aflojarla
    // en silencio. Es la vuelta al problema que dejó `grifero_registra_varilla`.
    //
    // Si la recepción tiene que validarla alguien distinto del que la registró,
    // contra la guía del proveedor. Es el control que cierra la recepción
    // sub-declarada: registrar 9.000 de una entrega de 10.000 y llevarse la
    // diferencia no disparaba NADA, porque el mismo que recibía escribía el
    // único número que existía.
    recepcion_requiere_validacion: z.boolean().default(true),
    horas_para_validar_recepcion: z.number().int().min(1).max(720).default(48),
    // Días tolerados sin una varilla tomada por alguien que NO despacha. null =
    // la empresa no tiene a nadie más (queda auditado como aflojamiento).
    dias_sin_varilla_de_control: z.number().int().min(1).max(90).nullable().default(7),
    // Si el vale del tanque propio (y el del excedente de cisterna) pide el
    // horómetro/odómetro de la unidad (0113). Default false por decisión de
    // Kenif: el medidor se toma en las cargas en ruta y el consumo se calcula
    // entre esas lecturas. Prenderlo endurece; apagarlo después es un
    // aflojamiento auditado (un PUT viejo sin el campo choca con eso y pide
    // motivo, no apaga en silencio).
    despacho_pide_medidor: z.boolean().default(false),
    // Días que una cisterna del proveedor puede seguir con saldo antes de alertar
    // (0170). Con default y no requerido, igual que los de arriba: un PUT de una
    // pantalla vieja que no lo mande lo deja en 10, y si eso sube el plazo que la
    // empresa tenía, cuenta como aflojamiento y pide motivo.
    dias_cisterna_con_saldo: z.number().int().min(1).max(90).default(10),
    // ── Urea (migración 0092) ─────────────────────────────────────────────
    // Los dos umbrales arrancan en NULL -- mismo criterio que el resto del
    // módulo desde 0075/0079: el cliente todavía no dio un número operativo
    // real (respondió "un aproximado de 4 bolsas" y "según la distancia
    // recorrida", ninguno es un techo), así que no se inventa uno.
    tope_diario_urea_l: z.number().positive().max(9_999_999).nullable().default(null),
    ratio_urea_diesel_max_pct: z.number().min(0).max(100).nullable().default(null),
    // Este SÍ lleva default (30): a diferencia de la varilla del tanque, que
    // ya era la práctica antes del sistema, el conteo físico de urea es un
    // control que el sistema introduce -- dejarlo en NULL lo apagaría desde
    // el día uno sin que nadie lo decidiera.
    dias_sin_conteo_urea: z.number().int().min(1).max(365).default(30),
    // ── Stock de urea (migración 0117) ────────────────────────────────────
    //
    // Los dos GLOBALES por empresa, no por equipo: el depósito de urea es uno
    // (el tope diario por unidad ya cubre la otra mitad del problema). NULL =
    // sin configurar = no alerta, como el resto.
    //
    // `stock_minimo_urea_l` avisa que hay que reabastecer; BAJARLO afloja (el
    // aviso llega más tarde, o nunca). `stock_maximo_urea_l` es un techo de
    // ALMACÉN, no de compra: al registrar una entrada se compara contra
    // `stock + lo que entra`, así que también atrapa comprar de a poco hasta
    // llenar el depósito. SUBIRLO afloja. Las dos direcciones opuestas están
    // en evaluarAflojamientoConfig, cada una por separado.
    //
    // El orden (mínimo < máximo) lo valida el .refine() de abajo además del
    // CHECK de la base: un mínimo por encima del máximo dispararía las dos
    // alertas en cada movimiento.
    stock_minimo_urea_l: z.number().positive().max(9_999_999).nullable().default(null),
    stock_maximo_urea_l: z.number().positive().max(9_999_999).nullable().default(null),
    // Tolerancia de precio de la compra de urea en ruta contra el catálogo
    // (0121). .default(10) y no null: es el valor que Kenif aprobó, y el
    // default va DEL LADO ESTRICTO (5ª auditoría) -- un llamador viejo que no
    // mande el campo vuelve a 10, nunca apaga el control en silencio. Subirla
    // o ponerla en null afloja y pide motivo.
    tolerancia_precio_urea_pct: z.number().positive().max(100).nullable().default(10),
    /** Obligatorio SOLO si el cambio AFLOJA algún control, igual que en la
     *  ficha del tanque. Hasta la 5ª auditoría la config era la excepción:
     *  apagar un tope o alargar la ventana de gracia se guardaba sin explicar
     *  nada, aunque el tanque sí lo exigiera. Mismo acto, mismo trato. */
    motivo_ajuste: z.string().trim().min(1).max(500).optional(),
  })
  // 0117: el único caso de esta config que se RECHAZA en vez de alertar. No
  // es una política de la empresa, es un dato que se contradice a sí mismo:
  // con el mínimo por encima del máximo el stock estaría en falta Y excedido
  // al mismo tiempo, y las dos alertas saldrían juntas en cada movimiento.
  // Mismo criterio que bloquear un cambio de unidad con historial.
  .refine(
    (v) =>
      v.stock_minimo_urea_l === null ||
      v.stock_maximo_urea_l === null ||
      v.stock_minimo_urea_l < v.stock_maximo_urea_l,
    {
      message:
        "El stock mínimo de urea tiene que ser menor que el máximo -- con el mínimo más alto, el depósito estaría en falta y excedido a la vez",
      path: ["stock_minimo_urea_l"],
    }
  );

// ── Kardex del tanque ───────────────────────────────────────────────────
// Las dos fechas son OBLIGATORIAS: un kardex sin período no es un reporte,
// es un volcado de la tabla. Y el saldo corriente solo significa algo si
// alguien eligió desde dónde se cuenta.

const MAX_DIAS_KARDEX = 400;

export const kardexCombustibleSchema = z
  .object({
    desde: z.string().datetime({ offset: true }),
    hasta: z.string().datetime({ offset: true }),
  })
  .refine((v) => Date.parse(v.desde) <= Date.parse(v.hasta), {
    message: "La fecha de inicio tiene que ser anterior a la de fin",
    path: ["desde"],
  })
  .refine((v) => Date.parse(v.hasta) - Date.parse(v.desde) <= MAX_DIAS_KARDEX * 24 * 3600 * 1000, {
    // El kardex NO se pagina a propósito (el saldo corriente pierde
    // sentido en pedazos), así que el techo del período es lo único que
    // impide que un tanque con años de historial devuelva una respuesta
    // enorme. 400 días entran cómodos en un ejercicio contable de 12
    // meses más el margen de cierre.
    message: `El período no puede superar los ${MAX_DIAS_KARDEX} días`,
    path: ["hasta"],
  });

export type KardexCombustibleQuery = z.infer<typeof kardexCombustibleSchema>;

// ── Período de los historiales (lecturas, despachos, recepciones) ────────
// Acá las dos fechas son OPCIONALES, al revés que en el kardex, y no es una
// inconsistencia: el kardex arma un saldo corriente, que sin período no
// significa nada. Estos tres son listados paginados, y "sin filtro" --
// últimos N registros, del más reciente al más antiguo -- es exactamente lo
// que hacían hasta ahora y sigue siendo una consulta sana.
//
// Que sean opcionales es lo que hace que agregar el filtro no rompa a
// ningún llamador que ya exista, incluida una pantalla vieja abierta en un
// navegador que nunca mandó estas fechas.
//
// Tampoco llevan el techo de días del kardex: el que acota el tamaño de la
// respuesta acá es `pageSize`, que ya existe y se aplica siempre.
export const periodoHistorialCombustibleSchema = z
  .object({
    desde: z.string().datetime({ offset: true }).optional(),
    hasta: z.string().datetime({ offset: true }).optional(),
  })
  .refine((v) => !v.desde || !v.hasta || Date.parse(v.desde) <= Date.parse(v.hasta), {
    message: "La fecha de inicio tiene que ser anterior a la de fin",
    path: ["desde"],
  });

export type PeriodoHistorialCombustibleQuery = z.infer<typeof periodoHistorialCombustibleSchema>;

/** Regularizar vales del talonario que faltan (0185): la serie, los números elegidos y por qué.
 *  Con «otro» el detalle es obligatorio: sin él la regularización no explica nada. */
export const bajaValesCombustibleSchema = z
  .object({
    serie: z.string().trim().min(1, "Falta la serie").max(20),
    numeros: z.array(z.number().int().min(1)).min(1, "Elige al menos un vale").max(500),
    motivo: z.enum(["roto", "perdido", "mal_llenado", "otro"]),
    detalle: z.string().trim().max(300).optional(),
  })
  .refine((v) => new Set(v.numeros).size === v.numeros.length, {
    message: "Hay vales repetidos en la lista",
    path: ["numeros"],
  })
  .refine((v) => v.motivo !== "otro" || (v.detalle ?? "").length > 0, {
    message: "Con «Otro» hay que escribir el detalle",
    path: ["detalle"],
  });

export type BajaValesCombustibleInput = z.infer<typeof bajaValesCombustibleSchema>;

/** Deshacer la regularización de vales (0186): la serie, los números y por qué se deshace. */
export const deshacerBajaValesCombustibleSchema = z
  .object({
    serie: z.string().trim().min(1, "Falta la serie").max(20),
    numeros: z.array(z.number().int().min(1)).min(1, "Elige al menos un vale").max(500),
    motivo: z.string().trim().min(1, "Escribe por qué se deshace").max(300),
  })
  .refine((v) => new Set(v.numeros).size === v.numeros.length, {
    message: "Hay vales repetidos en la lista",
    path: ["numeros"],
  });

export type DeshacerBajaValesCombustibleInput = z.infer<typeof deshacerBajaValesCombustibleSchema>;

// GET /equipos/:equipoId/ultimo-medidor -- la lectura de la carga anterior de
// una unidad, para que el formulario calcule las horas abastecidas. `antes_de`
// es la fecha del despacho que se está cargando: con una fecha retroactiva, la
// "carga anterior" es la que quedó ANTES de esa fecha, no la más reciente.
export const ultimoMedidorEquipoQuerySchema = z.object({
  antes_de: z.string().datetime({ offset: true }).optional(),
});

export type UltimoMedidorEquipoQuery = z.infer<typeof ultimoMedidorEquipoQuerySchema>;

export type ConfigCombustibleInput = z.infer<typeof configCombustibleSchema>;

/** Quién usa tanquetas en la empresa (0229): un interruptor por perfil. Los tres son obligatorios y no hay
 *  campos de más: un PUT con uno solo apagaría los otros dos por descuido. */
export const tanquetasPorPerfilSchema = z
  .object({
    conductor_ruta: z.boolean(),
    conductor_mina: z.boolean(),
    operario: z.boolean(),
  })
  .strict();
export type TanquetasPorPerfilInput = z.infer<typeof tanquetasPorPerfilSchema>;

// ── Grifos externos (migrations/0063) ───────────────────────────────────
// Catálogo chico (3-4 típicos: PRIMAX, VELASQUEZ) -- reemplaza el texto
// libre `grifo_externo` de 0062 para poder engancharle un precio de forma
// confiable. Solo admin los da de alta (ver combustible.routes.ts).

// Los dos roles (migrations/0065): el mismo catálogo sirve para el grifo de
// ruta (Fase B) y para el proveedor que llena el tanque propio (Fase C). Una
// empresa que hace las dos cosas se marca con los dos y sigue siendo UNA ficha.
//
// `.default(true)` acá, requeridos en el schema de actualización de abajo:
// mismo criterio que `moneda`/`activo` en los tanques -- el POST completa lo
// que falte, el PUT reemplaza la fila entera y no admite omisiones.
// Tercer rol (migrations/0092): el proveedor de urea que el cliente
// confirmó como "aparte" de los grifos de combustible (pregunta 9). Mismo
// catálogo, un flag más -- un proveedor que vende las tres cosas sigue
// siendo UNA ficha. Default false: a diferencia de abastece_ruta/
// abastece_tanque (que asumían "sí" porque ya existía el dato viejo de
// grifo_externo para migrar), acá no hay ningún grifo existente que deba
// heredar este rol -- que se marque a mano, uno por uno.
export const crearGrifoCombustibleSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre del grifo es obligatorio").max(150),
  abastece_ruta: z.boolean().default(true),
  abastece_tanque: z.boolean().default(true),
  abastece_urea: z.boolean().default(false),
  // 0133: urea EXTERNA (compra en ruta). `abastece_urea` es la INTERNA (planta).
  abastece_urea_ruta: z.boolean().default(false),
  // 0160: RUC opcional, 11 dígitos. "" o ausente = sin RUC (null).
  ruc: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{11}$/.test(v), "El RUC debe tener 11 dígitos")
    .nullish()
    .transform((v) => (v ? v : null)),
});

export type CrearGrifoCombustibleInput = z.infer<typeof crearGrifoCombustibleSchema>;

export const actualizarGrifoCombustibleSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre del grifo es obligatorio").max(150),
  activo: z.boolean(),
  abastece_ruta: z.boolean(),
  abastece_tanque: z.boolean(),
  abastece_urea: z.boolean(),
  abastece_urea_ruta: z.boolean(),
});

export type ActualizarGrifoCombustibleInput = z.infer<typeof actualizarGrifoCombustibleSchema>;

// ── Precios de combustible (migrations/0063) ────────────────────────────
// Historial apilado -- nunca se pisa. Exactamente uno de combustible_id/
// grifo_id, mismo patrón que el destino polimórfico de un despacho.

/** Un mismo precio para varios tanques O varios proveedores de ruta, en una
 *  sola operación: o se cargan todos o no se carga ninguno. Cuando el
 *  combustible sube, entrar tanque por tanque deja a medias el cambio si se
 *  olvida uno. Nunca mezcla tanques con proveedores: es "venta interna" o
 *  "compra a un proveedor de ruta", no las dos a la vez. */
const TOPE_DESTINOS_PRECIO_MASIVO = 50;

/** El id es un INTEGER en Postgres: uno más grande reventaba con 500 en vez de
 *  un 400. Mismo tope que los ids de query de /precios/vigente. */
const ID_MAXIMO_INTEGER = 2147483647;

/** Desde cuándo rige un precio. Hacia atrás casi no hay tope (se carga el
 *  histórico 2025→hoy); hacia adelante, un año: más allá es un error de
 *  tipeo (2062 por 2026) que dejaría el precio "programado" para siempre. */
const PISO_VIGENCIA_PRECIO = "2000-01-01T00:00:00.000Z";
const TOPE_VIGENCIA_FUTURA_DIAS = 366;
const vigenteDesdePrecio = z
  .string()
  .datetime()
  .refine((v) => new Date(v).getTime() >= new Date(PISO_VIGENCIA_PRECIO).getTime(), {
    message: "La fecha de vigencia no puede ser anterior al año 2000",
  })
  .refine((v) => new Date(v).getTime() <= Date.now() + TOPE_VIGENCIA_FUTURA_DIAS * 86_400_000, {
    message: "La fecha de vigencia no puede estar a más de un año en el futuro",
  });

/** «Vigencia hasta» (opcional): un día, AAAA-MM-DD, del año 2000 en adelante y a lo sumo 20 años adelante.
 *  Es solo una alerta de vencimiento: no cambia cuál precio es el vigente (ver migración 0200). */
const vigenteHastaPrecio = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La vigencia hasta debe ser una fecha (AAAA-MM-DD)")
  .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), {
    message: "La vigencia hasta no es una fecha válida",
  })
  .refine((v) => v >= "2000-01-01" && v <= `${new Date().getUTCFullYear() + 20}-12-31`, {
    message: "La vigencia hasta está fuera de rango",
  });

/** El día (en Lima) de un instante: lo que la persona ve como «desde» de un precio. */
const diaEnLima = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date(iso));

/** La vigencia hasta no puede ser anterior al día en que el precio empieza a regir. */
function hastaNoAntesDeDesde(
  data: { vigente_desde?: string; vigente_hasta?: string },
  ctx: z.RefinementCtx
) {
  if (!data.vigente_hasta) return;
  const desde = diaEnLima(data.vigente_desde ?? new Date().toISOString());
  if (data.vigente_hasta < desde) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["vigente_hasta"],
      message: "La vigencia hasta no puede ser anterior a la fecha desde la que rige el precio",
    });
  }
}

export const crearPreciosCombustibleMasivoSchema = z
  .object({
    tipo_combustible: z.enum(TIPOS_COMBUSTIBLE),
    combustible_ids: z
      .array(z.number().int().positive().max(ID_MAXIMO_INTEGER))
      .min(1)
      .max(TOPE_DESTINOS_PRECIO_MASIVO)
      .optional(),
    grifo_ids: z
      .array(z.number().int().positive().max(ID_MAXIMO_INTEGER))
      .min(1)
      .max(TOPE_DESTINOS_PRECIO_MASIVO)
      .optional(),
    // Rango explícito: la columna es NUMERIC(10,4) y un valor fuera de ella o
    // redondeado a 0 reventaba con 500. El tope es el mismo que el precio de
    // urea por bulto. Un precio de 0.001 ya no cabe, y no es un precio real.
    precio_unitario: z.number().min(0.01).max(100_000),
    vigente_desde: vigenteDesdePrecio.optional(),
    vigente_hasta: vigenteHastaPrecio.optional(),
  })
  .superRefine((data, ctx) => {
    hastaNoAntesDeDesde(data, ctx);
    if ((data.combustible_ids !== undefined) === (data.grifo_ids !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["combustible_ids"],
        message: "El precio va a tanques o a proveedores de ruta, nunca los dos ni ninguno",
      });
      return;
    }
    const ids = data.combustible_ids ?? data.grifo_ids ?? [];
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [data.combustible_ids ? "combustible_ids" : "grifo_ids"],
        message: "Hay destinos repetidos en la lista",
      });
    }
  });

export type CrearPreciosCombustibleMasivoInput = z.infer<
  typeof crearPreciosCombustibleMasivoSchema
>;

/** Anular un precio mal cargado -- mismo criterio que
 *  anularLecturaCombustibleSchema: `motivo` obligatorio, la fila NUNCA se
 *  borra ni se edita. */
export const anularPrecioCombustibleSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la anulación es obligatorio").max(500),
});

export type AnularPrecioCombustibleInput = z.infer<typeof anularPrecioCombustibleSchema>;

// ── Precios de urea (migración 0121) ─────────────────────────────────────
// Por proveedor y presentación: cada grifo cobra distinto. Se apila con su
// vigencia, igual que los precios de combustible. El precio es POR BULTO,
// el número que trae la boleta ("S/ 50 la caja").
export const crearPrecioUreaSchema = z
  .object({
    grifo_id: z.number().int().positive(),
    presentacion: codigoPresentacionUrea,
    // Referencia libre ("Green 32", "AdBlue"): no hay reportes por marca.
    marca: z.string().trim().max(80).optional(),
    precio_por_bulto: z.number().positive().max(100_000),
    vigente_desde: z.string().datetime({ offset: true }).optional(),
    vigente_hasta: vigenteHastaPrecio.optional(),
  })
  .superRefine(hastaNoAntesDeDesde);

export type CrearPrecioUreaInput = z.infer<typeof crearPrecioUreaSchema>;

// ── Recepciones (Fase C, ver migrations/0064) ───────────────────────────
// Cuánto ENTRA al tanque propio y a qué costo -- lo único que escribe
// `combustible.costo_promedio`. Una compra en grifo de ruta NO pasa por
// acá: eso ya es un despacho con origen='compra_externa' (Fase B).

const TIPOS_DOCUMENTO_RECEPCION = ["factura", "guia_remision"] as const;

export const crearRecepcionCombustibleSchema = z
  .object({
    // Mismo mecanismo que lecturas y despachos. Acá NO es por la cola
    // offline (una recepción se carga en planta, con red -- ver
    // registry.ts), sino por el doble clic: el modal lo genera al abrirse,
    // así dos envíos del mismo formulario no crean dos recepciones y, de
    // paso, no duplican el recálculo del costo promedio.
    cliente_uuid: z.string().uuid().optional(),

    // Migración 0092. Default 'combustible' -- mismo criterio que en
    // crearDespachoCombustibleSchema.
    producto: z.enum(PRODUCTOS_DESPACHO).default("combustible"),

    // combustible_id es obligatorio SOLO para producto='combustible' -- una
    // recepción de combustible sin tanque no existe (0064). Para urea NO
    // aplica: no hay tanque de urea que descontar (ver 0092).
    combustible_id: z.number().int().positive().optional(),
    // El grifo/proveedor SIEMPRE va por catálogo, para los dos productos --
    // alta previa obligatoria, nunca texto libre. Para urea es el
    // proveedor "aparte" que el cliente confirmó (pregunta 9), marcado con
    // `abastece_urea`.
    grifo_id: z.number().int().positive(),
    // La compra de cisterna a la que corresponde esta descarga (0173). Opcional: sin ella la
    // recepción es la de siempre. Solo combustible.
    compra_id: z.number().int().positive().optional(),

    // Litros, para combustible. Para urea el servidor lo calcula (ver
    // presentacion/cantidad_bultos abajo), así que queda opcional acá.
    // Mínimo una milésima, igual que en el despacho (ver allá).
    cantidad: z.number().min(0.001).refine(hastaTresDecimales, MSG_TRES_DECIMALES).optional(),
    // Obligatorio salvo en la urea con renglones, donde cada renglón trae el
    // suyo (ver `lineas`).
    costo_unitario: z.number().positive().optional(),

    // Solo producto='urea' -- mismo mecanismo que en el despacho: el
    // factor de conversión lo resuelve el servidor, nunca el cliente.
    presentacion: codigoPresentacionUrea.optional(),
    cantidad_bultos: z.number().int().positive().optional(),

    // Urea (0131): una factura con "20 cajas + 40 bolsas" es UNA entrada con
    // dos renglones, cada uno con su precio por bulto tal como figura en la
    // factura. La forma de una sola presentación se sigue aceptando y el
    // .transform() la convierte en un renglón.
    lineas: z
      .array(
        z.object({
          presentacion: codigoPresentacionUrea,
          cantidad_bultos: z.number().int().positive(),
          costo_unitario: z.number().positive(),
        })
      )
      .min(1, "la entrada necesita al menos un renglón")
      .max(10, "una entrada no puede tener más de 10 renglones")
      .optional(),

    // Opcionales acá porque la obligatoriedad NO es fija: depende de
    // `combustible.requiere_documento` de ESE tanque, un dato de otra fila
    // que Zod no puede consultar. La exige el service; este schema solo
    // valida la coherencia del par (los dos o ninguno).
    tipo_documento: z.enum(TIPOS_DOCUMENTO_RECEPCION).optional(),
    numero_documento: z.string().trim().min(1).max(100).optional(),

    // Cuándo entró físicamente. Opcional: sin dato, el service usa now() --
    // mismo criterio que despachado_en/leido_en/vigente_desde.
    //
    // El tope de fecha futura faltaba, y era el único de los tres que no lo
    // tenía (5ª auditoría: se aceptó una recepción a +400 días). Una entrega
    // futura sale de todos los tramos hasta que llegue esa fecha y, peor,
    // deja el ciclo sin punto de arranque. El margen de 1 hora es el mismo de
    // despachado_en/leido_en: cubre el reloj desfasado del dispositivo.
    recibido_en: fechaDeUnHecho("La fecha de la recepción no puede ser futura").optional(),

    // Migración 0110. Solo tiene sentido en el reintento: la primera vez que
    // una recepción no cabe en un tanque en modo 'flexible', la API responde
    // 409 con el detalle y NO guarda nada. Quien tiene el permiso "decidir
    // excedente" reparte el excedente y reenvía el MISMO payload con esto:
    // `cantidad` sigue siendo lo que entregó la cisterna (lo de la factura) y
    // el servidor guarda en el tanque lo que cabe. Las líneas suman
    // exactamente el excedente.
    reparto_excedente: z
      .array(
        z
          .object({
            // 'cisterna' (0168): se queda en la cisterna del proveedor y se
            // reparte después, con despachos de excedente.
            destino: z.enum(["cubeta", "equipo", "devolucion", "cisterna"]),
            // Mínimo una milésima, igual que en el despacho (ver allá).
            cantidad: z.number().min(0.001).refine(hastaTresDecimales, MSG_TRES_DECIMALES),
            equipo_id: z.number().int().positive().optional(),
            // La unidad escrita a mano (0195), en lugar de una registrada: solo con destino 'equipo'.
            placa_sin_alta: z
              .string()
              .trim()
              .transform(normalizarPlaca)
              .pipe(
                z.string().min(3, "La placa tiene que tener al menos 3 letras o números").max(20)
              )
              .optional(),
            // A cuál tanqueta va una línea de 'cubeta' (0111).
            tanqueta_id: z.number().int().positive().optional(),
            // 0140: para qué unidad va esa tanqueta, con su vale. Van los tres
            // o ninguno.
            tanqueta_equipo_id: z.number().int().positive().max(2147483647).optional(),
            serie_talonario: serieDelTalonario().optional(),
            n_vale: z.number().int().positive().max(2147483647).optional(),
            observaciones: z.string().trim().max(300).optional(),
          })
          .superRefine((l, ctx) => {
            if (
              (l.destino === "equipo") !==
              (l.equipo_id !== undefined || l.placa_sin_alta !== undefined)
            ) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["equipo_id"],
                message:
                  "la unidad (equipo_id o placa_sin_alta) va si y solo si el destino es 'equipo'",
              });
            }
            if (l.equipo_id !== undefined && l.placa_sin_alta !== undefined) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["placa_sin_alta"],
                message: "Elige la unidad de la lista o escribe su placa, no las dos",
              });
            }
            if ((l.destino === "cubeta") !== (l.tanqueta_id !== undefined)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["tanqueta_id"],
                message: "tanqueta_id va si y solo si el destino es 'cubeta'",
              });
            }
            const conUnidad = [
              l.tanqueta_equipo_id !== undefined,
              l.serie_talonario !== undefined,
              l.n_vale !== undefined,
            ];
            if (conUnidad.some(Boolean) && !conUnidad.every(Boolean)) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["tanqueta_equipo_id"],
                message: "unidad, serie del talonario y n° de vale van juntos o ninguno",
              });
            }
            if (conUnidad.some(Boolean) && l.destino !== "cubeta") {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["tanqueta_equipo_id"],
                message: "la unidad y el vale solo aplican a una línea de 'cubeta'",
              });
            }
          })
      )
      .min(1)
      .max(50)
      .optional(),

    // El precinto NUEVO de cada punto que se abrió para recibir (0095). Los
    // puntos marcados "se abre en recepción" lo exigen; lo valida el
    // servicio, que ve los puntos del tanque.
    precintos: z
      .array(
        z.object({
          punto_id: z.number().int().positive(),
          numero: z.string().trim().min(1).max(40),
        })
      )
      .max(20)
      .optional(),
  })
  .superRefine((data, ctx) => {
    // Espejo del CHECK combustible_recepciones_documento_check (0064): un
    // número sin tipo no dice qué documento es, y un tipo sin número no
    // sirve para encontrar el papel.
    const tieneTipo = data.tipo_documento !== undefined;
    const tieneNumero = data.numero_documento !== undefined;
    if (tieneTipo !== tieneNumero) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["numero_documento"],
        message: "Mandá tipo_documento y numero_documento juntos, o ninguno de los dos",
      });
    }

    if (data.producto === "urea") {
      if (data.compra_id !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["compra_id"],
          message: "compra_id no aplica a una recepción de urea",
        });
      }
      if (data.combustible_id !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["combustible_id"],
          message: "combustible_id no aplica a una recepción de urea -- no hay tanque que llenar",
        });
      }
      if (data.lineas !== undefined) {
        if (
          data.presentacion !== undefined ||
          data.cantidad_bultos !== undefined ||
          data.costo_unitario !== undefined
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lineas"],
            message:
              "con renglones, la presentación, la cantidad y el precio van en cada renglón, no sueltos",
          });
        }
        const codigos = data.lineas.map((l) => l.presentacion);
        if (new Set(codigos).size !== codigos.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lineas"],
            message: "la misma presentación aparece en dos renglones -- súmalos en uno",
          });
        }
      } else {
        if (data.presentacion === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["presentacion"],
            message: "presentacion es obligatoria para una recepción de urea",
          });
        }
        if (data.cantidad_bultos === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["cantidad_bultos"],
            message: "cantidad_bultos es obligatoria para una recepción de urea",
          });
        }
        if (data.costo_unitario === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["costo_unitario"],
            message: "el costo por bulto de la factura es obligatorio",
          });
        }
      }
      if (data.cantidad !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cantidad"],
          message: "cantidad no aplica a una recepción de urea -- se calcula de cantidad_bultos",
        });
      }
    } else {
      if (data.combustible_id === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["combustible_id"],
          message: "combustible_id es obligatorio para una recepción de combustible",
        });
      }
      if (data.cantidad === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cantidad"],
          message: "cantidad es obligatoria para una recepción de combustible",
        });
      }
      if (
        data.presentacion !== undefined ||
        data.cantidad_bultos !== undefined ||
        data.lineas !== undefined
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["presentacion"],
          message: "presentacion/cantidad_bultos/lineas solo aplican a una recepción de urea",
        });
      }
      if (data.costo_unitario === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["costo_unitario"],
          message: "costo_unitario es obligatorio para una recepción de combustible",
        });
      }
    }
  })
  // La entrada de urea SIEMPRE llega al servicio con renglones (0131): la
  // forma de una sola presentación es un renglón.
  .transform((data) => {
    if (data.producto !== "urea" || data.lineas !== undefined) return data;
    return {
      ...data,
      lineas: [
        {
          presentacion: data.presentacion!,
          cantidad_bultos: data.cantidad_bultos!,
          costo_unitario: data.costo_unitario!,
        },
      ],
      presentacion: undefined,
      cantidad_bultos: undefined,
      costo_unitario: undefined,
    };
  });

export type CrearRecepcionCombustibleInput = z.infer<typeof crearRecepcionCombustibleSchema>;

/** Anular una recepción mal cargada -- mismo criterio que lecturas y
 *  precios: `motivo` obligatorio, la fila NUNCA se borra ni se edita. Al
 *  anularla, el costo promedio del tanque se recalcula sin ella (ver
 *  CombustibleRepository.recalcularCostoPromedio). */
/** VALIDAR una recepción contra la guía (5ª auditoría, migración 0088).
 *
 *  Lo que se escribe acá es la cantidad que dice el DOCUMENTO del proveedor,
 *  no la que cargó quien recibió: son dos testigos distintos del mismo hecho,
 *  y el control existe justamente porque antes había uno solo. El formulario
 *  no muestra la cantidad registrada hasta después de guardar, para que
 *  validar sea escribir lo que dice el papel y no confirmar un número.
 *
 *  `cantidad_documento` va sin default y sin "confirmar sin número": validar
 *  sin leer la guía no es validar. */
export const validarRecepcionCombustibleSchema = z.object({
  cantidad_documento: z.number().positive(),
});

export type ValidarRecepcionCombustibleInput = z.infer<typeof validarRecepcionCombustibleSchema>;

export const anularRecepcionCombustibleSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la anulación es obligatorio").max(500),
});

export type AnularRecepcionCombustibleInput = z.infer<typeof anularRecepcionCombustibleSchema>;

// ── Catálogo de presentaciones de urea (migración 0116) ──────────────────
// Los litros por bulto dejaron de ser una constante del código. El motivo y
// las alternativas descartadas están en docs/architecture/urea-industrial.md
// y en el encabezado de la migración.

/** El `codigo` NO se puede cambiar una vez creado: es lo que queda escrito
 *  en cada movimiento (`combustible_despachos.presentacion`), y es la mitad
 *  de la clave foránea. Renombrarlo rompería el vínculo de todo el historial
 *  que lo usa -- por eso el PUT recibe solo lo editable. Para "renombrar"
 *  una presentación se cambia su `nombre`, que es lo que ve el usuario. */
export const crearPresentacionUreaSchema = z.object({
  codigo: codigoPresentacionUrea,
  nombre: z.string().trim().min(1, "El nombre es obligatorio").max(60),
  // Mismo techo que el CHECK de la migración: un IBC industrial son 1.000 L,
  // así que 2.000 cubre cualquier envase real. Sin techo, un dedo de más
  // (200 en vez de 20) multiplica por diez todo el stock declarado.
  litros: z.number().positive().max(2000),
  es_referencia: z.boolean().default(false),
});

export type CrearPresentacionUreaInput = z.infer<typeof crearPresentacionUreaSchema>;

/** Los litros de un envase con movimientos NO se cambian, y uno con stock no
 *  se desactiva: el service lo rechaza con 409 (ver actualizarPresentacionUrea).
 *  El motivo es obligatorio solo para cambiar los litros (envase sin uso) o
 *  desactivar -- lo exige el service, porque depende del estado anterior.
 *  Renombrar o elegir el envase principal no lo pide. */
export const actualizarPresentacionUreaSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre es obligatorio").max(60),
  litros: z.number().positive().max(2000),
  es_referencia: z.boolean(),
  activa: z.boolean(),
  motivo: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((m) => (m ? m : undefined)),
});

export type ActualizarPresentacionUreaInput = z.infer<typeof actualizarPresentacionUreaSchema>;

/** Eliminar un envase que nunca se usó. El motivo es obligatorio: la fila
 *  desaparece, y la bitácora es lo único que queda de por qué. */
export const eliminarPresentacionUreaSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo para eliminar el envase es obligatorio").max(500),
});

export type EliminarPresentacionUreaInput = z.infer<typeof eliminarPresentacionUreaSchema>;

/** Corregir los litros de un envase con historial (0130): el mismo cuerpo
 *  para la vista previa y para aplicar. El motivo lo exige el service solo al
 *  aplicar: la vista previa se pide antes de escribirlo. */
export const corregirLitrosUreaSchema = z.object({
  // Dos decimales, como la columna del catálogo: con 3.785 las filas se
  // calcularían con un número y el factor se guardaría redondeado a 3.79, y
  // el CHECK `cantidad = bultos × factor` rechazaría la corrección.
  litros: z
    .number()
    .positive()
    .max(2000)
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
      message: "Los litros por bulto van con dos decimales como máximo",
    }),
  motivo: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((m) => (m ? m : undefined)),
});

export type CorregirLitrosUreaInput = z.infer<typeof corregirLitrosUreaSchema>;

// ── Conteo físico de urea (migración 0092) ───────────────────────────────
// El reemplazo de la varilla: combustible se mide con una regla, urea se
// cuenta en cajas/bolsas/baldes. Es el único acto que le da al inventario
// de urea una contraparte FÍSICA -- sin esto, un stock que solo sale de
// restar movimientos nunca se puede contradecir a sí mismo.
export const crearConteoUreaSchema = z
  .object({
    cliente_uuid: z.string().uuid().optional(),
    // El que carga el conteo cuenta bultos, no litros -- igual que un vale.
    // El factor de conversión lo resuelve el servidor (ver FACTOR_LITROS_UREA),
    // nunca el cliente.
    //
    // Un almacén real tiene "1 caja + 2 bolsas": el conteo es lo que hay en
    // TOTAL, así que lleva un renglón por presentación. Contar solo una y
    // compararla contra el stock completo producía descuadres falsos. La forma
    // de UNA presentación (presentacion + cantidad_bultos sueltos) se sigue
    // aceptando y se convierte en un renglón.
    presentacion: codigoPresentacionUrea.optional(),
    cantidad_bultos: z.number().int().nonnegative().optional(),
    lineas: z
      .array(
        z.object({
          presentacion: codigoPresentacionUrea,
          cantidad_bultos: z.number().int().nonnegative(),
        })
      )
      .min(1, "el conteo necesita al menos un renglón")
      .max(10, "un conteo no puede tener más de 10 renglones")
      .optional(),
    // Cuándo se hizo el conteo físico -- mismo criterio que leido_en/
    // despachado_en/recibido_en: opcional, el service usa now() sin dato, y
    // no puede ser futuro (el margen de 1h cubre el reloj del dispositivo).
    contado_en: fechaDeUnHecho("La fecha del conteo no puede estar en el futuro").optional(),
    observaciones: z.string().trim().max(500).optional(),
    // 0132: la urea que no está en un envase entero -- una caja abierta, una
    // bolsa rota. Suma a lo contado en litros. Sin el campo, el que cuenta
    // tenía que elegir entre no contarla (faltante falso) o contarla entera
    // (sobrante falso).
    // Dos decimales, como la columna: con más, la base redondearía en
    // silencio y el contado no sería lo que se escribió.
    suelto_litros: z
      .number()
      .nonnegative()
      .max(100000)
      .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
        message: "El suelto va en litros con dos decimales como máximo",
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.lineas !== undefined) {
      if (data.presentacion !== undefined || data.cantidad_bultos !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lineas"],
          message: "con renglones, la presentación y la cantidad van en cada renglón, no sueltas",
        });
      }
      const codigos = data.lineas.map((l) => l.presentacion);
      if (new Set(codigos).size !== codigos.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lineas"],
          message: "la misma presentación aparece en dos renglones -- sumalos en uno",
        });
      }
    } else if (data.presentacion === undefined || data.cantidad_bultos === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lineas"],
        message: "el conteo necesita sus renglones (presentación y cantidad contada)",
      });
    }
  })
  .transform((data) => ({
    ...data,
    lineas: data.lineas ?? [
      { presentacion: data.presentacion!, cantidad_bultos: data.cantidad_bultos! },
    ],
  }));

export type CrearConteoUreaInput = z.infer<typeof crearConteoUreaSchema>;

export const anularConteoUreaSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la anulación es obligatorio").max(500),
});

export type AnularConteoUreaInput = z.infer<typeof anularConteoUreaSchema>;

// ── Precintos numerados (migrations/0095) ─────────────────────────────────

/** Alta de un punto precintado: nace CON su primer precinto. Un punto sin
 *  precinto registrado no se puede verificar, así que no tiene sentido
 *  crearlo vacío. */
export const crearPuntoPrecintoSchema = z.object({
  nombre: z.string().trim().min(1).max(60),
  se_abre_en_recepcion: z.boolean().default(false),
  numero: z.string().trim().min(1).max(40),
});

export type CrearPuntoPrecintoInput = z.infer<typeof crearPuntoPrecintoSchema>;

/** Cambio de precinto FUERA de una recepción: mantenimiento, sello roto,
 *  corrección de un número mal tipeado. Motivo obligatorio: es la puerta que
 *  usaría el que roba, y lo único que la distingue es la explicación. */
export const cambiarPrecintoSchema = z.object({
  numero: z.string().trim().min(1).max(40),
  motivo: z.string().trim().min(1, "El motivo del cambio es obligatorio").max(500),
  colocado_en: fechaDeUnHecho("La fecha del cambio no puede ser futura").optional(),
});

export type CambiarPrecintoInput = z.infer<typeof cambiarPrecintoSchema>;

/** Dejar de vigilar un punto. No se borra: queda con su historia y el
 *  motivo, y cuenta como aflojar la vigilancia. */
export const bajaPuntoPrecintoSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la baja es obligatorio").max(500),
});

export type BajaPuntoPrecintoInput = z.infer<typeof bajaPuntoPrecintoSchema>;

// ── Surtidores (migración 0098) ───────────────────────────────────────────

export const crearSurtidorSchema = z.object({
  grifo_interno_id: z.number().int().positive(),
  nombre: z.string().trim().min(1).max(80),
  usa_totalizador: z.boolean().default(false),
  totalizador_tolerancia: z.number().min(0).max(1000).default(1),
});

export type CrearSurtidorInput = z.infer<typeof crearSurtidorSchema>;

/** Todo opcional: omitir un campo lo conserva. `motivo` es obligatorio
 *  cuando el cambio apaga el totalizador (lo decide el controller, que sabe
 *  cómo estaba). */
export const actualizarSurtidorSchema = z.object({
  nombre: z.string().trim().min(1).max(80).optional(),
  usa_totalizador: z.boolean().optional(),
  totalizador_tolerancia: z.number().min(0).max(1000).optional(),
  motivo: z.string().trim().min(1).max(500).optional(),
});

export type ActualizarSurtidorInput = z.infer<typeof actualizarSurtidorSchema>;

export const conectarSurtidorSchema = z.object({
  combustible_id: z.number().int().positive(),
  motivo: z.string().trim().min(1, "El motivo es obligatorio").max(500),
});

export type ConectarSurtidorInput = z.infer<typeof conectarSurtidorSchema>;

/** Desconectar, dar de baja o reactivar: sin decir por qué no deja rastro. */
export const motivoSurtidorSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo es obligatorio").max(500),
});

export type MotivoSurtidorInput = z.infer<typeof motivoSurtidorSchema>;

/** Calibración del contómetro (0108): los TRES campos van siempre juntos y
 *  SE PISAN enteros, nunca se combinan con COALESCE -- a diferencia de
 *  actualizarSurtidorSchema, acá "no mandar un campo" también significa
 *  "bórralo", porque es la única forma de que el tenant pueda limpiar un
 *  certificado vencido sin dejar basura de uno viejo. */
export const calibracionSurtidorSchema = z.object({
  emp_pct: z.number().min(0).max(20).nullable().default(null),
  certificado: z.string().trim().min(1).max(80).nullable().default(null),
  vence: z.string().date().nullable().default(null),
});

export type CalibracionSurtidorInput = z.infer<typeof calibracionSurtidorSchema>;

// ── Tanquetas / cubetas (migración 0111) ─────────────────────────────────

export const crearTanquetaSchema = z.object({
  grifo_interno_id: z.number().int().positive(),
  // Sin código, el servidor asigna el siguiente (TQT-001...).
  codigo: z.string().trim().min(1).max(30).optional(),
  capacidad: z
    .number()
    .positive()
    .max(100000)
    .refine(hastaTresDecimales, MSG_TRES_DECIMALES)
    .default(280),
});

export type CrearTanquetaInput = z.infer<typeof crearTanquetaSchema>;

export const actualizarTanquetaSchema = z.object({
  codigo: z.string().trim().min(1).max(30).optional(),
  capacidad: z
    .number()
    .positive()
    .max(100000)
    .refine(hastaTresDecimales, MSG_TRES_DECIMALES)
    .optional(),
  activa: z.boolean().optional(),
  motivo: z.string().trim().min(1).max(500).optional(),
});

export type ActualizarTanquetaInput = z.infer<typeof actualizarTanquetaSchema>;

// Asignar la tanqueta a la unidad que la lleva (0139), con su vale (0141).
export const asignarTanquetaSchema = z.object({
  equipo_id: z.number().int().positive().max(2147483647),
  // 0141: el vale de esta salida a la unidad, obligatorio al asignar o reasignar.
  serie_talonario: serieDelTalonario(),
  n_vale: z.number().int().positive().max(2147483647),
});
export type AsignarTanquetaInput = z.infer<typeof asignarTanquetaSchema>;

// Retorno de la tanqueta al grifero (0143): el saldo que vio en pantalla, el que
// de verdad volvió y, si no coinciden, por qué. `destino`: "reserva" (el saldo se
// queda en la tanqueta), "pozo" (vuelve a un tanque de su sede: pide `tanque_id`)
// "tanqueta" (pasa a otra tanqueta de la sede: pide `tanqueta_destino_id`) o "unidad"
// (sigue con otra unidad: pide `equipo_id` y el vale de esa salida, como al asignar).
export const retornoTanquetaSchema = z
  .object({
    saldo_calculado: z.number().positive().max(100000),
    saldo_validado: z.number().min(0).max(100000).refine(hastaTresDecimales, MSG_TRES_DECIMALES),
    motivo: z.string().trim().max(500).optional(),
    destino: z.enum(["reserva", "pozo", "tanqueta", "unidad"]),
    tanque_id: z.number().int().positive().optional(),
    tanqueta_destino_id: z.number().int().positive().optional(),
    equipo_id: z.number().int().positive().max(2147483647).optional(),
    serie_talonario: serieDelTalonario().optional(),
    n_vale: z.number().int().positive().max(2147483647).optional(),
  })
  .superRefine((d, ctx) => {
    const falta = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (d.destino === "pozo" && d.tanque_id === undefined)
      falta("tanque_id", "Elige el tanque del pozo");
    if (d.destino !== "pozo" && d.tanque_id !== undefined) {
      falta("tanque_id", "Solo un saldo que vuelve al pozo lleva tanque");
    }
    if (d.destino === "tanqueta" && d.tanqueta_destino_id === undefined) {
      falta("tanqueta_destino_id", "Elige la tanqueta que recibe el saldo");
    }
    if (d.destino !== "tanqueta" && d.tanqueta_destino_id !== undefined) {
      falta("tanqueta_destino_id", "Solo un saldo que pasa a otra tanqueta lleva tanqueta");
    }
    if (d.destino === "unidad") {
      if (d.equipo_id === undefined) falta("equipo_id", "Elige la unidad que se la lleva");
      if (d.serie_talonario === undefined)
        falta("serie_talonario", "La serie del vale es obligatoria");
      if (d.n_vale === undefined) falta("n_vale", "El número del vale es obligatorio");
    } else if (
      d.equipo_id !== undefined ||
      d.serie_talonario !== undefined ||
      d.n_vale !== undefined
    ) {
      falta("equipo_id", "Solo un saldo que pasa a otra unidad lleva unidad y vale");
    }
  });
export type RetornoTanquetaInput = z.infer<typeof retornoTanquetaSchema>;

// El grifero devuelve al tanque (pozo) lo que sobra de una tanqueta que no va con ninguna unidad
// (0178): todo el saldo o la parte que quiera, en galones, y a qué tanque. El motivo es opcional.
export const devolverTanquetaAlPozoSchema = z.object({
  cantidad: z
    .number()
    .min(0.001, "La cantidad debe ser mayor que cero")
    .max(100000)
    .refine(hastaTresDecimales, MSG_TRES_DECIMALES),
  tanque_id: z.number().int().positive().max(2147483647),
  motivo: z.string().trim().max(500).optional(),
});
export type DevolverTanquetaAlPozoInput = z.infer<typeof devolverTanquetaAlPozoSchema>;

// Lo que queda en la cisterna se pasa a un tanque con espacio (0169). `cantidad`
// está en la unidad del tanque; el servidor valida saldo, sede, producto y capacidad.
export const trasladarCisternaSchema = z.object({
  cliente_uuid: z.string().uuid().optional(),
  linea_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  combustible_id: z.number().int().positive().max(2147483647),
  // En milésimas: la columna es NUMERIC(14,3) y su CHECK pide cantidad > 0. Sin esto,
  // 0.0004 se redondeaba a 0.000 y salía como 500 (que una cola sin señal reintenta), y 10.0005
  // se guardaba como 10.001 después de validar el saldo y el espacio con 10.0005.
  cantidad: z.number().positive().multipleOf(0.001).max(10_000_000),
});
export type TrasladarCisternaInput = z.infer<typeof trasladarCisternaSchema>;

// Pestaña "Cisternas": "saldo" son las que todavía tienen combustible; "historial", las vaciadas
// y las de una recepción anulada. El proveedor filtra por su id en el catálogo de grifos externos.
export const cisternasListadoQuerySchema = z.object({
  estado: z.enum(["saldo", "historial"]).default("saldo"),
  proveedor_id: z.coerce.number().int().positive().max(2147483647).optional(),
});
export type CisternasListadoQuery = z.infer<typeof cisternasListadoQuerySchema>;

// ── Viajes (0123) ──────────────────────────────────────────────────────────
const fechaHora = z.string().datetime({ offset: true });
/** Una hora que escribe la oficina o una carga retroactiva (no la marca del celular, que el
 *  servicio acota a 7 días): no puede ser de hace más de un año. El futuro lo valida cada
 *  servicio con su propio mensaje. */
const fechaHoraNoMuyAntigua = fechaHora.refine(
  (valor) => new Date(valor).getTime() >= Date.now() - MAXIMO_PASADO_MS,
  { message: "La fecha no puede ser de hace más de un año" }
);
const medidor = z.number().min(0).max(99999999).nullable().optional();
const motivo = z.string().trim().min(3).max(500);

// Los caracteres de ancho cero (y el guion blando) no se ven pero cuentan para el índice único de
// nombres: "Lima" y "Lima\u200B" serían dos lugares que nadie distingue. Se quitan antes de
// validar; el texto se normaliza (NFC) para que "é" sea siempre la misma "é".
const sinInvisibles = (v: string) =>
  v.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "").normalize("NFC");
// Los de control (el byte NUL tumba la consulta con 500) no son texto de un lugar.
const sinControl = (v: string) =>
  ![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const textoDeLugar = (min: number, max: number) =>
  z
    .string()
    .transform(sinInvisibles)
    .pipe(z.string().trim().min(min).max(max).refine(sinControl, "Caracteres no permitidos"));
const nombreDeLugar = textoDeLugar(1, 80);
// Los tipos de siempre; el tipo es libre: uno de estos o el que escriba la persona (hasta 30 caracteres,
// de 2 en adelante). Se guarda sin espacios de más y en minúsculas: «Mina» y «mina » son el mismo tipo.
export const TIPOS_DE_LUGAR = ["mina", "ciudad", "abastecimiento"] as const;
const tipoDeLugar = z
  .string()
  .transform(sinInvisibles)
  .pipe(
    z
      .string()
      .transform((v) => v.replace(/\s+/g, " ").trim().toLowerCase())
      .pipe(z.string().min(2).max(30).refine(sinControl, "Caracteres no permitidos"))
  );
// Vacío = sin ubicación (el formulario manda "" cuando se borra el campo).
const ubicacionDeLugar = textoDeLugar(0, 120)
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

// El punto del lugar en el mapa: grados decimales. Van juntos (los dos o ninguno); null los borra.
const latitudDeLugar = z.number().min(-90).max(90).nullable().optional();
const longitudDeLugar = z.number().min(-180).max(180).nullable().optional();
const MENSAJE_PUNTO = "La latitud y la longitud van juntas: manda las dos o ninguna";
const puntoCompleto = (d: { latitud?: number | null; longitud?: number | null }) =>
  (d.latitud === undefined) === (d.longitud === undefined) &&
  (d.latitud == null) === (d.longitud == null);

export const crearLugarSchema = z
  .object({
    nombre: nombreDeLugar,
    // Opcional (sin tipo = null): la API y la pantalla permiten crear un lugar solo con nombre.
    tipo: tipoDeLugar.nullable().optional(),
    ubicacion: ubicacionDeLugar,
    latitud: latitudDeLugar,
    longitud: longitudDeLugar,
  })
  .refine(puntoCompleto, { message: MENSAJE_PUNTO });
export type CrearLugarInput = z.infer<typeof crearLugarSchema>;

export const editarLugarSchema = z
  .object({
    nombre: nombreDeLugar.optional(),
    tipo: tipoDeLugar.nullable().optional(),
    ubicacion: ubicacionDeLugar,
    latitud: latitudDeLugar,
    longitud: longitudDeLugar,
    activo: z.boolean().optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), {
    message: "No hay nada que cambiar",
  })
  .refine(puntoCompleto, { message: MENSAJE_PUNTO });
export type EditarLugarInput = z.infer<typeof editarLugarSchema>;

const toleranciaDesfase = z.number().int().min(0).max(240);

export const crearViajeSchema = z
  .object({
    // La unidad registrada (Flota) o, sin ella, la placa escrita a mano (0193): una de las dos.
    equipo_id: z.number().int().positive().optional(),
    placa_sin_alta: z
      .string()
      .trim()
      .transform(normalizarPlaca)
      .pipe(z.string().min(3, "La placa tiene que tener al menos 3 letras o números").max(20))
      .optional(),
    conductor_nombre: z.string().trim().max(150).nullable().optional(),
    conductor_dni: z.string().trim().max(15).nullable().optional(),
    // El relevo se elige al programar (no es fijo por unidad) y `sale` dice quién sale manejando.
    relevo_dni: z.string().trim().min(1).max(15).nullable().optional(),
    sale: z.enum(["titular", "relevo"]).optional(),
    origen_id: z.number().int().positive().optional(),
    destino_id: z.number().int().positive().optional(),
    // El recorrido completo: A → B → A o A → B → C → A. Sin esto el viaje es
    // origen → destino (dos paradas).
    paradas: z
      .array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
      .min(2)
      .max(10)
      .optional(),
    // Sin salida el viaje queda PROGRAMADO: la hora la pone el servidor cuando
    // alguien lo inicia. Con salida es un registro retroactivo (viaje ya hecho).
    inicio_en: fechaHoraNoMuyAntigua.optional(),
    fin_en: fechaHoraNoMuyAntigua.nullable().optional(),
    medidor_inicio: medidor,
    medidor_fin: medidor,
    // Cuándo debería salir (opcional) y cuántos minutos de diferencia se aceptan: con ellas se
    // dice "salió 10 min tarde". Solo en un viaje por salir.
    salida_programada_en: fechaHora.nullable().optional(),
    desfase_tolerancia_min: toleranciaDesfase.optional(),
    observaciones: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((v) => (v.equipo_id === undefined) !== (v.placa_sin_alta === undefined), {
    message: "Elige la unidad de la lista o escribe su placa, no las dos",
    path: ["equipo_id"],
  })
  .refine((v) => v.sale !== "relevo" || Boolean(v.relevo_dni), {
    message: "Para que salga el relevo hay que elegir al relevo",
    path: ["sale"],
  })
  .refine((v) => v.paradas || (v.origen_id !== undefined && v.destino_id !== undefined), {
    message: "Falta el origen y el destino, o las paradas del recorrido",
    path: ["paradas"],
  })
  .refine((v) => v.paradas || v.origen_id !== v.destino_id, {
    message: "El origen y el destino tienen que ser distintos",
    path: ["destino_id"],
  })
  .refine((v) => !v.paradas || v.paradas.every((p, i) => i === 0 || p !== v.paradas![i - 1]), {
    message: "Dos paradas seguidas tienen que ser distintas",
    path: ["paradas"],
  })
  .refine(
    (v) =>
      !v.paradas ||
      ((v.origen_id === undefined || v.origen_id === v.paradas[0]) &&
        (v.destino_id === undefined || v.destino_id === v.paradas[1])),
    {
      message: "El origen y el destino tienen que ser la primera y la segunda parada",
      path: ["paradas"],
    }
  )
  .refine((v) => v.inicio_en || (!v.fin_en && v.medidor_inicio == null && v.medidor_fin == null), {
    message: "Un viaje programado no lleva llegada ni medidores: se cargan al iniciarlo",
    path: ["inicio_en"],
  })
  .refine((v) => !v.fin_en || !v.inicio_en || Date.parse(v.fin_en) > Date.parse(v.inicio_en), {
    message: "La llegada tiene que ser posterior a la salida",
    path: ["fin_en"],
  });
export type CrearViajeInput = z.infer<typeof crearViajeSchema>;

// Hora manual (la oficina marca por alguien que se olvidó): pide motivo. Sin
// hora, la pone el servidor.
const conMotivoSiHoraManual = <T extends { motivo?: string }>(
  v: T,
  hora: string | undefined | null
) => !hora || (v.motivo?.length ?? 0) >= 3;
const MENSAJE_MOTIVO_HORA = {
  message: "Poner la hora a mano pide un motivo",
  path: ["motivo"],
};

export const iniciarViajeSchema = z
  .object({
    medidor_inicio: medidor,
    inicio_en: fechaHoraNoMuyAntigua.optional(),
    motivo: motivo.optional(),
    // El conductor salió con la ruta o la unidad mal cargada y avisó a la oficina.
    ruta_por_confirmar: z.boolean().optional(),
    nota_ruta: z.string().trim().max(500).nullable().optional(),
  })
  .refine((v) => conMotivoSiHoraManual(v, v.inicio_en), MENSAJE_MOTIVO_HORA);
export type IniciarViajeInput = z.infer<typeof iniciarViajeSchema>;

export const cerrarViajeSchema = z
  .object({
    fin_en: fechaHoraNoMuyAntigua.optional(),
    motivo: motivo.optional(),
    medidor_fin: medidor,
  })
  .refine((v) => conMotivoSiHoraManual(v, v.fin_en), MENSAJE_MOTIVO_HORA);
export type CerrarViajeInput = z.infer<typeof cerrarViajeSchema>;

// Editar un viaje: el motivo es obligatorio siempre -- corrige lo que otro
// (o uno mismo) ya registró, y mueve qué cargas caen en el viaje.
export const editarViajeSchema = z.object({
  equipo_id: z.number().int().positive().optional(),
  conductor_nombre: z.string().trim().max(150).nullable().optional(),
  conductor_dni: z.string().trim().max(15).nullable().optional(),
  origen_id: z.number().int().positive().optional(),
  destino_id: z.number().int().positive().optional(),
  inicio_en: fechaHora.optional(),
  fin_en: fechaHora.nullable().optional(),
  medidor_inicio: medidor,
  medidor_fin: medidor,
  observaciones: z.string().trim().max(1000).nullable().optional(),
  ruta_por_confirmar: z.boolean().optional(),
  salida_programada_en: fechaHora.nullable().optional(),
  desfase_tolerancia_min: toleranciaDesfase.optional(),
  motivo,
});
export type EditarViajeInput = z.infer<typeof editarViajeSchema>;

export const anularViajeSchema = z.object({ motivo });
export type AnularViajeInput = z.infer<typeof anularViajeSchema>;

export const listarViajesQuerySchema = z
  .object({
    desde: fechaHora.optional(),
    hasta: fechaHora.optional(),
    equipo_id: z.coerce.number().int().positive().optional(),
    estado: z.enum(["programado", "en_curso", "cerrado", "anulado"]).optional(),
    producto: z.enum(["combustible", "urea"]).default("combustible"),
  })
  .refine((v) => !v.desde || !v.hasta || Date.parse(v.desde) <= Date.parse(v.hasta), {
    message: "La fecha de inicio tiene que ser anterior a la de fin",
    path: ["desde"],
  });
export type ListarViajesQuery = z.infer<typeof listarViajesQuerySchema>;

// ── El conductor marca su propio viaje (0124) ──────────────────────────────
// Sin hora manual: la pone el servidor, o vale la del celular si la marca
// llegó tarde desde la cola sin señal (`marcado_en`). `cliente_uuid` hace que
// el reintento de la cola no falle.
export const iniciarMiViajeSchema = z.object({
  medidor_inicio: medidor,
  marcado_en: fechaHora.optional(),
  cliente_uuid: z.string().uuid().optional(),
  ruta_por_confirmar: z.boolean().optional(),
  nota_ruta: z.string().trim().max(500).nullable().optional(),
});
export type IniciarMiViajeInput = z.infer<typeof iniciarMiViajeSchema>;

// ── El conductor crea e inicia su propio viaje (0179) ──────────────────────
// `id_cliente` lo genera el celular al empezar: un reenvío sin señal con el mismo
// identificador devuelve el viaje que ya existe. La unidad es una que ya está
// registrada (`equipo_id`) o una nueva que registra con su placa (`unidad_nueva`).
// La hora de salida no se pide: es la del servidor, o la del celular (`marcado_en`)
// si el viaje se creó sin señal. El medidor de salida es obligatorio.
export const crearMiViajeSchema = z
  .object({
    id_cliente: z.string().uuid(),
    equipo_id: z.number().int().positive().optional(),
    unidad_nueva: z
      .object({
        placa: z
          .string()
          .trim()
          .max(20)
          .refine((p) => /^[A-Z0-9]{3,20}$/.test(normalizarPlaca(p)), "Escribe la placa"),
        nombre: z.string().trim().min(5, "Escribe tu nombre completo").max(150),
      })
      .optional(),
    // El recorrido completo: A → B (solo ida), A → B → A o A → B → C → A.
    // Cada lugar es uno del catálogo (su id) o uno nuevo que el conductor escribió ({ nombre }): se
    // agrega al catálogo si no existe (sin importar mayúsculas).
    paradas: z
      .array(
        z.union([
          z.number().int().positive(),
          z.object({ nombre: z.string().trim().min(2).max(80) }),
        ])
      )
      .min(2)
      .max(20),
    relevo_dni: z.string().trim().min(1).max(15).nullable().optional(),
    // El celular elige al relevo por su id de usuario (no ve los DNI de los demás).
    relevo_usuario_id: z.string().uuid().optional(),
    // Un relevo que no está registrado: solo su nombre, como dato informativo del viaje.
    relevo_nombre: z.string().trim().min(3).max(150).optional(),
    // Por qué sale en una unidad distinta a la que tiene asignada (opcional).
    motivo_unidad: z.string().trim().max(500).optional(),
    medidor_inicio: z.number().min(0).max(99999999),
    marcado_en: fechaHora.optional(),
  })
  .refine((d) => (d.equipo_id === undefined) !== (d.unidad_nueva === undefined), {
    message: "Elige una unidad registrada o registra la tuya, no las dos",
    path: ["equipo_id"],
  })
  .refine((d) => !(d.relevo_nombre && (d.relevo_usuario_id || d.relevo_dni)), {
    message: "El relevo es uno registrado o solo un nombre, no los dos",
    path: ["relevo_nombre"],
  });
export type CrearMiViajeInput = z.infer<typeof crearMiViajeSchema>;

export const cerrarMiViajeSchema = z.object({
  medidor_fin: medidor,
  marcado_en: fechaHora.optional(),
  cliente_uuid: z.string().uuid().optional(),
});
export type CerrarMiViajeInput = z.infer<typeof cerrarMiViajeSchema>;

// Historial del conductor: sus viajes cerrados, por páginas. `antes` es la llegada del último que ya
// tiene (el 400 de una fecha rota en vez de un 500).
export const historialMioQuerySchema = z.object({
  limite: z.coerce.number().int().min(1).max(50).default(20),
  antes: fechaHora.optional(),
});
export type HistorialMioQuery = z.infer<typeof historialMioQuerySchema>;

// Kardex de la tanqueta del conductor: período y quién la usó. La unidad es la placa y el conductor
// su nombre más reciente tal como sale en las filas: el servidor reconoce a la persona por su DNI,
// que el conductor no ve.
export const kardexTanquetaQuerySchema = z
  .object({
    desde: fechaHora.optional(),
    hasta: fechaHora.optional(),
    unidad: z.string().trim().min(1).max(60).optional(),
    conductor: z.string().trim().min(1).max(150).optional(),
  })
  .refine((q) => !q.desde || !q.hasta || new Date(q.desde) <= new Date(q.hasta), {
    message: "desde no puede ser posterior a hasta",
    path: ["hasta"],
  });
export type KardexTanquetaQuery = z.infer<typeof kardexTanquetaQuerySchema>;

// ── Llegada y salida de cada parada ────────────────────────────────────────
// `orden` es la parada a la que el que marca CREE que llega (o de la que cree
// que sale): si el viaje ya avanzó, la marca se rechaza en vez de caer en otra.
const ordenParada = z.number().int().min(1).max(19).optional();

export const llegadaMiaSchema = z.object({
  medidor,
  orden: ordenParada,
  marcado_en: fechaHora.optional(),
  cliente_uuid: z.string().uuid().optional(),
});
export type LlegadaMiaInput = z.infer<typeof llegadaMiaSchema>;

export const salidaMiaSchema = llegadaMiaSchema;
export type SalidaMiaInput = LlegadaMiaInput;

// La oficina marca por quien se olvidó: con hora a mano pide motivo.
export const llegadaViajeSchema = z
  .object({
    medidor,
    orden: ordenParada,
    llegada_en: fechaHoraNoMuyAntigua.optional(),
    motivo: motivo.optional(),
  })
  .refine((v) => conMotivoSiHoraManual(v, v.llegada_en), MENSAJE_MOTIVO_HORA);
export type LlegadaViajeInput = z.infer<typeof llegadaViajeSchema>;

export const salidaViajeSchema = z
  .object({
    medidor,
    orden: ordenParada,
    salida_en: fechaHoraNoMuyAntigua.optional(),
    motivo: motivo.optional(),
  })
  .refine((v) => conMotivoSiHoraManual(v, v.salida_en), MENSAJE_MOTIVO_HORA);
export type SalidaViajeInput = z.infer<typeof salidaViajeSchema>;

// ── Descansos ──────────────────────────────────────────────────────────────
// El conductor marca el suyo (motivo opcional: Dormir, Comer, Avería o lo que escriba). La oficina
// lo marca por él y entonces el motivo es obligatorio: queda quién lo hizo y por qué.
const motivoDescanso = z.string().trim().max(80);
// «¿Dónde?» del descanso (opcional): si se escribe, reemplaza al «En ruta hacia…» automático y deja
// también un punto en el historial de ubicaciones del viaje (0182).
const dondeDescanso = z.string().trim().max(160).nullable().optional();

// «El relevo maneja» de un relevo sin cuenta (0180): solo deja constancia de quién va al volante.
export const manejaMioSchema = z.object({
  quien: z.enum(["titular", "relevo"]),
  marcado_en: fechaHora.optional(),
  cliente_uuid: z.string().uuid().optional(),
});
export type ManejaMioInput = z.infer<typeof manejaMioSchema>;

export const descansoMioSchema = z.object({
  motivo: motivoDescanso.nullable().optional(),
  donde: dondeDescanso,
  marcado_en: fechaHora.optional(),
  cliente_uuid: z.string().uuid().optional(),
});
export type DescansoMioInput = z.infer<typeof descansoMioSchema>;

export const terminarDescansoMioSchema = descansoMioSchema.pick({
  marcado_en: true,
  cliente_uuid: true,
});
export type TerminarDescansoMioInput = z.infer<typeof terminarDescansoMioSchema>;

export const descansoViajeSchema = z.object({
  motivo: motivoDescanso.min(3),
  donde: dondeDescanso,
  inicio_en: fechaHoraNoMuyAntigua.optional(),
});
export type DescansoViajeInput = z.infer<typeof descansoViajeSchema>;

// Sin `descanso_id` la oficina termina el del que maneja; con él, el descanso que señale (el del
// relevo que no maneja, por ejemplo) y entonces el motivo es obligatorio.
export const terminarDescansoViajeSchema = z
  .object({
    fin_en: fechaHoraNoMuyAntigua.optional(),
    motivo: motivo.optional(),
    descanso_id: z.number().int().positive().optional(),
  })
  .refine((v) => conMotivoSiHoraManual(v, v.fin_en), MENSAJE_MOTIVO_HORA)
  .refine((v) => v.descanso_id === undefined || (v.motivo?.trim().length ?? 0) >= 3, {
    message: "Cuenta por qué terminas el descanso de otra persona",
    path: ["motivo"],
  });
export type TerminarDescansoViajeInput = z.infer<typeof terminarDescansoViajeSchema>;

// ── Ubicación del viaje (0182) ─────────────────────────────────────────────
// La oficina anota dónde está la unidad: un lugar del catálogo o un texto libre (lo que ve en su
// GPS externo), con la hora en que estaba ahí (por defecto, ahora) y una nota. Sin GPS real.
export const registrarUbicacionSchema = z
  .object({
    lugar_id: z.number().int().positive().nullable().optional(),
    texto: z.string().trim().max(160).nullable().optional(),
    nota: z.string().trim().max(300).nullable().optional(),
    registrado_en: fechaHoraNoMuyAntigua.optional(),
    cliente_uuid: z.string().uuid().optional(),
  })
  .refine((v) => v.lugar_id != null || (v.texto?.length ?? 0) > 0, {
    message: "Elige un lugar o escribe dónde está",
    path: ["texto"],
  });
export type RegistrarUbicacionInput = z.infer<typeof registrarUbicacionSchema>;

// ── Poner al día un viaje ──────────────────────────────────────────────────
// La oficina registra de una vez lo que ya pasó y nadie marcó: llegadas, salidas y descansos con su
// fecha y hora reales. Se guarda todo o nada. Las horas son siempre a mano, así que el motivo es
// obligatorio; el servicio las ordena por hora, así que llegan en cualquier orden.
const accionPonerAlDia = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("llegada"),
    en: fechaHoraNoMuyAntigua,
    orden: ordenParada,
    medidor,
  }),
  z.object({
    tipo: z.literal("salida"),
    en: fechaHoraNoMuyAntigua,
    orden: ordenParada,
    medidor,
  }),
  z.object({
    tipo: z.literal("descanso"),
    motivo: motivoDescanso.min(3),
    donde: dondeDescanso,
    desde: fechaHoraNoMuyAntigua,
    hasta: fechaHoraNoMuyAntigua.optional(),
  }),
]);

export const ponerAlDiaSchema = z.object({
  motivo,
  acciones: z.array(accionPonerAlDia).min(1).max(40),
});
export type PonerAlDiaInput = z.infer<typeof ponerAlDiaSchema>;

// ── Entrega del mando (0153) ───────────────────────────────────────────────
// Quien maneja entrega el volante con el medidor del tablero; el otro conductor acepta.
export const entregaMandoSchema = z.object({
  medidor,
  lugar: z.string().trim().max(160).nullable().optional(),
  marcado_en: fechaHora.optional(),
  cliente_uuid: z.string().uuid().optional(),
});
export type EntregaMandoInput = z.infer<typeof entregaMandoSchema>;

// La oficina corrige un cambio de mando que nadie marcó: parte el turno de esa hora.
export const corregirMandoSchema = z.object({
  a_dni: z.string().trim().min(1).max(15),
  cambio_en: fechaHoraNoMuyAntigua,
  medidor,
  lugar: z.string().trim().max(160).nullable().optional(),
  motivo,
});
export type CorregirMandoInput = z.infer<typeof corregirMandoSchema>;

// La oficina corrige la hora o el medidor de una marca de una parada intermedia (un medidor mal
// tipeado, una hora equivocada). El motivo es obligatorio: queda quién y por qué.
export const corregirMarcaDeParadaSchema = z
  .object({
    que: z.enum(["llegada", "salida"]),
    hora: fechaHoraNoMuyAntigua.optional(),
    medidor: z.number().min(0).max(99999999).optional(),
    motivo,
  })
  .refine((v) => v.hora !== undefined || v.medidor !== undefined, {
    message: "Indica la hora, el medidor o los dos",
  });
export type CorregirMarcaDeParadaInput = z.infer<typeof corregirMarcaDeParadaSchema>;

// La oficina registra la llegada o la salida de cualquier parada, sin orden (el servidor solo cuida
// que las horas no se crucen). Con hora a mano o al reemplazar una marca pide motivo.
export const marcaSinOrdenSchema = z
  .object({
    que: z.enum(["llegada", "salida"]),
    orden: z.number().int().min(0).max(19),
    hora: fechaHoraNoMuyAntigua.optional(),
    medidor,
    reemplazar: z.boolean().optional(),
    motivo: motivo.optional(),
    cliente_uuid: z.string().uuid().optional(),
    descanso: z
      .object({
        motivo: motivoDescanso.min(3),
        donde: dondeDescanso,
        desde: fechaHoraNoMuyAntigua,
        hasta: fechaHoraNoMuyAntigua.optional(),
      })
      .optional(),
  })
  .refine((v) => (!v.hora && !v.reemplazar) || (v.motivo?.length ?? 0) >= 3, MENSAJE_MOTIVO_HORA);
export type MarcaSinOrdenInput = z.infer<typeof marcaSinOrdenSchema>;

// Control TV: el período del consumo y de la entrada de combustible (24 h por hora; 7 y 30 días por día).
export const controlTvConsumoQuerySchema = z.object({
  periodo: z.enum(["24h", "7d", "30d"]).default("24h"),
});
export type ControlTvConsumoQuery = z.infer<typeof controlTvConsumoQuerySchema>;

/** El período del resumen de una unidad: 24 h, 7 días o 30 días (por defecto 30). */
export const controlTvUnidadQuerySchema = z.object({
  periodo: z.enum(["24h", "7d", "30d"]).default("30d"),
});

export const aceptarMandoSchema = entregaMandoSchema.pick({
  marcado_en: true,
  cliente_uuid: true,
});
export type AceptarMandoInput = z.infer<typeof aceptarMandoSchema>;

// ── Compra de una cisterna, antes de que llegue (migración 0171) ──────────
// No es una orden de compra: la encargada anota lo que ya compró para que la descarga sepa de
// quién es, cuánto dice la factura y a qué costo.

const soloFecha = (campo: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${campo} debe ser una fecha (AAAA-MM-DD)`)
    .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()), {
      message: `${campo} no es una fecha válida`,
    });

export const crearCompraCisternaSchema = z
  .object({
    /** Lo genera el equipo al registrar, online u offline: un reintento no duplica la compra. */
    cliente_uuid: z.string().uuid().optional(),
    grifo_interno_id: z.number().int().positive(),
    grifo_id: z.number().int().positive(),
    tipo_combustible: z.enum(["diesel_b5", "gasolina_90", "glp"]),
    unidad: z.enum(["gal", "L"]).default("gal"),
    tipo_documento: z.enum(TIPOS_DOCUMENTO_RECEPCION),
    numero_documento: z.string().trim().min(1, "El número del documento es obligatorio").max(100),
    fecha_compra: soloFecha("La fecha de compra"),
    llegada_estimada: soloFecha("La fecha estimada de llegada"),
    cantidad_facturada: z
      .number()
      .min(0.001, "La cantidad facturada debe ser mayor que cero")
      .refine(hastaTresDecimales, MSG_TRES_DECIMALES),
    costo_unitario: z.number().positive("El costo debe ser mayor que cero"),
    placa: z.string().trim().max(20).optional(),
    chofer: z.string().trim().max(120).optional(),
    /** La empresa que trae el combustible (0174): razón social y RUC, texto libre. */
    transportista: z.string().trim().max(150).optional(),
    transportista_ruc: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || /^\d{11}$/.test(v),
        "El RUC del transportista debe tener 11 dígitos"
      )
      .optional(),
  })
  .refine((v) => !v.transportista_ruc || !!v.transportista, {
    path: ["transportista"],
    message: "Si das el RUC del transportista, di también su nombre",
  })
  .refine((v) => v.llegada_estimada >= v.fecha_compra, {
    path: ["llegada_estimada"],
    message: "La llegada no puede ser antes de la compra",
  });

export type CrearCompraCisternaInput = z.infer<typeof crearCompraCisternaSchema>;

export const anularCompraCisternaSchema = z.object({
  motivo: z.string().trim().min(1, "El motivo de la anulación es obligatorio").max(500),
});

export type AnularCompraCisternaInput = z.infer<typeof anularCompraCisternaSchema>;

export const vincularCompraCisternaSchema = z.object({
  recepcion_id: z.number().int().positive(),
});

export type VincularCompraCisternaInput = z.infer<typeof vincularCompraCisternaSchema>;

export const toleranciaCompraCisternaSchema = z.object({
  /** Galones que se aceptan de diferencia entre el documento y lo descargado (la evaporación). */
  tolerancia_galones: z.number().min(0).max(1000),
});

export type ToleranciaCompraCisternaInput = z.infer<typeof toleranciaCompraCisternaSchema>;
