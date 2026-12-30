/** src/modules/iperc/iperc.pdf.routes.ts
 *
 * Los resúmenes en PDF del IPERC (#756): uno (lo baja quien puede ver ese IPERC) y el de un rango de días
 * (administrador, SSOMA y líderes, cada uno con lo que le toca ver: «solo lo suyo»).
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { withTenant } from "../../server/config/database";
import { validateQuery } from "../../server/middleware/validate";
import { rangoDeFechasSchema } from "../../server/schemas/rangoDeFechas.schema";
import { nombreDeEmpresa } from "../../server/services/pdfBase.service";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { getTenantId } from "../../server/shared/utils/request";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import { pdfDeIpercFormato } from "./iperc.formato.pdf";
import { pdfDeIperc, pdfDeResumenDeIpercs, type IpercParaPdf } from "./iperc.pdf";
import { IpercService } from "./iperc.service";

const router = Router();

/** El rango y, si se pide, solo los de un tipo: la pantalla tiene una lista por tipo (#860). */
const resumenSchema = rangoDeFechasSchema.and(
  z.object({ tipo: z.enum(["continuo", "especifico"]).optional() })
);

const enviarPdf = (res: Response, pdf: Buffer, nombre: string) => {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
  res.send(pdf);
};

router.get(
  "/resumen/pdf",
  requireRole("admin", "supervisor_ssoma", ...ROLES_DE_LIDER),
  validateQuery(resumenSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { desde, hasta, tipo } = req.validatedQuery as z.infer<typeof resumenSchema>;
    const { filas, empresa } = await withTenant(tenantId, async (client) => ({
      filas: await IpercService.rango(
        client,
        tenantId,
        desde,
        hasta,
        await visibilidadDe(client, tenantId, req.usuario!),
        tipo
      ),
      empresa: await nombreDeEmpresa(client, tenantId),
    }));
    enviarPdf(
      res,
      await pdfDeResumenDeIpercs(filas as IpercParaPdf[], { desde, hasta }, empresa, tipo),
      `iperc-${desde}-${hasta}.pdf`
    );
  })
);

router.get(
  "/:id(\\d{1,9})/pdf",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { fila, empresa, firma, firmaSupervisor, firmantes } = await withTenant(
      tenantId,
      async (client) => {
        const fila = await IpercService.getById(
          client,
          tenantId,
          Number(req.params.id),
          await visibilidadDe(client, tenantId, req.usuario!)
        );
        return {
          fila,
          empresa: await nombreDeEmpresa(client, tenantId),
          // La firma de quien lo llenó va en su renglón del formato; solo hace falta si se imprime con él.
          firma:
            fila?.formato_version && fila.usuario_id
              ? await IpercService.firmaDelAutor(client, tenantId, fila.id, fila.usuario_id)
              : null,
          // La de quien aprobó: va junto a su nombre en «Supervisor que autoriza».
          firmaSupervisor:
            fila?.formato_version && fila.estado === "aprobado" && fila.aprobado_por
              ? await IpercService.firmaDelAutor(client, tenantId, fila.id, fila.aprobado_por)
              : null,
          // Los compañeros que firmaron desde su celular: van en los renglones 2 a 20 de «Trabajadores».
          firmantes: fila?.formato_version
            ? await IpercService.firmantesParaPdf(client, tenantId, fila.id)
            : [],
        };
      }
    );
    if (!fila) throw new AppError(404, "IPERC no encontrado");
    // Con hoja del formato (los IPERC llenados con el 5×5) se imprime igual que el papel; los anteriores, el resumen.
    const pdf = fila.formato_version
      ? await pdfDeIpercFormato(fila as IpercParaPdf, empresa, firma, firmaSupervisor, firmantes)
      : await pdfDeIperc(fila as IpercParaPdf, empresa);
    enviarPdf(res, pdf, `iperc-${req.params.id}.pdf`);
  })
);

export default router;
