/** src/server/routes/jornada.ts
 *
 * El resumen de la jornada (#774), montado en /api/erp/jornada. Solo lectura. El conductor de mina ve lo suyo; el
 * líder, lo suyo y lo de su equipo; SSOMA y el administrador, lo de todos (soloLoSuyo.service.ts).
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
import { nombreDeEmpresa } from "../services/pdfBase.service";
import { pdfDeJornada } from "../services/resumenJornada.pdf";
import {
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
  router.use(requireRole("admin", "supervisor_ssoma", "conductor_mina", ...ROLES_DE_LIDER));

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
