/** src/modules/ordenes_trabajo/ordenes_trabajo.routes.ts */

import { Router } from "express";
import { validate, validateQuery } from "../../server/middleware/validate";
import { requirePestana } from "../../server/shared/middlewares/pestana.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import {
  crearOrdenTrabajoSchema,
  actualizarOrdenTrabajoSchema,
  cambiarEstadoOrdenTrabajoSchema,
  cambiarTareasSchema,
  pausaOrdenSchema,
  asignarOrdenSchema,
  filtrosDeOrdenesSchema,
} from "../../server/schemas/ordenes_trabajo.schema";
import { OrdenesTrabajoController } from "./ordenes_trabajo.controller";
import fotosRouter from "./ordenes_trabajo.fotos.routes";
import costosRouter from "./ordenes_trabajo.costos.routes";
import repuestosRouter from "./ordenes_trabajo.repuestos.routes";
import { listarUnidadesParaElegir } from "../equipos/unidadesParaElegir";

const router = Router();

// Las unidades para elegir en el formulario: vienen del maestro (Flota o Mantenimiento), no de
// `/api/erp/equipos`. ANTES de "/:id" para que "unidades" no se tome por un id.
router.get("/unidades", asyncHandler(listarUnidadesParaElegir));

router.get(
  "/",
  validateQuery(filtrosDeOrdenesSchema),
  asyncHandler(OrdenesTrabajoController.getAll)
);
// «resumen» y «mecanicos» van ANTES de "/:id" para que no se tomen por un id.
router.get("/resumen", asyncHandler(OrdenesTrabajoController.getResumen));
router.get(
  "/mecanico/resumen",
  requireRole("mecanico"),
  asyncHandler(OrdenesTrabajoController.getResumenDelMecanico)
);
router.get(
  "/mecanicos",
  requireRole("admin", "operador", "jefe_mantenimiento"),
  asyncHandler(OrdenesTrabajoController.getMecanicos)
);
// Va ANTES que GET /:id a propósito -- si no, Express matchea
// "usuarios-asignables" como si fuera un :id.
router.get(
  "/usuarios-asignables",
  requireRole("admin", "operador", "jefe_mantenimiento"),
  asyncHandler(OrdenesTrabajoController.getUsuariosAsignables)
);
router.get(
  "/conformidad/personas",
  requireRole("admin"),
  asyncHandler(OrdenesTrabajoController.getQuienesConforman)
);
// Lo que una orden espera de la gente de mina («Mi jornada» del celular).
router.get(
  "/por-confirmar",
  requireRole(...ROLES_DE_LIDER),
  asyncHandler(OrdenesTrabajoController.getPorConfirmar)
);
router.get("/por-firmar", asyncHandler(OrdenesTrabajoController.getPorFirmar));
// Los repuestos (E5-11) y las horas y servicios (M14) de una orden: antes de «/:id».
router.use(repuestosRouter);
router.use(costosRouter);
router.use(fotosRouter);
// Los pasos de la OT de falla (F4). El líder tiene Órdenes solo para consultar: esta es su única escritura
// (la excepción está en modulo.middleware.ts). Las firmas se hacen en /api/erp/firmas.
router.get("/:id(\\d{1,9})/pasos", asyncHandler(OrdenesTrabajoController.getPasos));
router.patch(
  "/:id(\\d{1,9})/pasar-al-jefe",
  requireRole(...ROLES_DE_LIDER),
  asyncHandler(OrdenesTrabajoController.pasarAlJefe)
);
router.get("/:id", asyncHandler(OrdenesTrabajoController.getById));

router.post(
  "/",
  requireRole("admin", "operador", "jefe_mantenimiento"),
  validate(crearOrdenTrabajoSchema),
  asyncHandler(OrdenesTrabajoController.crear)
);

router.put(
  "/:id",
  requireRole("admin", "operador", "jefe_mantenimiento"),
  validate(actualizarOrdenTrabajoSchema),
  asyncHandler(OrdenesTrabajoController.actualizar)
);

// Transición de estado (iniciar/completar/cancelar): admin y operador,
// mismo criterio que Equipos -- a diferencia de IPERC, esto no es una
// aprobación que exija segregación de funciones, es la ejecución del
// trabajo por quien lo hace.
router.patch(
  "/:id/estado",
  requireRole("admin", "operador", "jefe_mantenimiento", "mecanico"),
  validate(cambiarEstadoOrdenTrabajoSchema),
  asyncHandler(OrdenesTrabajoController.cambiarEstado)
);

// «En espera» y reanudar (0221). PATCH: solo con señal.
router.patch(
  "/:id(\\d{1,9})/pausa",
  requireRole("admin", "operador", "jefe_mantenimiento", "mecanico"),
  validate(pausaOrdenSchema),
  asyncHandler(OrdenesTrabajoController.pausa)
);

// Agregar, marcar y quitar tareas (solo con señal). PATCH: no cuenta contra la cuota de órdenes.
router.patch(
  // Hasta 9 cifras: un id mayor no cabe en la columna y debe dar 404, no un 500 de la base.
  "/:id(\\d{1,9})/tareas",
  requireRole("admin", "operador", "jefe_mantenimiento", "mecanico"),
  validate(cambiarTareasSchema),
  asyncHandler(OrdenesTrabajoController.cambiarTareas)
);

// Asignar o quitar el mecánico, sin tocar el resto de la orden (solo con señal).
router.patch(
  "/:id(\\d{1,9})/asignado",
  requireRole("admin", "operador", "jefe_mantenimiento"),
  validate(asignarOrdenSchema),
  asyncHandler(OrdenesTrabajoController.asignar)
);

// La conformidad manda la casilla, no el rol (ni el administrador la trae por defecto). PATCH: solo con
// señal.
router.patch(
  "/:id(\\d{1,9})/conformidad",
  requirePestana("ordenes_trabajo", "conformidad:dar"),
  asyncHandler(OrdenesTrabajoController.darConformidad)
);

// El líder libera la unidad cuando la empresa lo pide (F5). Tiene Órdenes solo para consultar: esta es su
// segunda escritura (ver la excepción en modulo.middleware). Solo con señal.
router.patch(
  "/:id(\\d{1,9})/liberar-unidad",
  requireRole("admin", ...ROLES_DE_LIDER),
  asyncHandler(OrdenesTrabajoController.liberarUnidad)
);

router.delete("/:id", requireRole("admin"), asyncHandler(OrdenesTrabajoController.eliminar));

export default router;
