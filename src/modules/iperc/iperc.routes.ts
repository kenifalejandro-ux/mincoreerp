/** src/modules/iperc/iperc.routes.ts */

import { Router } from "express";
import { validate } from "../../server/middleware/validate";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import {
  crearIpercSchema,
  cambiarEstadoIpercSchema,
  cambiarEstadoLineaBaseSchema,
  crearLineaBaseSchema,
  elegirFirmantesSchema,
  reevaluarLineaBaseSchema,
  reglasDeSalidaSchema,
  usarUltimaSchema,
  queSeMuestraSchema,
  quienLaHaceSchema,
  corregirTareaSchema,
} from "../../server/schemas/iperc.schema";
import { IpercController } from "./iperc.controller";
import pdfRouter from "./iperc.pdf.routes";
import { listarUnidadesParaElegir, miUnidadAsignada } from "../equipos/unidadesParaElegir";

const router = Router();

// Línea Base
router.get("/lineas-base", asyncHandler(IpercController.getLineasBase));
router.get("/lineas-base/:id", asyncHandler(IpercController.getLineaBase));
router.post(
  "/lineas-base",
  requireRole("admin", "operador", "supervisor_ssoma"),
  validate(crearLineaBaseSchema),
  asyncHandler(IpercController.crearLineaBase)
);
// Evaluar con la matriz 5×5 una línea base que trae la evaluación vieja (4×4): la oficina o SSOMA; vuelve a borrador.
router.patch(
  "/lineas-base/:id/evaluacion",
  requireRole("admin", "operador", "supervisor_ssoma"),
  validate(reevaluarLineaBaseSchema),
  asyncHandler(IpercController.reevaluarLineaBase)
);
router.patch(
  "/lineas-base/:id/estado",
  requireRole("admin", "supervisor_ssoma"),
  validate(cambiarEstadoLineaBaseSchema),
  asyncHandler(IpercController.cambiarEstadoLineaBase)
);
// «Usar lo de la última vez» (#836): lo decide SSOMA (o el administrador), tarea por tarea.
router.patch(
  "/lineas-base/:id/usar-ultima",
  requireRole("admin", "supervisor_ssoma"),
  validate(usarUltimaSchema),
  asyncHandler(IpercController.cambiarUsarUltima)
);
// «Qué se muestra» (#837): qué riesgos y qué EPP ve quien llena esa tarea. También SSOMA o el administrador.
router.patch(
  "/lineas-base/:id/que-se-muestra",
  requireRole("admin", "supervisor_ssoma"),
  validate(queSeMuestraSchema),
  asyncHandler(IpercController.cambiarQueSeMuestra)
);
// Las áreas de Mantenimiento, para elegir la de una tarea (#832). ANTES de "/:id".
router.get(
  "/areas",
  requireRole("admin", "operador", "supervisor_ssoma"),
  asyncHandler(IpercController.areas)
);
// Corregir el nombre y el área de una tarea (#832). No toca sus peligros, así que sigue aprobada.
router.patch(
  "/lineas-base/:id/datos",
  requireRole("admin", "supervisor_ssoma"),
  validate(corregirTareaSchema),
  asyncHandler(IpercController.corregirTarea)
);
// «Asignado a» (#832): qué perfiles ven esa tarea en su celular. También SSOMA o el administrador.
router.patch(
  "/lineas-base/:id/quien-la-hace",
  requireRole("admin", "supervisor_ssoma"),
  validate(quienLaHaceSchema),
  asyncHandler(IpercController.cambiarQuienLaHace)
);
router.delete(
  "/lineas-base/:id",
  requireRole("admin"),
  asyncHandler(IpercController.eliminarLineaBase)
);

// Las líneas base aprobadas con sus peligros, para llenar en el celular (#771); se guarda para llenar sin señal. Cada
// persona recibe solo las de su perfil (#832).
router.get("/para-llenar", asyncHandler(IpercController.paraLlenar));

// Las unidades para elegir en el formulario: vienen del maestro (Flota o Mantenimiento), no de
// `/api/erp/equipos`. ANTES de "/:id" para que "unidades" no se tome por un id.
router.get("/unidades", asyncHandler(listarUnidadesParaElegir));
// La unidad asignada a quien llena: sale puesta en el IPERC del conductor de mina (#771). ANTES de "/:id".
router.get("/mi-unidad", asyncHandler(miUnidadAsignada));

// Firma de los compañeros (#771, PR 3b). ANTES de "/:id".
// «Por firmar»: los IPERC donde piden SU firma; lo ve quien trabaja en campo.
router.get(
  "/por-firmar",
  requireRole("conductor_mina", ...ROLES_DE_LIDER),
  asyncHandler(IpercController.porFirmar)
);
// La lista de compañeros entre los que elige quien llena el IPERC.
router.get(
  "/firmantes-posibles",
  requireRole("admin", "operador", "conductor_mina", ...ROLES_DE_LIDER),
  asyncHandler(IpercController.firmantesPosibles)
);

// Lo último que el conductor de mina registró en cada tarea que permite reutilizarlo (#836). ANTES de "/:id".
router.get("/ultimos", requireRole("conductor_mina"), asyncHandler(IpercController.ultimos));

// Cuándo el conductor sale, espera o no sale en esta empresa (#817). Las lee quien use IPERC (el celular las necesita
// para decirlo sin señal) y las cambia solo el administrador. ANTES de "/:id".
router.get("/reglas-salida", asyncHandler(IpercController.reglasDeSalida));
router.put(
  "/reglas-salida",
  requireRole("admin"),
  validate(reglasDeSalidaSchema),
  asyncHandler(IpercController.guardarReglasDeSalida)
);

// Los que un conductor de mina llenó y no puede empezar sin una respuesta (#803); con `?todos=1`, también los demás
// firmados que siguen sin aprobar (el celular del líder, #778). ANTES de "/:id".
router.get(
  "/por-responder",
  requireRole("admin", "supervisor_ssoma", ...ROLES_DE_LIDER),
  asyncHandler(IpercController.porResponder)
);

// Resúmenes en PDF (#756). ANTES de "/:id".
router.use(pdfRouter);

// Continuo / Específico (ver campo `tipo`)
router.get("/", asyncHandler(IpercController.getAll));
router.get("/:id", asyncHandler(IpercController.getById));
// Llenar el IPERC: la oficina como siempre, y el conductor y el líder de mina el suyo desde el celular (#771; el
// controlador no les deja armar uno a mano).
router.post(
  "/",
  requireRole("admin", "operador", "conductor_mina", ...ROLES_DE_LIDER),
  validate(crearIpercSchema),
  asyncHandler(IpercController.crear)
);

// Quien llenó el IPERC (o el administrador) elige quiénes deben firmarlo; el servicio comprueba que sea suyo.
router.put(
  "/:id/firmantes",
  requireRole("admin", "conductor_mina", ...ROLES_DE_LIDER),
  validate(elegirFirmantesSchema),
  asyncHandler(IpercController.elegirFirmantes)
);

// Aprobar/rechazar (#728): el administrador, los líderes de mina (solo lo de su alcance y nunca lo suyo) y el
// supervisor SSOMA (a los líderes y de respaldo). El veredicto fino lo da `iperc.aprobacion.ts` en el controlador.
router.patch(
  "/:id/estado",
  requireRole("admin", ...ROLES_DE_LIDER, "supervisor_ssoma"),
  validate(cambiarEstadoIpercSchema),
  asyncHandler(IpercController.cambiarEstado)
);

router.delete("/:id", requireRole("admin"), asyncHandler(IpercController.eliminar));

export default router;
