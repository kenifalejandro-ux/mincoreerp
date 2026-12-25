/** src/modules/iperc/iperc.routes.ts */

import { Router } from "express";
import { validate } from "../../server/middleware/validate";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import {
  crearIpercSchema,
  cambiarEstadoIpercSchema,
  crearLineaBaseSchema,
  reevaluarLineaBaseSchema,
} from "../../server/schemas/iperc.schema";
import { IpercController } from "./iperc.controller";
import pdfRouter from "./iperc.pdf.routes";
import { listarUnidadesParaElegir } from "../equipos/unidadesParaElegir";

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
  validate(cambiarEstadoIpercSchema),
  asyncHandler(IpercController.cambiarEstadoLineaBase)
);
router.delete(
  "/lineas-base/:id",
  requireRole("admin"),
  asyncHandler(IpercController.eliminarLineaBase)
);

// Las líneas base aprobadas con sus peligros, para llenar en el celular (#771); se guarda para llenar sin señal.
router.get("/para-llenar", asyncHandler(IpercController.paraLlenar));

// Las unidades para elegir en el formulario: vienen del maestro (Flota o Mantenimiento), no de
// `/api/erp/equipos`. ANTES de "/:id" para que "unidades" no se tome por un id.
router.get("/unidades", asyncHandler(listarUnidadesParaElegir));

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
