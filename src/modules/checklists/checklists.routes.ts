/** src/modules/checklists/checklists.routes.ts */

import { Router } from "express";
import { validate, validateQuery } from "../../server/middleware/validate";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { withTenant } from "../../server/config/database";
import { getTenantId } from "../../server/shared/utils/request";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { requirePestana } from "../../server/shared/middlewares/pestana.middleware";
import {
  filtrosDeListaSchema,
  crearPlantillaSchema,
  crearChecklistSchema,
  editarPlantillaSchema,
  areaPlantillaSchema,
  perfilesPlantillaSchema,
  estadoPlantillaSchema,
  restaurarPlantillaSchema,
  decidirSalidaSchema,
} from "../../server/schemas/checklists.schema";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import { ChecklistsController } from "./checklists.controller";
import { leerAreasParaChecklist } from "./checklists.areas";
import fotosRouter from "./checklists.fotos.routes";
import pdfRouter from "./checklists.pdf.routes";
import { FormatosController } from "./checklists.formatos.controller";
import { listarUnidadesParaElegir, miUnidadAsignada } from "../equipos/unidadesParaElegir";

const router = Router();

// Plantillas
router.get("/plantillas", asyncHandler(ChecklistsController.getPlantillas));
router.get("/plantillas/:id", asyncHandler(ChecklistsController.getPlantilla));
router.post(
  "/plantillas",
  requireRole("admin", "operador"),
  validate(crearPlantillaSchema),
  asyncHandler(ChecklistsController.crearPlantilla)
);
// Versiones de un formato (E5-1). Las editan quienes hoy los crean.
router.get("/plantillas/:id(\\d+)/versiones", asyncHandler(FormatosController.versiones));
router.put(
  "/plantillas/:id(\\d+)",
  requireRole("admin", "operador"),
  validate(editarPlantillaSchema),
  asyncHandler(FormatosController.editar)
);
router.post(
  "/plantillas/:id(\\d+)/versiones/:version(\\d+)/restaurar",
  requireRole("admin", "operador"),
  validate(restaurarPlantillaSchema),
  asyncHandler(FormatosController.restaurar)
);
router.patch(
  "/plantillas/:id(\\d+)/area",
  requireRole("admin", "operador"),
  validate(areaPlantillaSchema),
  asyncHandler(FormatosController.area)
);
// «Asignado a» (#833): qué perfiles ven el formato en su celular.
router.patch(
  "/plantillas/:id(\\d+)/perfiles",
  requireRole("admin", "operador"),
  validate(perfilesPlantillaSchema),
  asyncHandler(FormatosController.perfiles)
);
router.patch(
  "/plantillas/:id(\\d+)/estado",
  requireRole("admin", "operador"),
  validate(estadoPlantillaSchema),
  asyncHandler(FormatosController.estado)
);
router.delete(
  "/plantillas/:id",
  requireRole("admin"),
  asyncHandler(ChecklistsController.eliminarPlantilla)
);

// Las unidades para elegir en el formulario: vienen del maestro (Flota o Mantenimiento), no de
// `/api/erp/equipos`. ANTES de "/:id" para que "unidades" no se tome por un id.
router.get("/unidades", asyncHandler(listarUnidadesParaElegir));

// Las áreas y el área de cada unidad, para proponer el formato por área (#770). Vacío sin Mantenimiento.
router.get(
  "/areas",
  asyncHandler(async (req, res) => {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => leerAreasParaChecklist(client, tenantId)));
  })
);

// La unidad que Equipos le asignó a quien llena (#764): «Mi jornada» la propone en la fatiga y el checklist.
// Sin unidad asignada, o sin maestro de unidades, responde `data: null`.
router.get("/mi-unidad", asyncHandler(miUnidadAsignada));

// Fotos de las fallas (0223).
router.use(fotosRouter);

// Resúmenes en PDF (#755).
router.use(pdfRouter);

// Checklists llenados
router.get("/", validateQuery(filtrosDeListaSchema), asyncHandler(ChecklistsController.getAll));
// ANTES de "/:id" para que "hoy" no se tome por un id.
router.get("/hoy", asyncHandler(ChecklistsController.getDeHoy));
router.get("/filtros", asyncHandler(ChecklistsController.getOpcionesDeFiltro));
router.get("/:id", asyncHandler(ChecklistsController.getById));
// Llenar un checklist: también los conductores (mina y ruta) y el líder (cada uno ve solo lo suyo, ver
// soloLoSuyo.service.ts).
router.post(
  "/",
  requireRole("admin", "operador", "conductor_mina", "conductor_ruta", ...ROLES_DE_LIDER),
  validate(crearChecklistSchema),
  asyncHandler(ChecklistsController.crear)
);
// Decidir la salida de una unidad con fallas menores: manda la casilla, no el rol. PATCH: no se encola sin
// señal. Hasta 9 cifras: un id mayor no cabe en la columna.
router.patch(
  "/:id(\\d{1,9})/salida",
  requirePestana("checklists", "salida:autorizar"),
  validate(decidirSalidaSchema),
  asyncHandler(ChecklistsController.decidirSalida)
);
router.delete("/:id", requireRole("admin"), asyncHandler(ChecklistsController.eliminar));

export default router;
