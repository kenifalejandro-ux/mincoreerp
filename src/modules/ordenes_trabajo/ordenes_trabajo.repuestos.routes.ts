/** src/modules/ordenes_trabajo/ordenes_trabajo.repuestos.routes.ts
 *
 * Los repuestos usados en una orden (E5-11): se ven con el módulo; anotan y quitan admin y operador, y solo con señal
 * (no están en la cola sin señal). Se monta ANTES de «/:id» en ordenes_trabajo.routes.ts. */
import { Router, type Request, type Response } from "express";

import { withTenant } from "../../server/config/database";
import { validate, validateQuery } from "../../server/middleware/validate";
import {
  anotarRepuestoSchema,
  buscarCatalogoSchema,
  type AnotarRepuestoInput,
  type BuscarCatalogoInput,
} from "../../server/schemas/ordenes_trabajo.schema";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { getTenantId } from "../../server/shared/utils/request";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { buscarEnElCatalogo } from "../repuestos/repuestos.catalogo";
import { anotarRepuesto, quitarRepuesto, repuestosDeLaOrden } from "./ordenes_trabajo.repuestos";
import { exigirOrdenVisible } from "./ordenes_trabajo.consulta";

const router = Router();
const escribe = requireRole("admin", "operador", "jefe_mantenimiento");

/** Un id que no cabe en la base es algo que no existe: 404 y no un 500. */
const idDe = (valor: string | string[], mensaje: string, tope: number) => {
  const id = Number(valor);
  if (!Number.isSafeInteger(id) || id > tope) throw new AppError(404, mensaje);
  return id;
};
const ordenDe = (req: Request) =>
  idDe(req.params.id, "Orden de trabajo no encontrada", 2_147_483_647);

const auditar = (req: Request, accion: string, detalle: Record<string, unknown>) =>
  registrarAuditoria({
    accion,
    tenantId: getTenantId(req),
    usuarioId: req.usuario!.id,
    detalle,
    contexto: contextoAuditoriaModulo(req),
  });

// Antes que «/:id/repuestos»: «repuestos» no se toma por un id.
router.get(
  "/repuestos/catalogo",
  requireRole("admin", "operador", "jefe_mantenimiento"),
  validateQuery(buscarCatalogoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { q } = req.validatedQuery as BuscarCatalogoInput;
    res.json(await withTenant(tenantId, (client) => buscarEnElCatalogo(client, tenantId, q)));
  })
);

router.get(
  "/:id(\\d{1,15})/repuestos",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    res.json(
      await withTenant(tenantId, async (client) => {
        await exigirOrdenVisible(
          client,
          tenantId,
          ordenId,
          await visibilidadDe(client, tenantId, req.usuario!)
        );
        return repuestosDeLaOrden(client, tenantId, ordenId);
      })
    );
  })
);

router.post(
  "/:id(\\d{1,15})/repuestos",
  escribe,
  validate(anotarRepuestoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const data = req.validatedBody as AnotarRepuestoInput;
    const { fila, creado } = await withTenant(tenantId, (client) =>
      anotarRepuesto(client, tenantId, req.usuario!.id, ordenId, data)
    );
    if (creado) {
      await auditar(req, "ordenes_trabajo.repuesto_anotar", {
        ordenTrabajoId: ordenId,
        lineaId: fila.id,
        repuestoId: fila.repuesto_id,
        cantidad: fila.cantidad,
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", {
        ordenTrabajoId: ordenId,
      });
    }
    res.status(creado ? 201 : 200).json(fila ?? { ok: true });
  })
);

router.delete(
  "/:id(\\d{1,15})/repuestos/:lineaId(\\d{1,15})",
  escribe,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const lineaId = idDe(
      req.params.lineaId,
      "Ese repuesto no está en la orden",
      9_007_199_254_740_991
    );
    const quitada = await withTenant(tenantId, (client) =>
      quitarRepuesto(client, tenantId, ordenId, lineaId)
    );
    await auditar(req, "ordenes_trabajo.repuesto_quitar", {
      ordenTrabajoId: ordenId,
      lineaId,
      repuestoId: quitada.repuesto_id,
      cantidad: quitada.cantidad,
    });
    await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", {
      ordenTrabajoId: ordenId,
    });
    res.json({ ok: true });
  })
);

export default router;
