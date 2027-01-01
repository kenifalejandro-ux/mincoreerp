/** src/server/routes/jornada.ts
 *
 * El resumen de la jornada (#774), montado en /api/erp/jornada. El conductor de mina ve lo suyo; el líder, lo suyo y
 * lo de su equipo; SSOMA y el administrador, lo de todos (soloLoSuyo.service.ts). Los horarios de los turnos (#813)
 * se leen acá y se guardan en Mantenimiento → Configuración.
 */
import { Router, type Request, type Response } from "express";

import { withTenant } from "../config/database";
import { validateQuery } from "../middleware/validate";
import {
  jornadaPdfSchema,
  jornadaSchema,
  type JornadaInput,
  type JornadaPdfInput,
} from "../schemas/jornada.schema";
import { leerTurnos } from "../services/jornadaTurnos.service";
import { nombreDeEmpresa } from "../services/pdfBase.service";
import { pdfDeJornada } from "../services/resumenJornada.pdf";
import {
  jornadaAbiertaDe,
  jornadasDelDia,
  type Jornada,
  type PartesDeLaJornada,
} from "../services/resumenJornada.service";
import { visibilidadDe } from "../services/soloLoSuyo.service";
import { AppError } from "../shared/middlewares/error.middleware";
import { requireRole } from "../shared/middlewares/roles.middleware";
import { asyncHandler } from "../shared/utils/asyncHandler";
import { tieneModulo, tieneUnidades } from "../shared/utils/modulos";
import { getTenantId } from "../shared/utils/request";
import { ROLES_DE_LIDER } from "../shared/utils/rolesDeLider";

function partesDe(req: Request): PartesDeLaJornada {
  const partes = {
    fatiga: tieneModulo(req.usuario, "fatiga"),
    checklists: tieneModulo(req.usuario, "checklists"),
    iperc: tieneModulo(req.usuario, "iperc"),
    unidades: tieneUnidades(req.usuario),
  };
  if (!partes.fatiga && !partes.checklists && !partes.iperc) {
    throw new AppError(403, "No tienes acceso al resumen de la jornada");
  }
  return partes;
}

export function createJornadaRouter() {
  const router = Router();
  router.use(
    requireRole("admin", "supervisor_ssoma", "conductor_mina", "conductor_ruta", ...ROLES_DE_LIDER)
  );

  router.get(
    "/",
    validateQuery(jornadaSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = getTenantId(req);
      const { fecha } = req.validatedQuery as JornadaInput;
      const partes = partesDe(req);
      const data = await withTenant(tenantId, async (client) =>
        jornadasDelDia(
          client,
          tenantId,
          fecha,
          await visibilidadDe(client, tenantId, req.usuario!),
          partes
        )
      );
      res.json({ data });
    })
  );

  // Mi jornada abierta (#813): la del turno noche sigue abierta pasada la medianoche. ANTES de cualquier «/:x».
  router.get(
    "/actual",
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = getTenantId(req);
      const partes = partesDe(req);
      res.json(
        await withTenant(tenantId, (client) =>
          jornadaAbiertaDe(client, tenantId, req.usuario!.id, partes)
        )
      );
    })
  );

  // ¿El líder ya tiene a quién liderar? Sin equipo, «al día» sería mentira: no le llega nada de nadie.
  router.get(
    "/mi-equipo",
    requireRole(...ROLES_DE_LIDER),
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = getTenantId(req);
      const suyo = await withTenant(tenantId, (client) =>
        visibilidadDe(client, tenantId, req.usuario!)
      );
      res.json({
        con_equipo: !!suyo && (suyo.usuarioIds.length > 1 || suyo.equipoIds.length > 0),
      });
    })
  );

  router.get(
    "/turnos",
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = getTenantId(req);
      res.json({ data: await withTenant(tenantId, (client) => leerTurnos(client, tenantId)) });
    })
  );

  router.get(
    "/pdf",
    validateQuery(jornadaPdfSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const tenantId = getTenantId(req);
      const { fecha, usuarioId = req.usuario!.id } = req.validatedQuery as JornadaPdfInput;
      const partes = partesDe(req);
      const { jornada, empresa } = await withTenant(tenantId, async (client) => {
        const todas = await jornadasDelDia(
          client,
          tenantId,
          fecha,
          await visibilidadDe(client, tenantId, req.usuario!),
          partes
        );
        let jornada: Jornada | undefined = todas.find((j) => j.usuario_id === usuarioId);
        // La propia sin nada todavía también se puede bajar: dice que no hay registros.
        if (!jornada && usuarioId === req.usuario!.id) {
          const yo = await client.query<{ nombre: string }>(
            `SELECT nombre FROM usuarios WHERE id = $1 AND tenant_id = $2`,
            [usuarioId, tenantId]
          );
          jornada = {
            usuario_id: usuarioId,
            usuario_nombre: yo.rows[0]?.nombre ?? "",
            ...(partes.fatiga && { fatiga: [] }),
            ...(partes.checklists && { checklists: [] }),
            ...(partes.iperc && { ipercs: [] }),
          };
        }
        return { jornada, empresa: await nombreDeEmpresa(client, tenantId) };
      });
      if (!jornada) throw new AppError(404, "No hay jornada de esa persona en ese día");
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="jornada-${fecha}.pdf"`);
      res.send(await pdfDeJornada(jornada, fecha, empresa));
    })
  );

  return router;
}
