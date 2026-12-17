/**src/modules/combutible/combustible.routes.ts */

import { Router, type Request, type Response, type NextFunction } from "express";
import { validate, validateQuery } from "../../server/middleware/validate";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { requirePestana } from "../../server/shared/middlewares/pestana.middleware";
import { pestanaPermitida } from "../../server/services/permisosPestanas.service";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import {
  registrarLecturaCombustibleSchema,
  crearTanqueCombustibleSchema,
  actualizarTanqueCombustibleSchema,
  cargaMasivaTanquesCombustibleSchema,
  anularLecturaCombustibleSchema,
  crearDespachoCombustibleSchema,
  trasladarCisternaSchema,
  crearCompraCisternaSchema,
  anularCompraCisternaSchema,
  vincularCompraCisternaSchema,
  toleranciaCompraCisternaSchema,
  cisternasListadoQuerySchema,
  crearCompraRutaSchema,
  crearGrifoCombustibleSchema,
  actualizarGrifoCombustibleSchema,
  crearPreciosCombustibleMasivoSchema,
  anularPrecioCombustibleSchema,
  crearRecepcionCombustibleSchema,
  anularRecepcionCombustibleSchema,
  validarRecepcionCombustibleSchema,
  anularDespachoCombustibleSchema,
  bajaValesCombustibleSchema,
  deshacerBajaValesCombustibleSchema,
  subirComprobanteCompraSchema,
  marcarAlertasLeidasCombustibleSchema,
  configCombustibleSchema,
  tanquetasPorPerfilSchema,
  kardexCombustibleSchema,
  periodoHistorialCombustibleSchema,
  ultimoMedidorEquipoQuerySchema,
  resolverAlertaCombustibleSchema,
  bajaTanqueCombustibleSchema,
  crearConteoUreaSchema,
  anularConteoUreaSchema,
  crearPresentacionUreaSchema,
  actualizarPresentacionUreaSchema,
  eliminarPresentacionUreaSchema,
  corregirLitrosUreaSchema,
  crearPrecioUreaSchema,
  crearPuntoPrecintoSchema,
  cambiarPrecintoSchema,
  bajaPuntoPrecintoSchema,
  crearSurtidorSchema,
  actualizarSurtidorSchema,
  conectarSurtidorSchema,
  motivoSurtidorSchema,
  calibracionSurtidorSchema,
  crearTanquetaSchema,
  actualizarTanquetaSchema,
  asignarTanquetaSchema,
  retornoTanquetaSchema,
  devolverTanquetaAlPozoSchema,
  kardexTanquetaQuerySchema,
} from "../../server/schemas/combustible.schema";
import { moverDeGrifoSchema } from "../../server/schemas/sedes.schema";
import { cargarAlcance, GUARDIAS, requiereTanqueCompleto } from "./alcance";
import { CombustibleController } from "./combustible.controller";
import { viajesController } from "./viajes.controller";
import { subirArchivoComprobante } from "./combustible.upload";
import {
  esPerfilConTanqueta,
  exigirTanquetaDelPerfil,
  exigirTanquetaSegunOrigen,
  getTanquetaHabilitada,
  getTanquetasPorPerfil,
  guardarTanquetasPorPerfil,
} from "./tanquetasPorPerfil";
import { EquiposController } from "../equipos/equipos.controller";
import { withTenant } from "../../server/config/database";
import { getTenantId } from "../../server/shared/utils/request";
import { parsePaginacion, armarRespuestaPaginada } from "../../server/shared/utils/pagination";
import { empresaTieneUnidades } from "../../server/shared/utils/modulosEmpresa";
// Se activa solo con importarse (setInterval + .unref()) -- mismo mecanismo
// que events.ts con el worker de retención de eventos.
import "../../server/services/combustibleConciliacion.worker";
import "../../server/services/combustibleResumenAlertas.worker";

const router = Router();
const controller = new CombustibleController();
const requireHistorialOProducto =
  (pestanaBase: string, pestanaUrea = "urea:vista") =>
  (req: Request, res: Response, next: NextFunction) =>
    requirePestana("combustible", req.query.producto === "urea" ? pestanaUrea : pestanaBase)(
      req,
      res,
      next
    );

/** El listado de despachos sirve a TRES lugares distintos con permisos
 *  distintos: el botón "Historial de despacho" del panel de Tanques, la
 *  vista "Histórico de despachos (tanque propio)" y la vista "Histórico de
 *  consumo (grifo externo)". Lo que decide cuál permiso pedir es el filtro
 *  `origen` que el propio endpoint aplica después, así que un conductor con
 *  solo la vista de grifo externo habilitada no puede pedir los vales del
 *  tanque propio cambiando la URL: el permiso va atado al filtro real. */
const requireHistorialDeDespachos = (req: Request, res: Response, next: NextFunction) => {
  // El controller solo reconoce "urea" y "combustible" (igualdad estricta): un
  // valor repetido, en otra grafía o con espacios caería a "sin filtro" ahí y
  // a combustible acá, y esquivaría el permiso de urea. Se rechaza.
  const producto = req.query.producto;
  if (producto !== undefined && producto !== "urea" && producto !== "combustible") {
    return res.status(400).json({ error: "producto inválido" });
  }
  if (producto === "urea") {
    return requirePestana("combustible", "urea:vista")(req, res, next);
  }
  const porOrigen =
    req.query.origen === "tanque_propio"
      ? "historico:despachos"
      : req.query.origen === "compra_externa"
        ? "historico:compras_externas"
        : null;
  // Sin filtro de origen el listado trae de los dos tipos: solo lo ve
  // quien tiene el historial completo del panel de Tanques.
  // Despachos y compras son vistas autónomas (historial_despacho /
  // historial_compras): sin filtro hacen falta las dos.
  // El conductor ve las cargas que ÉL sacó de una tanqueta (el controller lo
  // acota a sus propios vales con soloSuyas). No tiene el historial completo
  // de despachos, pero sí el permiso de registrarlas: ese basta, y solo para
  // este origen. Los demás perfiles siguen por la regla de abajo.
  if (
    req.query.origen === "tanqueta" &&
    esPerfilConTanqueta(req.usuario?.rol ?? "") &&
    pestanaPermitida(req.usuario!, "combustible", "tanques:registrar_despacho")
  ) {
    return exigirTanquetaDelPerfil()(req, res, next);
  }
  if (!porOrigen) {
    return requirePestana("combustible", "tanques:historial_despacho")(req, res, (err?: unknown) =>
      err ? next(err) : requirePestana("combustible", "tanques:historial_compras")(req, res, next)
    );
  }
  return requirePestanaAlguna(
    porOrigen,
    porOrigen === "historico:despachos" ? "tanques:historial_despacho" : "tanques:historial_compras"
  )(req, res, next);
};

/** Deja pasar si el usuario tiene CUALQUIERA de las pestañas. Sirve donde un
 *  mismo dato se alcanza desde dos lugares con permisos distintos. */
const requirePestanaAlguna =
  (...pestanas: string[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    const usuario = req.usuario;
    if (!usuario) return res.status(401).json({ ok: false, message: "No autenticado" });
    if (pestanas.some((pestana) => pestanaPermitida(usuario, "combustible", pestana))) {
      return next();
    }
    return res.status(403).json({ ok: false, message: "Pestaña no disponible para este perfil" });
  };
const requirePestanaSegunProducto =
  (pestanaBase: string, pestanaUrea: string) => (req: Request, res: Response, next: NextFunction) =>
    requirePestana("combustible", req.body?.producto === "urea" ? pestanaUrea : pestanaBase)(
      req,
      res,
      next
    );

// El alcance del usuario (0100), una vez por pedido y antes de cualquier
// ruta: todo lo que sigue lo lee de req.alcanceCombustible.
router.use(cargarAlcance);
for (const [param, guardia] of Object.entries(GUARDIAS)) router.param(param, guardia);

router.get(
  "/",
  requirePestana("combustible", "tanques"),
  // El conductor lo pide para cargar en el grifo de la empresa (Despacho grifo).
  requireRole("admin", "operador", "lectura", "grifero", "conductor_ruta"),
  asyncHandler(controller.getAll.bind(controller))
);

// El formulario de despacho necesita elegir una unidad, pero el personal de
// cancha no debe recibir acceso al módulo Equipos completo. Esta consulta
// acotada queda dentro de Combustible y solo expone el listado paginado.
// Es la lista de unidades del maestro (Flota o Mantenimiento), sin las que Mantenimiento quitó: sin
// ninguno de los dos módulos en la empresa no hay unidades que ofrecer (lista vacía, no un 403) y el
// formulario pide la placa escrita.
router.get(
  "/equipos-destino",
  requireRole(
    "admin",
    "operador",
    "grifero",
    "conductor_ruta",
    "conductor_mina",
    "operario",
    "encargado_urea"
  ),
  exigirTanquetaDelPerfil({ rutaSiempre: true }),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    if (!(await withTenant(tenantId, (client) => empresaTieneUnidades(client, tenantId)))) {
      res.json(armarRespuestaPaginada([], parsePaginacion(req.query)));
      return;
    }
    await EquiposController.getAllActivas(req, res);
  })
);

// La unidad que Equipos le asignó al conductor: precarga la placa de «Despacho grifo».
router.get(
  "/mi-unidad-asignada",
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("conductor_ruta", "conductor_mina", "operario"),
  exigirTanquetaDelPerfil({ rutaSiempre: true }),
  asyncHandler(controller.miUnidadAsignada.bind(controller))
);

// Despachos (Fase B) -- segmentos literales, van ANTES de /:id: si /:id
// los capturara primero, "despachos" quedaría interpretado como un id
// La carga anterior de una unidad, para precargar las horas abastecidas. Mismos
// permisos que registrar una compra en ruta (los roles que pueden hacerla).
router.get(
  "/equipos/:equipoId/ultimo-medidor",
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("admin", "operador", "conductor_ruta", "conductor_mina", "operario"),
  exigirTanquetaDelPerfil({ rutaSiempre: true }),
  validateQuery(ultimoMedidorEquipoQuerySchema),
  asyncHandler(controller.ultimoMedidorEquipo.bind(controller))
);
router.get(
  "/despachos",
  requireHistorialDeDespachos,
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.listarDespachos.bind(controller))
);
router.get(
  "/despachos/huecos",
  requirePestana("combustible", "tanques:historial_despacho"),
  // La numeración de los talonarios es de la operación, no de la ruta: el
  // conductor solo ve sus compras, aunque se le haya marcado esta pestaña.
  requireRole("admin", "operador", "lectura", "grifero", "encargado_urea"),
  asyncHandler(controller.getHuecosTalonario.bind(controller))
);
// El reporte de talonarios, con su propia pestaña: el grifero no tiene el historial de despachos
// pero sí ve sus talonarios (solo mirar).
router.get(
  "/despachos/talonarios",
  requirePestana("combustible", "tanques:talonarios"),
  requireRole("admin", "operador", "lectura", "grifero", "encargado_urea"),
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.getTalonarios.bind(controller))
);
// Regularizar vales que faltan (uno, varios o un tramo). Solo admin y operador (la oficina); el grifero y
// Lectura ven el reporte pero no lo cambian. Además de la pestaña, para poder apagarlo por usuario.
router.post(
  "/despachos/talonarios/bajas",
  requirePestana("combustible", "tanques:acciones:baja_vales"),
  requireRole("admin", "operador"),
  validate(bajaValesCombustibleSchema),
  asyncHandler(controller.postBajaVales.bind(controller))
);
// Deshacer una regularización: mismos permisos que regularizar.
router.post(
  "/despachos/talonarios/bajas/deshacer",
  requirePestana("combustible", "tanques:acciones:baja_vales"),
  requireRole("admin", "operador"),
  validate(deshacerBajaValesCombustibleSchema),
  asyncHandler(controller.postDeshacerRegularizacion.bind(controller))
);

// Histórico del cliente: cada vista del selector tiene su propio permiso
// (filas 24-29 de la matriz robusta), para que el admin pueda darle a un
// perfil de cancha una sola consulta sin abrirle el resto. Segmentos
// literales, ANTES de /:id, mismo motivo que arriba.
router.get(
  "/consumo-por-conductor",
  requirePestana("combustible", "historico:por_conductor"),
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.getConsumoPorConductor.bind(controller))
);
router.get(
  "/consumo-por-vehiculo",
  requirePestana("combustible", "historico:por_vehiculo"),
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.getConsumoPorVehiculo.bind(controller))
);
router.get(
  "/consumo-por-grifo",
  requirePestana("combustible", "historico:por_grifo"),
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.getConsumoPorGrifo.bind(controller))
);

// Los cuatro roles pueden POSTear acá, pero NO lo mismo: este endpoint sirve
// dos flujos distintos (el vale del tanque propio y la compra en grifo de
// ruta) que se distinguen por el campo `origen` del body. requireRole decide
// por RUTA, así que no alcanza -- sin el chequeo que hace el service, un
// conductor de ruta podría despachar del tanque de la empresa pasando por
// esta misma URL, y el rol parecería restringido sin serlo. Ver
// validarOrigenPermitidoParaRol() en combustible.service.ts.
/** El permiso de pestaña del POST /despachos, por TIPO de salida (0119):
 *  combustible, reparto de urea del almacén, o compra de urea en ruta. Son
 *  tres facultades distintas -- el conductor compra urea en ruta pero no
 *  reparte del almacén, y el encargado de urea no despacha diésel.
 *
 *  Corre ANTES de validar, sobre el body crudo: la compra en ruta es la que
 *  trae comprobante. Un vale viejo de urea ('compra_externa' + vale, de una
 *  cola offline anterior a 0119) cae en el reparto, que es lo que era. */
const requirePestanaDelDespacho = (req: Request, res: Response, next: NextFunction) => {
  const b = req.body ?? {};
  const pestana =
    b.producto !== "urea"
      ? "tanques:registrar_despacho"
      : b.origen === "compra_externa" &&
          (b.comprobante_tipo !== undefined || b.comprobante_numero !== undefined)
        ? "urea:registrar_compra"
        : "urea:registrar_vale";
  return requirePestana("combustible", pestana)(req, res, next);
};

router.post(
  "/despachos",
  requirePestanaDelDespacho,
  requireRole(
    "admin",
    "operador",
    "grifero",
    "conductor_ruta",
    "conductor_mina",
    "operario",
    "encargado_urea"
  ),
  exigirTanquetaSegunOrigen,
  validate(crearDespachoCombustibleSchema),
  asyncHandler(controller.crearDespacho.bind(controller))
);

// 🧾 Compra en ruta unificada (0135): UNA boleta o factura con combustible,
// urea o los dos. Cada producto es un despacho con sus reglas de siempre, y se
// guardan los dos o ninguno.
//
// El middleware pide al menos UNO de los dos permisos de registrar; el
// controlador exige el de cada sección que venga en el body, así que un
// conductor con uno solo no puede colar el otro producto. Sin `grifero` ni
// `encargado_urea`: su mundo es el tanque propio y el almacén, no la compra en
// ruta.
router.post(
  "/compras-ruta",
  requirePestanaAlguna("tanques:registrar_despacho", "urea:registrar_compra"),
  requireRole("admin", "operador", "conductor_ruta"),
  validate(crearCompraRutaSchema),
  asyncHandler(controller.crearCompraRuta.bind(controller))
);

// El historial UNIFICADO de las compras en ruta: una fila por boleta, con su
// combustible y su urea juntos. Cada producto sale solo si el perfil ve su
// historial (el controlador filtra); el conductor ve solo lo suyo.
router.get(
  "/compras-ruta",
  requirePestanaAlguna("tanques:historial_compras", "urea:historial_compras", "urea:vista"),
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.listarComprasRuta.bind(controller))
);

// Subir (o reemplazar) la foto de una boleta ya registrada desde el historial:
// con el id de CUALQUIERA de sus despachos, la foto queda en los dos.
router.post(
  "/compras-ruta/:despachoId/comprobante",
  requirePestanaAlguna("tanques:registrar_despacho", "urea:registrar_compra"),
  requireRole("admin", "operador", "conductor_ruta"),
  subirArchivoComprobante,
  validate(subirComprobanteCompraSchema),
  asyncHandler((req, res) => controller.subirComprobanteCompraRuta(req, res, "despacho"))
);

// La foto única de la boleta, apuntada por el uuid de la compra: es la que
// usa la cola offline (la compra aún no tiene id). El uuid se valida acá para
// que uno mal formado sea un 404 y no un 500 que la cola reintentaría siempre.
router.post(
  "/compras-ruta/por-uuid/:clienteUuid/comprobante",
  (req: Request, res: Response, next: NextFunction) => {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        req.params.clienteUuid
      )
    ) {
      res.status(404).json({ error: "Compra no encontrada" });
      return;
    }
    next();
  },
  requirePestanaAlguna("tanques:registrar_despacho", "urea:registrar_compra"),
  requireRole("admin", "operador", "conductor_ruta"),
  subirArchivoComprobante,
  validate(subirComprobanteCompraSchema),
  asyncHandler((req, res) => controller.subirComprobanteCompraRuta(req, res, "uuid"))
);

// 🚫 anular un vale roto o mal tipeado -- admin Y operador, los mismos que
// pueden registrarlo: el punto 3 del documento es literalmente sobre el
// grifero que arruina un vale en cancha y necesita rendirlo ahí mismo, sin
// depender de nadie (mismo criterio que anular una lectura).
//
// El rol `grifero` (0085) queda AFUERA a propósito, y sí, contradice el
// párrafo de arriba: cuando se escribió, "grifero" era una persona con rol
// `operador`, y la comodidad de rendir el vale en el momento pesaba más.
// Ahora que es un rol propio, pesa más lo otro. Anular es la maniobra de
// fraude más limpia que existe -- se despachan 200 L de verdad, se anula el
// vale, el combustible salió y el papel dice que no -- y si el que despacha
// es el mismo que anula, no hay segregación, hay autopsia. Decisión de Kenif
// (2026-09-10): "el grifero no anula sus vales, que dependa del admin".
// El costo es real: un vale mal tipeado le cuesta un llamado al admin.
// 📎 Comprobante de la compra en ruta (0109) -- la foto de la boleta.
//
// SUBIR: los mismos que pueden registrar una compra externa, más el admin y
// el operador. El `grifero` queda afuera: su mundo es el tanque propio, no
// compra en ruta. El `encargado_urea` también -- la urea no lleva
// comprobante (conserva su talonario).
//
// El permiso de pestaña es el de registrar el despacho y no uno nuevo: subir
// la foto es terminar de registrar la compra, no una facultad aparte. Darle
// un permiso propio obligaría al admin a habilitar dos cosas para que un
// conductor pueda hacer una.
router.post(
  "/despachos/:despachoId/comprobante",
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("admin", "operador", "conductor_ruta"),
  subirArchivoComprobante,
  validate(subirComprobanteCompraSchema),
  asyncHandler((req, res) => controller.subirComprobante(req, res, "combustible"))
);

// Mismo endpoint, apuntando a la compra por el uuid del dispositivo: es el que
// usa la cola offline (la compra aún no tiene id). El uuid se valida en la
// ruta para que uno mal formado sea un 404 y no un 500 de Postgres, que la
// cola reintentaría para siempre.
router.post(
  "/despachos/por-uuid/:clienteUuid/comprobante",
  (req: Request, res: Response, next: NextFunction) => {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        req.params.clienteUuid
      )
    ) {
      res.status(404).json({ error: "Compra no encontrada" });
      return;
    }
    next();
  },
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("admin", "operador", "conductor_ruta"),
  subirArchivoComprobante,
  validate(subirComprobanteCompraSchema),
  asyncHandler((req, res) => controller.subirComprobante(req, res, "combustible"))
);

// VER: el mismo permiso que el historial de compras. Quien puede ver que la
// compra existe tiene que poder ver su respaldo -- es justamente la persona
// de oficina que la cruza contra la factura del proveedor, y separar las dos
// cosas haría que viera el monto sin poder verificarlo.
router.get(
  "/despachos/:despachoId/comprobante",
  requirePestanaAlguna("tanques:historial_despacho", "tanques:historial_compras"),
  asyncHandler((req, res) => controller.descargarComprobante(req, res, "combustible"))
);

router.patch(
  "/despachos/:despachoId/anular",
  requireRole("admin", "operador"),
  validate(anularDespachoCombustibleSchema),
  asyncHandler(controller.anularDespacho.bind(controller))
);

// Excedentes cargados directo de la cisterna a una unidad, sin vale todavía
// (0112). Los ve quien registra despachos: es el que los va a regularizar.
router.get(
  "/despachos/ultimo-medidor",
  requirePestana("combustible", "tanques:registrar_despacho"),
  asyncHandler(controller.ultimoMedidorDeEquipo.bind(controller))
);
router.get(
  "/despachos/excedentes-pendientes",
  requirePestana("combustible", "tanques:registrar_despacho"),
  asyncHandler(controller.listarExcedentesPendientes.bind(controller))
);
// Pestaña "Cisternas": con saldo e historial (vaciadas y anuladas), con sus salidas.
router.get(
  "/despachos/cisternas",
  requirePestana("combustible", "cisternas"),
  validateQuery(cisternasListadoQuerySchema),
  asyncHandler(controller.listarCisternas.bind(controller))
);
// Lo que quedó en la cisterna con saldo (0168): se reparte con despachos.
router.get(
  "/despachos/cisternas-con-saldo",
  requirePestana("combustible", "tanques:registrar_despacho"),
  asyncHandler(controller.listarCisternasConSaldo.bind(controller))
);
// Pasar lo que queda en la cisterna a un tanque con espacio (0169).
router.post(
  "/despachos/cisterna-al-tanque",
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("admin", "operador", "grifero"),
  validate(trasladarCisternaSchema),
  asyncHandler(controller.trasladarCisternaAlTanque.bind(controller))
);

// La compra de una cisterna, antes de que llegue (0171). La lista la ve quien tenga la pestaña
// Cisternas -- la cancha solo recibe las compras ya por llegar (lo decide el controlador); registrar,
// habilitar y anular son de quien gestiona compras (la encargada: admin por defecto).
router.get(
  "/compras-cisterna",
  requirePestana("combustible", "cisternas"),
  asyncHandler(controller.listarComprasCisterna.bind(controller))
);
// Los literales ANTES de /:compraId (aquí solo hay PATCH con segmento, pero se deja el orden claro).
router.get(
  "/compras-cisterna/formulario",
  requirePestana("combustible", "cisternas:registrar_compra"),
  requireRole("admin", "operador"),
  asyncHandler(controller.datosFormularioCompraCisterna.bind(controller))
);
router.get(
  "/compras-cisterna/tolerancia",
  requirePestana("combustible", "cisternas:registrar_compra"),
  requireRole("admin", "operador"),
  asyncHandler(controller.obtenerToleranciaCompras.bind(controller))
);
router.put(
  "/compras-cisterna/tolerancia",
  requirePestana("combustible", "cisternas:registrar_compra"),
  requireRole("admin"),
  validate(toleranciaCompraCisternaSchema),
  asyncHandler(controller.fijarToleranciaCompras.bind(controller))
);
router.post(
  "/compras-cisterna",
  requirePestana("combustible", "cisternas:registrar_compra"),
  requireRole("admin", "operador"),
  validate(crearCompraCisternaSchema),
  asyncHandler(controller.crearCompraCisterna.bind(controller))
);
router.patch(
  "/compras-cisterna/:compraId/habilitar",
  requirePestana("combustible", "cisternas:registrar_compra"),
  requireRole("admin", "operador"),
  asyncHandler(controller.habilitarCompraCisterna.bind(controller))
);
router.patch(
  "/compras-cisterna/:compraId/vincular",
  requirePestana("combustible", "cisternas:registrar_compra"),
  requireRole("admin", "operador"),
  validate(vincularCompraCisternaSchema),
  asyncHandler(controller.vincularCompraCisterna.bind(controller))
);
router.patch(
  "/compras-cisterna/:compraId/anular",
  requirePestana("combustible", "cisternas:registrar_compra"),
  requireRole("admin", "operador"),
  validate(anularCompraCisternaSchema),
  asyncHandler(controller.anularCompraCisterna.bind(controller))
);

// Tanquetas / cubetas (migración 0111) -- segmentos literales, ANTES de /:id.
// El panel lo ve quien tenga la pestaña (Lectura incluida); dar de alta o
// editar son acciones aparte, que Lectura no recibe por defecto.
router.get(
  "/tanquetas",
  requirePestana("combustible", "tanquetas"),
  asyncHandler(controller.listarTanquetas.bind(controller))
);
// Antes de /tanquetas/:tanquetaId: segmento literal.
router.get(
  "/tanquetas/formulario",
  requirePestana("combustible", "tanques:registrar_despacho"),
  exigirTanquetaDelPerfil({ rutaSiempre: true }),
  asyncHandler(controller.listarTanquetasParaFormulario.bind(controller))
);
// ¿La pestaña «Tanquetas» es de este usuario? (0229). Sin pestaña propia: solo contesta sí o no.
router.get("/tanquetas/habilitada", asyncHandler(getTanquetaHabilitada));
// Las tanquetas de la unidad del conductor, para su pantalla (cilindro y kardex).
router.get(
  "/tanquetas/mias",
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("conductor_ruta", "conductor_mina", "operario"),
  exigirTanquetaDelPerfil(),
  asyncHandler(controller.listarMisTanquetas.bind(controller))
);
// Las que fueron de su unidad y ya no: su historial no se pierde al devolverlas.
router.get(
  "/tanquetas/mias/cerradas",
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("conductor_ruta", "conductor_mina", "operario"),
  exigirTanquetaDelPerfil(),
  asyncHandler(controller.listarMisTanquetasCerradas.bind(controller))
);
// Asignar la unidad (0139): mismo permiso que editar la tanqueta.
router.put(
  "/tanquetas/:tanquetaId/asignar",
  requirePestana("combustible", "tanquetas:asignar"),
  requireRole("admin", "operador", "grifero"),
  validate(asignarTanquetaSchema),
  asyncHandler(controller.asignarTanqueta.bind(controller))
);
// Retorno de la tanqueta al grifo (0143): lo registra el grifero al recibirla.
router.post(
  "/tanquetas/:tanquetaId/retorno",
  requirePestana("combustible", "tanquetas:retorno"),
  requireRole("admin", "operador", "grifero"),
  validate(retornoTanquetaSchema),
  asyncHandler(controller.retornoTanqueta.bind(controller))
);
// Devolver al tanque (pozo) lo que sobra de una tanqueta sin unidad (0178): mismo permiso y
// mismos roles que el retorno, que es de donde sale la entrada al pozo.
router.post(
  "/tanquetas/:tanquetaId/devolver-al-pozo",
  requirePestana("combustible", "tanquetas:retorno"),
  requireRole("admin", "operador", "grifero"),
  validate(devolverTanquetaAlPozoSchema),
  asyncHandler(controller.devolverTanquetaAlPozo.bind(controller))
);
router.get(
  "/tanquetas/:tanquetaId/historial",
  requirePestana("combustible", "tanquetas"),
  asyncHandler(controller.historialTanqueta.bind(controller))
);
// El kardex de la tanqueta de su unidad: lo que la mueve y el saldo después de cada fila.
router.get(
  "/tanquetas/:tanquetaId/kardex",
  requirePestana("combustible", "tanques:registrar_despacho"),
  requireRole("conductor_ruta", "conductor_mina", "operario"),
  exigirTanquetaDelPerfil(),
  validateQuery(kardexTanquetaQuerySchema),
  asyncHandler(controller.kardexDeMiTanqueta.bind(controller))
);
router.get(
  "/tanquetas/:tanquetaId/cuadre",
  requirePestana("combustible", "tanquetas"),
  asyncHandler(controller.cuadreTanqueta.bind(controller))
);
router.post(
  "/tanquetas",
  requirePestana("combustible", "tanquetas:nueva"),
  requireRole("admin", "operador"),
  validate(crearTanquetaSchema),
  asyncHandler(controller.crearTanqueta.bind(controller))
);
router.put(
  "/tanquetas/:tanquetaId",
  requirePestana("combustible", "tanquetas:editar"),
  requireRole("admin", "operador"),
  validate(actualizarTanquetaSchema),
  asyncHandler(controller.actualizarTanqueta.bind(controller))
);

// La unidad del viaje del conductor, para precargar "Compra en ruta". Es lo ÚNICO de Viajes
// que sigue acá (las demás rutas viven en el módulo `viajes`, /api/erp/viajes): Compra en
// ruta no puede depender de que la empresa tenga Viajes. Alcanza con poder registrar una
// compra: no exige la pestaña "Mi viaje". Segmento literal, ANTES de /:id.
router.get(
  "/viajes/mi-unidad",
  requirePestanaAlguna("tanques:registrar_despacho", "urea:registrar_compra"),
  requireRole("admin", "operador", "conductor_ruta"),
  asyncHandler(viajesController.miUnidad)
);

// Surtidores (migración 0098) -- segmentos literales, ANTES de /:id. La lista
// la lee cualquier rol (el vale y la varilla la necesitan); lo que cambia la
// estructura del grifo es del admin, y todo pide motivo.
router.get(
  "/surtidores",
  requirePestana("combustible", "tanques:surtidores"),
  asyncHandler(controller.listarSurtidores.bind(controller))
);
router.post(
  "/surtidores",
  requirePestana("combustible", "tanques:surtidores"),
  requireRole("admin", "operador"),
  validate(crearSurtidorSchema),
  asyncHandler(controller.crearSurtidor.bind(controller))
);
router.put(
  "/surtidores/:surtidorId",
  requirePestana("combustible", "tanques:surtidores"),
  requireRole("admin", "operador"),
  validate(actualizarSurtidorSchema),
  asyncHandler(controller.actualizarSurtidor.bind(controller))
);
// Calibración del contómetro (0108): mismo permiso que el resto del
// surtidor, pero sin requireRole más estricto -- cargar un certificado no es
// una maniobra de fraude, es un dato administrativo.
router.put(
  "/surtidores/:surtidorId/calibracion",
  requirePestana("combustible", "tanques:surtidores"),
  requireRole("admin", "operador"),
  validate(calibracionSurtidorSchema),
  asyncHandler(controller.actualizarCalibracionSurtidor.bind(controller))
);
router.post(
  "/surtidores/:surtidorId/conexiones",
  requirePestana("combustible", "tanques:surtidores"),
  requireRole("admin", "operador"),
  validate(conectarSurtidorSchema),
  asyncHandler(controller.conectarSurtidor.bind(controller))
);
router.get(
  "/surtidores/:surtidorId/conexiones",
  requirePestana("combustible", "tanques:surtidores"),
  asyncHandler(controller.historialConexionesSurtidor.bind(controller))
);
router.patch(
  "/surtidores/:surtidorId/conexiones/:conexionId/desconectar",
  requirePestana("combustible", "tanques:surtidores"),
  requireRole("admin", "operador"),
  validate(motivoSurtidorSchema),
  asyncHandler(controller.desconectarSurtidor.bind(controller))
);
router.patch(
  "/surtidores/:surtidorId/baja",
  requirePestana("combustible", "tanques:surtidores"),
  requireRole("admin", "operador"),
  validate(motivoSurtidorSchema),
  asyncHandler(controller.bajaSurtidor.bind(controller))
);
router.patch(
  "/surtidores/:surtidorId/reactivar",
  requirePestana("combustible", "tanques:surtidores"),
  requireRole("admin", "operador"),
  validate(motivoSurtidorSchema),
  asyncHandler(controller.reactivarSurtidor.bind(controller))
);

// Precintos numerados (migración 0095) -- segmentos literales, ANTES de /:id.
// Cambiar un sello abre el tanque: admin u operador, nunca el grifero, que es
// justamente el que tiene el tanque a mano. Dar de baja un punto es aflojar
// la vigilancia: solo admin.
router.post(
  "/precintos/puntos/:puntoId/cambios",
  requireRole("admin", "operador"),
  validate(cambiarPrecintoSchema),
  asyncHandler(controller.cambiarPrecinto.bind(controller))
);
router.patch(
  "/precintos/puntos/:puntoId/baja",
  requireRole("admin"),
  validate(bajaPuntoPrecintoSchema),
  asyncHandler(controller.bajaPuntoPrecinto.bind(controller))
);

// Grifos externos y precios (migrations/0063) -- segmentos literales,
// mismo motivo que /despachos: tienen que ir ANTES de /:id.
router.get(
  "/grifos",
  requirePestana("combustible", "tanques:proveedores"),
  asyncHandler(controller.listarGrifos.bind(controller))
);
// Lectura para el formulario de despacho: quien registra despachos (conductor,
// grifero) no tiene "tanques:proveedores" ni "tanques:precios". Solo lo
// indispensable; el catálogo completo sigue cerrado. Antes de /grifos/:id.
router.get(
  "/grifos/para-formulario",
  requirePestana("combustible", "tanques:registrar_despacho"),
  asyncHandler(controller.listarGrifosParaFormulario.bind(controller))
);
router.post(
  "/grifos",
  requirePestana("combustible", "tanques:proveedores"),
  requireRole("admin", "operador"),
  validate(crearGrifoCombustibleSchema),
  asyncHandler(controller.crearGrifo.bind(controller))
);
router.put(
  "/grifos/:id",
  requirePestana("combustible", "tanques:proveedores"),
  requireRole("admin", "operador"),
  validate(actualizarGrifoCombustibleSchema),
  asyncHandler(controller.actualizarGrifo.bind(controller))
);

// GET /precios/vigente ANTES de GET /precios y de GET /:id -- Express
// matchea por orden de registro, no por especificidad.
router.get(
  "/precios/vigente-formulario",
  requirePestana("combustible", "tanques:registrar_despacho"),
  asyncHandler(controller.getPrecioVigenteParaFormulario.bind(controller))
);
router.get(
  "/precios/ultimo-grifero",
  requirePestana("combustible", "tanques:precios"),
  asyncHandler(controller.ultimoPrecioGrifero.bind(controller))
);
router.get(
  "/precios/vigente",
  requirePestana("combustible", "tanques:precios"),
  asyncHandler(controller.getPrecioVigente.bind(controller))
);
router.get(
  "/precios",
  requirePestana("combustible", "tanques:precios"),
  asyncHandler(controller.listarPrecios.bind(controller))
);
// El mismo precio a varios tanques o proveedores, todo o nada (el literal
// "masivo" no choca con /precios/:precioId/anular: ese es PATCH).
router.post(
  "/precios/masivo",
  requirePestana("combustible", "tanques:precios"),
  requireRole("admin", "operador"),
  validate(crearPreciosCombustibleMasivoSchema),
  asyncHandler(controller.crearPreciosMasivo.bind(controller))
);
router.patch(
  "/precios/:precioId/anular",
  requirePestana("combustible", "tanques:precios"),
  requireRole("admin", "operador"),
  validate(anularPrecioCombustibleSchema),
  asyncHandler(controller.anularPrecio.bind(controller))
);

// Recepciones (Fase C, migrations/0064) -- segmentos literales, mismo
// motivo que /despachos y /grifos: tienen que ir ANTES de /:id.
//
// Crear una recepción era admin únicamente: recibir combustible de un
// proveedor es un acto administrativo con sustento tributario de por medio
// (factura/guía) y define cómo se valoriza TODO el inventario del tanque.
//
// Desde 0085 el `grifero` también puede, por una razón operativa simple: es
// quien está parado ahí cuando llega la cisterna, y hacer que la carga espere
// a que un administrativo esté disponible garantiza que se cargue de memoria
// horas después -- o que no se cargue. Lo que lo hace tolerable es que el
// sistema ya exige varilla previa para aceptar una recepción: el grifero no
// puede inflar el ingreso sin dejar antes la medición que lo va a contradecir.
//
// Decisión de Kenif (2026-09-10): "el grifero registra la recepción, el admin
// lo valida". Esa validación --una constancia del admin contra la guía de
// remisión-- es un flujo aparte, todavía sin implementar: el combustible de
// una recepción sin validar SÍ cuenta desde que se registra (entró de
// verdad), si no la próxima varilla mostraría un excedente inexistente.
router.get(
  "/recepciones",
  requireHistorialOProducto("historico:recepciones"),
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.listarRecepciones.bind(controller))
);
router.post(
  "/recepciones",
  requirePestanaSegunProducto("cisternas:registrar_recepcion", "urea:registrar_entrada"),
  requireRole("admin", "operador", "grifero", "encargado_urea"),
  validate(crearRecepcionCombustibleSchema),
  asyncHandler(controller.crearRecepcion.bind(controller))
);
// ✅ VALIDAR la recepción contra la guía (5ª auditoría, migración 0088).
//
// SOLO admin, y el reparto es el punto entero del control: el grifero
// registra lo que descarga la cisterna, administración escribe lo que dice la
// guía. Con una sola persona escribiendo los dos números no hay control --
// verificado: registrar 9.000 de una entrega de 10.000 y llevarse la
// diferencia no disparaba una sola alerta.
router.patch(
  "/recepciones/:recepcionId/validar",
  requirePestana("combustible", "cisternas:gestion_recepciones"),
  requireRole("admin"),
  validate(validarRecepcionCombustibleSchema),
  asyncHandler(controller.validarRecepcion.bind(controller))
);

router.patch(
  "/recepciones/:recepcionId/anular",
  requirePestana("combustible", "cisternas:gestion_recepciones"),
  requireRole("admin", "operador"),
  validate(anularRecepcionCombustibleSchema),
  asyncHandler(controller.anularRecepcion.bind(controller))
);

// Conteo físico de urea (migración 0092) -- segmentos literales, ANTES de
// /:id, mismo motivo que el resto.
//
// Kenif confirmó (2026-09-16) que HOY es la MISMA persona la que recibe la
// compra, la reparte a las unidades y cuenta lo que queda en almacén --
// cero segregación de funciones. Por eso `admin` + `grifero` acá también
// (mismo reparto que /recepciones): no hay a quién más dárselo todavía. El
// costo de esto -- que el conteo se pueda "hacer cuadrar" -- es el límite
// conocido del módulo ("si el admin es el dueño nadie lo vigila"); lo que
// se puede hacer es que quede visible, no impedirlo. Pendiente: si esta
// persona (¿logística?) recibe su propio acceso, revisar este reparto.
// Catálogo de presentaciones (migración 0116). El GET lo pide cualquiera que
// tenga ALGO de Urea -- los tres formularios de carga llenan su desplegable
// con esto, así que gatearlo por "urea:vista" dejaría sin envases al grifero
// a quien el admin le habilitó solo "Registrar vale". De ahí el padre
// "urea": pestanaPermitida() abre el submenú cuando hay un hijo habilitado.
//
// Los write son admin, igual que PUT /config y por el mismo motivo: cambiar
// los litros de un envase mueve el stock teórico de todo lo que se cargue
// después. El historial NO se reinterpreta (cada movimiento guardó su
// factor), pero el número contra el que se compara el próximo conteo sí.
router.get(
  "/urea/presentaciones",
  requirePestana("combustible", "urea"),
  asyncHandler(controller.listarPresentacionesUrea.bind(controller))
);
router.post(
  "/urea/presentaciones",
  requirePestana("combustible", "urea:configuracion"),
  requireRole("admin"),
  validate(crearPresentacionUreaSchema),
  asyncHandler(controller.crearPresentacionUrea.bind(controller))
);
router.put(
  "/urea/presentaciones/:id",
  requirePestana("combustible", "urea:configuracion"),
  requireRole("admin"),
  validate(actualizarPresentacionUreaSchema),
  asyncHandler(controller.actualizarPresentacionUrea.bind(controller))
);
// Eliminar un envase que nunca se usó. Mismo permiso que el PUT: mover el
// botón de pantalla no cambia quién puede. Con uso se da de baja (PUT).
router.delete(
  "/urea/presentaciones/:id",
  requirePestana("combustible", "urea:configuracion"),
  requireRole("admin"),
  validate(eliminarPresentacionUreaSchema),
  asyncHandler(controller.eliminarPresentacionUrea.bind(controller))
);
// Corregir los litros de un envase con historial (0130). Lo decide el check
// `urea:corregir_litros`, que nace apagado para todos y se habilita persona
// por persona (el encargado, sea admin o no). El rol solo pone el piso: un
// perfil Lectura, de cancha o de ruta nunca reescribe el historial, aunque
// alguien le marque el check por error.
router.post(
  "/urea/presentaciones/:id/correccion/vista-previa",
  requirePestana("combustible", "urea:corregir_litros"),
  requireRole("admin", "operador", "encargado_urea"),
  validate(corregirLitrosUreaSchema),
  asyncHandler(controller.vistaPreviaCorreccionUrea.bind(controller))
);
router.post(
  "/urea/presentaciones/:id/correccion",
  requirePestana("combustible", "urea:corregir_litros"),
  requireRole("admin", "operador", "encargado_urea"),
  validate(corregirLitrosUreaSchema),
  asyncHandler(controller.corregirLitrosUrea.bind(controller))
);
router.get(
  "/urea/correcciones",
  requirePestana("combustible", "urea:configuracion"),
  asyncHandler(controller.listarCorreccionesUrea.bind(controller))
);

// Proveedores de urea para los formularios (0119): cualquiera que tenga algo
// de Urea. Ver listarProveedoresUrea -- el GET /grifos completo pide
// "tanques:proveedores" y dejaba el desplegable vacío al encargado y al
// conductor.
router.get(
  "/urea/proveedores",
  requirePestana("combustible", "urea"),
  asyncHandler(controller.listarProveedoresUrea.bind(controller))
);

// Catálogo de precios de urea (0121). LEER: cualquiera con algo de Urea (los
// formularios autocompletan desde acá). CARGAR y ANULAR: admin y operador con
// la pestaña "urea:precios", mismo reparto que el catálogo de combustible.
// El encargado de urea NO la recibe por defecto: el precio de catálogo es
// contra lo que se compara su propia boleta.
router.get(
  "/urea/precios",
  requirePestana("combustible", "urea"),
  asyncHandler(controller.listarPreciosUrea.bind(controller))
);
router.post(
  "/urea/precios",
  requirePestana("combustible", "urea:precios"),
  requireRole("admin", "operador"),
  validate(crearPrecioUreaSchema),
  asyncHandler(controller.crearPrecioUrea.bind(controller))
);
router.patch(
  "/urea/precios/:precioUreaId/anular",
  requirePestana("combustible", "urea:precios"),
  requireRole("admin", "operador"),
  validate(anularPrecioCombustibleSchema),
  asyncHandler(controller.anularPrecioUrea.bind(controller))
);

// El historial de compras de urea en ruta (0120): quien ve los listados de
// urea, que es quien coteja la compra contra la factura, o quien tiene el
// historial propio (el conductor, que solo ve las suyas: ver soloSuyas).
router.get(
  "/urea/compras",
  requirePestanaAlguna("urea:vista", "urea:historial_compras"),
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.listarComprasUrea.bind(controller))
);

// La foto de la boleta de una compra de urea en ruta (0119). Rutas propias y
// no las de combustible: el permiso es otro ("urea:registrar_compra" y no
// "tanques:registrar_despacho"), y el service verifica que la compra sea de
// urea -- cada ruta toca solo las compras de su producto.
router.post(
  "/urea/compras/:despachoId/comprobante",
  requirePestanaAlguna("urea:registrar_compra", "urea:historial_compras"),
  requireRole("admin", "operador", "conductor_ruta", "encargado_urea"),
  subirArchivoComprobante,
  validate(subirComprobanteCompraSchema),
  asyncHandler((req, res) => controller.subirComprobante(req, res, "urea"))
);
// La que usa la cola offline: la compra todavía no tiene id.
router.post(
  "/urea/compras/por-uuid/:clienteUuid/comprobante",
  (req: Request, res: Response, next: NextFunction) => {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        req.params.clienteUuid
      )
    ) {
      res.status(404).json({ error: "Compra no encontrada" });
      return;
    }
    next();
  },
  requirePestanaAlguna("urea:registrar_compra", "urea:historial_compras"),
  requireRole("admin", "operador", "conductor_ruta", "encargado_urea"),
  subirArchivoComprobante,
  validate(subirComprobanteCompraSchema),
  asyncHandler((req, res) => controller.subirComprobante(req, res, "urea"))
);
// Ver la boleta: quien ve el listado de urea, que es quien la cruza contra la
// factura del proveedor, o el conductor con su historial (solo las suyas).
router.get(
  "/urea/compras/:despachoId/comprobante",
  requirePestanaAlguna("urea:vista", "urea:historial_compras"),
  asyncHandler((req, res) => controller.descargarComprobante(req, res, "urea"))
);

// Hallazgos de urea abiertos (entrega 4). Mismo reparto que /alertas:
// admin y operador. El encargado de urea no: son las alertas sobre su propio
// trabajo (ver permisosPestanas.service.ts).
router.get(
  "/urea/hallazgos",
  requirePestana("combustible", "urea:hallazgos"),
  requireRole("admin", "operador"),
  asyncHandler(controller.listarHallazgosUrea.bind(controller))
);

// Kardex de urea. Dos permisos: ver el libro es "urea:kardex"; llevárselo
// además exige "urea:exportar" (mismo reparto que el kardex del tanque).
router.get(
  "/urea/kardex",
  requirePestana("combustible", "urea:kardex"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getKardexUrea.bind(controller))
);
router.get(
  "/urea/kardex/xlsx",
  requirePestana("combustible", "urea:kardex"),
  requirePestana("combustible", "urea:exportar"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getKardexUreaXlsx.bind(controller))
);

router.get(
  "/urea/estado",
  requirePestana("combustible", "urea:vista"),
  asyncHandler(controller.getEstadoUrea.bind(controller))
);
// Los cuatro umbrales sugeridos desde el historial (0117). Mismo permiso que
// la pantalla donde se aplican --configuración, solo admin-- y no "urea:vista":
// la sugerencia incluye el consumo de cada equipo y el ratio urea/diésel de la
// flota, que es información de gerencia, no de cancha.
router.get(
  "/urea/sugerencia-umbrales",
  requirePestana("combustible", "urea:configuracion"),
  requireRole("admin"),
  asyncHandler(controller.sugerirUmbralesUrea.bind(controller))
);
router.get(
  "/urea/conteos",
  requirePestana("combustible", "urea:vista"),
  asyncHandler(controller.listarConteosUrea.bind(controller))
);
router.post(
  "/urea/conteos",
  requirePestana("combustible", "urea:registrar_conteo_fisico"),
  requireRole("admin", "operador", "grifero", "encargado_urea"),
  validate(crearConteoUreaSchema),
  asyncHandler(controller.crearConteoUrea.bind(controller))
);
router.patch(
  "/urea/conteos/:id/anular",
  requirePestana("combustible", "urea:registrar_conteo_fisico"),
  requireRole("admin", "operador"),
  validate(anularConteoUreaSchema),
  asyncHandler(controller.anularConteoUrea.bind(controller))
);

// Alertas (migrations/0068) -- segmentos literales, mismo motivo que
// /despachos: tienen que ir ANTES de /:id.
//
// Solo admin: es visibilidad de gerencia (hueco de talonario, vale
// anulado), el operador no la necesita para hacer su trabajo de cancha.
router.get(
  "/alertas",
  requirePestana("combustible", "tanques:alertas"),
  requireRole("admin", "operador"),
  asyncHandler(controller.listarAlertas.bind(controller))
);
// Los contadores de la Bandeja. Mismo permiso que el listado.
router.get(
  "/alertas/resumen",
  requirePestana("combustible", "tanques:alertas"),
  requireRole("admin", "operador"),
  asyncHandler(controller.resumenAlertas.bind(controller))
);
router.patch(
  "/alertas/leidas",
  requirePestana("combustible", "tanques:alertas"),
  requireRole("admin", "operador"),
  validate(marcarAlertasLeidasCombustibleSchema),
  asyncHandler(controller.marcarAlertasLeidas.bind(controller))
);
router.patch(
  "/alertas/:alertaId/resolver",
  requirePestana("combustible", "tanques:alertas"),
  requireRole("admin", "operador"),
  validate(resolverAlertaCombustibleSchema),
  asyncHandler(controller.resolverAlertaManual.bind(controller))
);

// Conciliación (migraciones 0071/0072) -- segmentos literales, ANTES de
// /:id. Solo admin: la ventana de gracia gobierna cuándo un hallazgo se
// vuelve permanente, y las anomalías son visibilidad de gerencia.
// Bitácora del módulo para el propio tenant. Segmento literal, ANTES de
// /:id. Solo admin: es visibilidad de gerencia, igual que las alertas.
router.get(
  "/bitacora",
  requirePestana("combustible", "bitacora"),
  requireRole("admin", "operador"),
  asyncHandler(controller.listarBitacora.bind(controller))
);

router.get(
  "/config",
  requirePestana("combustible", "tanques"),
  requireRole("admin"),
  asyncHandler(controller.getConfig.bind(controller))
);
// Quién usa tanquetas, por perfil (0229). Solo el admin, como el resto de la config. ANTES de
// /config/formulario-despacho y de /:id: son segmentos literales.
router.get(
  "/config/tanquetas",
  requirePestana("combustible", "tanques"),
  requireRole("admin"),
  asyncHandler(getTanquetasPorPerfil)
);
router.put(
  "/config/tanquetas",
  requirePestana("combustible", "tanques"),
  requireRole("admin"),
  validate(tanquetasPorPerfilSchema),
  asyncHandler(guardarTanquetasPorPerfil)
);
// Lo que el formulario del vale necesita de la config (0113): lo lee quien
// registra despachos, no solo el admin.
router.get(
  "/config/formulario-despacho",
  requirePestana("combustible", "tanques:registrar_despacho"),
  asyncHandler(controller.getConfigFormularioDespacho.bind(controller))
);
router.put(
  "/config",
  requirePestana("combustible", "tanques"),
  requireRole("admin"),
  validate(configCombustibleSchema),
  asyncHandler(controller.guardarConfig.bind(controller))
);
// Topes diarios sugeridos desde el historial (respuesta de Kenif 2026-09-14:
// "guiarnos por el historial para que nos recomiende"). Segmento literal,
// ANTES de /:id.
router.get(
  "/config/sugerencia-topes",
  requirePestana("combustible", "tanques:alertas"),
  requireRole("admin"),
  asyncHandler(controller.getSugerenciaTopes.bind(controller))
);
router.get(
  "/anomalias",
  requirePestana("combustible", "auditoria"),
  requireRole("admin", "operador"),
  asyncHandler(controller.listarAnomalias.bind(controller))
);

// Segmento literal: VA ANTES de /:id, o Express lo tomaría como un id.
// Consumo máximo sugerido para un equipo, desde sus propias cargas. Solo
// admin: es configuración, igual que el asistente de umbrales del tanque.
router.get(
  "/equipos/:equipoId/sugerencia-consumo",
  requirePestana("combustible", "auditoria"),
  requireRole("admin"),
  asyncHandler(controller.getSugerenciaConsumo.bind(controller))
);

// `(\\d+)`: un segmento que no es número (`/combustible/lugares`, un alias retirado) no es
// un tanque. Sin esto caía acá con `NaN` y daba 500; así sigue de largo y da 404.
router.get(
  "/:id(\\d+)",
  requirePestana("combustible", "tanques:acciones:ver_tanque"),
  asyncHandler(controller.getById.bind(controller))
);
// Los puntos precintados del tanque con su número vigente. Cualquier rol: el
// que toma la varilla necesita saber qué sellos mirar.
router.get(
  "/:id/precintos",
  requirePestana("combustible", "tanques:acciones:ver_tanque"),
  requiereTanqueCompleto,
  asyncHandler(controller.listarPuntosPrecinto.bind(controller))
);
// Grifo interno del tanque (0097). Mover cambia quién lo ve (entrega 3): solo
// admin, con motivo. Los errores de negocio salen como AppError del servicio.
router.post(
  "/:id/mover-grifo",
  requireRole("admin"),
  validate(moverDeGrifoSchema),
  asyncHandler(controller.moverDeGrifo.bind(controller))
);
router.get(
  "/:id/movimientos-grifo",
  asyncHandler(controller.listarMovimientosDeGrifo.bind(controller))
);
router.get(
  "/:id/precintos/historial",
  requireRole("admin"),
  asyncHandler(controller.historialPrecintos.bind(controller))
);
router.post(
  "/:id/precintos/puntos",
  requireRole("admin"),
  validate(crearPuntoPrecintoSchema),
  asyncHandler(controller.crearPuntoPrecinto.bind(controller))
);
router.get(
  "/:id/lecturas",
  requirePestana("combustible", "tanques:acciones:historial_varilla"),
  // El historial de varillas es del grifo entero (0100).
  requiereTanqueCompleto,
  validateQuery(periodoHistorialCombustibleSchema),
  asyncHandler(controller.getLecturas.bind(controller))
);

// Quién hace y quién controla. No acusa: cuenta, para que el riesgo de
// concentración se pueda ver y compensar.
router.get(
  "/reportes/segregacion",
  requireRole("admin"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getReporteSegregacion.bind(controller))
);

// Estado de la vigilancia DURANTE un período, no el de hoy. Es el control
// que atrapa el apagón temporal: bajar un umbral el viernes, sacar el sábado
// y reponerlo el domingo deja la ficha impecable el lunes, pero no puede
// borrar el registro.
router.get(
  "/reportes/controles",
  requireRole("admin"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getReporteControles.bind(controller))
);

// Consumo por equipo contra sus pares y contra su propio pasado: el único
// control que ve el robo que sale CON vale.
router.get(
  "/reportes/consumo-equipos",
  requireRole("admin"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getReporteConsumoEquipos.bind(controller))
);

// Kardex del tanque: las tres historias (despachos, recepciones, lecturas)
// en UNA línea de tiempo con saldo corriente. Solo admin -- es visibilidad
// de gerencia y la herramienta del auditor, no trabajo de cancha.
router.get(
  "/:id/kardex",
  requirePestana("combustible", "tanques:acciones:kardex"),
  requireRole("admin", "operador"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getKardex.bind(controller))
);

// El mismo kardex, descargable. Va como ruta aparte y no como ?formato=csv
// para que el navegador reciba un archivo y no un JSON con otro header.
router.get(
  "/:id/kardex/csv",
  requirePestana("combustible", "tanques:acciones:kardex"),
  requireRole("admin", "operador"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getKardexCsv.bind(controller))
);

// El mismo kardex en .xlsx: números que suman, dos hojas y totales como
// fórmulas. Convive con el CSV, no lo reemplaza.
router.get(
  "/:id/kardex/xlsx",
  requirePestana("combustible", "tanques:acciones:kardex"),
  requireRole("admin", "operador"),
  validateQuery(kardexCombustibleSchema),
  asyncHandler(controller.getKardexXlsx.bind(controller))
);

// Asistente de calibración del umbral (Fase D, entrega 3) -- solo admin,
// es una decisión de configuración, no trabajo de cancha.
router.get(
  "/:id/sugerencia-umbral",
  requireRole("admin"),
  asyncHandler(controller.getSugerenciaUmbral.bind(controller))
);

// De dónde sale la sugerencia: la muestra fila por fila y los números de la
// etiqueta como fórmulas. Mismo permiso que ver la sugerencia.
router.get(
  "/:id/sugerencia-umbral/xlsx",
  requireRole("admin"),
  asyncHandler(controller.getSugerenciaUmbralXlsx.bind(controller))
);

// ➕ crear tanque -- admin únicamente: dar de alta un punto de
// abastecimiento es configuración de planta, no trabajo de campo (mismo
// criterio que las plantillas de Checklists, no las OT/movimientos).
router.post(
  "/",
  requirePestana("combustible", "tanques:nuevo_tanque"),
  requireRole("admin", "operador"),
  validate(crearTanqueCombustibleSchema),
  asyncHandler(controller.create.bind(controller))
);

// ✏️ actualizar tanque
router.put(
  "/:id(\\d+)",
  requirePestana("combustible", "tanques:acciones:editar"),
  requireRole("admin", "operador"),
  validate(actualizarTanqueCombustibleSchema),
  asyncHandler(controller.update.bind(controller))
);

// 🗑 soft-delete -- ver CombustibleController.delete
router.delete(
  "/:id(\\d+)",
  requirePestana("combustible", "tanques:acciones:eliminar"),
  requireRole("admin", "operador"),
  validate(bajaTanqueCombustibleSchema),
  asyncHandler(controller.delete.bind(controller))
);

// 📦 importación masiva -- el límite de tamaño del cuerpo ya lo amplía
// app.ts de forma genérica para cualquier ruta que termine en /bulk.
router.post(
  "/bulk",
  requirePestana("combustible", "tanques:importar_excel"),
  requireRole("admin", "operador"),
  validate(cargaMasivaTanquesCombustibleSchema),
  asyncHandler(controller.bulk.bind(controller))
);

// Ruta literal, sin `:id` -- el combustible_id viaja en el body a propósito
// (ver el comentario en el controller).
// El `grifero` entra acá pero de forma CONDICIONAL: si puede o no tomar
// varilla lo decide `grifero_registra_varilla` de la config del tenant
// (0085), y eso no se puede resolver con requireRole, que no lee la base.
// El middleware lo deja pasar y el controller consulta la política. Default
// true, porque es lo que hace hoy la mayoría: la varilla la toma el mismo
// que despacha, y separar quien mide de quien despacha es una política que
// solo puede permitirse una empresa con gente de sobra.
router.post(
  "/lecturas",
  requirePestana("combustible", "tanques:acciones:registrar_lectura_varilla"),
  requireRole("admin", "operador", "grifero"),
  validate(registrarLecturaCombustibleSchema),
  asyncHandler(controller.registrarLectura.bind(controller))
);

// 🚫 anular una lectura mal cargada -- quien se equivoca al tipear tiene que
// poder corregirlo en el momento, sin depender de nadie más (ver el punto 3
// de docs/architecture/control-de-combustible.md).
//
// El `grifero` entra desde la matriz robusta de perfiles (fila 21: "puede
// anular el mal tipeo pero justificando, deja alerta"). El riesgo es real y
// conocido --una varilla que se puede anular es una varilla que se puede
// hacer coincidir con lo que uno ya declaró-- y lo que lo hace tolerable es
// que no queda en silencio: cada anulación suya levanta una alerta
// `lectura_anulada` con el motivo (ver anularLectura en el controller).
router.patch(
  "/lecturas/:lecturaId/anular",
  requirePestana("combustible", "tanques:acciones:anular_lectura_varilla"),
  requireRole("admin", "operador", "grifero"),
  validate(anularLecturaCombustibleSchema),
  asyncHandler(controller.anularLectura.bind(controller))
);

// PUT /:id/nivel ya NO existe (5ª auditoría, 2026-09-14). Era la puerta de
// antes de /lecturas: guardaba la varilla pero no evaluaba ningún descuadre
// --ni tramo, ni ciclo, ni ventana-- así que un operador podía medir "de
// verdad" después de sacar 3.000 L y el sistema no decía nada. El frontend ya
// no la usaba. Una varilla entra por UN solo camino, y ese camino corre
// todos los controles. Si alguien propone reabrirla "por compatibilidad",
// que pase por registrarLectura y procesarLecturaRegistrada, no por al lado.

export default router;
