/** src/modules/checklists/checklists.pdf.routes.ts
 *
 * Los resúmenes en PDF del checklist (#755): uno (lo baja quien puede ver ese checklist) y el de un rango de días
 * (administrador, SSOMA y líderes, cada uno con lo que le toca ver: «solo lo suyo»).
 */
import { Router, type Request, type Response } from "express";

import { withTenant } from "../../server/config/database";
import { validateQuery } from "../../server/middleware/validate";
import {
  rangoDeFechasSchema,
  type RangoDeFechasInput,
} from "../../server/schemas/rangoDeFechas.schema";
import { trazoDeFirmaDelLider } from "../../server/services/firmaDelLider.service";
import { nombreDeEmpresa } from "../../server/services/pdfBase.service";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { tieneUnidades } from "../../server/shared/utils/modulos";
import { getTenantId } from "../../server/shared/utils/request";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import { pdfDeChecklist, pdfDeResumenDeChecklists, type ChecklistParaPdf } from "./checklists.pdf";
import { ChecklistsService } from "./checklists.service";

const router = Router();

const enviarPdf = (res: Response, pdf: Buffer, nombre: string) => {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
  res.send(pdf);
};

router.get(
  "/resumen/pdf",
  requireRole("admin", "supervisor_ssoma", ...ROLES_DE_LIDER),
  validateQuery(rangoDeFechasSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { desde, hasta } = req.validatedQuery as RangoDeFechasInput;
    const { filas, empresa } = await withTenant(tenantId, async (client) => ({
      filas: await ChecklistsService.rango(
        client,
        tenantId,
        desde,
        hasta,
        tieneUnidades(req.usuario),
        await visibilidadDe(client, tenantId, req.usuario!)
      ),
      empresa: await nombreDeEmpresa(client, tenantId),
    }));
    enviarPdf(
      res,
      await pdfDeResumenDeChecklists(filas as ChecklistParaPdf[], { desde, hasta }, empresa),
      `checklists-${desde}-${hasta}.pdf`
    );
  })
);

router.get(
  "/:id(\\d{1,9})/pdf",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { fila, empresa, trazo } = await withTenant(tenantId, async (client) => ({
      fila: await ChecklistsService.getById(
        client,
        tenantId,
        Number(req.params.id),
        tieneUnidades(req.usuario),
        await visibilidadDe(client, tenantId, req.usuario!)
      ),
      empresa: await nombreDeEmpresa(client, tenantId),
      trazo: await trazoDeFirmaDelLider(client, tenantId, Number(req.params.id)),
    }));
    if (!fila) throw new AppError(404, "Checklist no encontrado");
    enviarPdf(
      res,
      await pdfDeChecklist(fila as ChecklistParaPdf, empresa, trazo),
      `checklist-${req.params.id}.pdf`
    );
  })
);

export default router;
