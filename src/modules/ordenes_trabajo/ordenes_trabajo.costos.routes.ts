/** src/modules/ordenes_trabajo/ordenes_trabajo.costos.routes.ts
 *
 * Horas de taller y servicios externos de una orden (M14): se ven con el módulo; anotan y quitan admin y operador,
 * y solo con señal (no están en la cola sin señal). Se monta ANTES de «/:id» en ordenes_trabajo.routes.ts. */
import { Router, type Request, type Response } from "express";

import { withTenant } from "../../server/config/database";
import { validate } from "../../server/middleware/validate";
import {
  anotarHorasSchema,
  anotarServicioSchema,
  type AnotarHorasInput,
  type AnotarServicioInput,
} from "../../server/schemas/ordenes_trabajo.schema";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { visibilidadDeOrdenes } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { getTenantId } from "../../server/shared/utils/request";
import {
  anotarHoras,
  anotarServicio,
  costosDeLaOrden,
  quitarCosto,
  type TipoDeCosto,
} from "./ordenes_trabajo.costos";
import { noVeCostosNiPrecios } from "./ordenes_trabajo.mecanico";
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

router.get(
  "/:id(\\d{1,15})/costos",
  asyncHandler(async (req: Request, res: Response) => {
    if (noVeCostosNiPrecios(req.usuario))
      throw new AppError(403, "Los costos no están disponibles para este perfil");
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    res.json(
      await withTenant(tenantId, async (client) => {
        await exigirOrdenVisible(
          client,
          tenantId,
          ordenId,
          await visibilidadDeOrdenes(client, tenantId, req.usuario!)
        );
        return costosDeLaOrden(client, tenantId, ordenId);
      })
    );
  })
);

router.post(
  "/:id(\\d{1,15})/horas",
  escribe,
  validate(anotarHorasSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const data = req.validatedBody as AnotarHorasInput;
    const { fila, creado } = await withTenant(tenantId, (client) =>
      anotarHoras(client, tenantId, req.usuario!.id, ordenId, data)
    );
    if (creado) {
      await auditar(req, "ordenes_trabajo.horas_anotar", {
        ordenTrabajoId: ordenId,
        lineaId: fila.id,
        mecanicoId: fila.mecanico_id,
        fecha: fila.fecha,
        horas: fila.horas,
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", {
        ordenTrabajoId: ordenId,
      });
    }
    res.status(creado ? 201 : 200).json(fila ?? { ok: true });
  })
);

router.post(
  "/:id(\\d{1,15})/servicios",
  escribe,
  validate(anotarServicioSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const data = req.validatedBody as AnotarServicioInput;
    const { fila, creado } = await withTenant(tenantId, (client) =>
      anotarServicio(client, tenantId, req.usuario!.id, ordenId, data)
    );
    if (creado) {
      await auditar(req, "ordenes_trabajo.servicio_anotar", {
        ordenTrabajoId: ordenId,
        lineaId: fila.id,
        descripcion: fila.descripcion,
        monto: fila.monto,
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", {
        ordenTrabajoId: ordenId,
      });
    }
    res.status(creado ? 201 : 200).json(fila ?? { ok: true });
  })
);

for (const tipo of ["horas", "servicios"] as TipoDeCosto[]) {
  router.delete(
    `/:id(\\d{1,15})/${tipo}/:lineaId(\\d{1,15})`,
    escribe,
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = getTenantId(req);
      const ordenId = ordenDe(req);
      const lineaId = idDe(req.params.lineaId, "No está en la orden", 9_007_199_254_740_991);
      const quitada = await withTenant(tenantId, (client) =>
        quitarCosto(client, tenantId, tipo, ordenId, lineaId)
      );
      await auditar(
        req,
        tipo === "horas" ? "ordenes_trabajo.horas_quitar" : "ordenes_trabajo.servicio_quitar",
        tipo === "horas"
          ? { ordenTrabajoId: ordenId, lineaId, fecha: quitada.fecha, horas: quitada.horas }
          : {
              ordenTrabajoId: ordenId,
              lineaId,
              descripcion: quitada.descripcion,
              monto: quitada.monto,
            }
      );
      await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", {
        ordenTrabajoId: ordenId,
      });
      res.json({ ok: true });
    })
  );
}

export default router;
