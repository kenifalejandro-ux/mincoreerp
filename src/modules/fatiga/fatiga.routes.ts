/** src/modules/fatiga/fatiga.routes.ts */
import { Router, type Request, type Response } from "express";

import { withTenant } from "../../server/config/database";
import { validate, validateQuery } from "../../server/middleware/validate";
import {
  crearFatigaSchema,
  filtrosDeFatigaSchema,
  type CrearFatigaInput,
  type FiltrosDeFatigaInput,
} from "../../server/schemas/fatiga.schema";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { tieneUnidades } from "../../server/shared/utils/modulos";
import { armarRespuestaCursor, parseCursorPaginacion } from "../../server/shared/utils/pagination";
import { getTenantId } from "../../server/shared/utils/request";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import { FORMATO_DE_FATIGA, LICENCIAS, PREGUNTAS_DE_FATIGA } from "./fatiga.formato";
import { FatigaService } from "./fatiga.service";

const router = Router();

/** Las preguntas del test, para que el celular las muestre sin repetirlas en el cliente. */
router.get("/formato", (_req: Request, res: Response) => {
  res.json({
    formato: FORMATO_DE_FATIGA,
    licencias: LICENCIAS,
    preguntas: PREGUNTAS_DE_FATIGA.map((p) => ({
      n: p.n,
      texto: p.texto,
      detalle_si_si: p.detalleSiSi,
      admite_detalle: p.admiteDetalle,
    })),
  });
});

router.get(
  "/",
  validateQuery(filtrosDeFatigaSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const paginacion = parseCursorPaginacion(req.query);
    const filtros = req.validatedQuery as FiltrosDeFatigaInput;
    const filas = await withTenant(tenantId, async (client) =>
      FatigaService.lista(
        client,
        tenantId,
        paginacion,
        tieneUnidades(req.usuario),
        { resultado: filtros.resultado, soloSinRevision: filtros.revision === "pendiente" },
        await visibilidadDe(client, tenantId, req.usuario!)
      )
    );
    res.json(armarRespuestaCursor(filas, paginacion.pageSize));
  })
);

router.get(
  "/:id(\\d+)",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const fila = await withTenant(tenantId, async (client) =>
      FatigaService.porId(
        client,
        tenantId,
        Number(req.params.id),
        tieneUnidades(req.usuario),
        await visibilidadDe(client, tenantId, req.usuario!)
      )
    );
    if (!fila) throw new AppError(404, "Fatiga no encontrada");
    res.json(fila);
  })
);

router.post(
  "/",
  requireRole("admin", "operador", "conductor_mina", ...ROLES_DE_LIDER),
  validate(crearFatigaSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as CrearFatigaInput;
    const conUnidades = tieneUnidades(req.usuario);
    if (data.equipo_id !== undefined && !conUnidades) {
      throw new AppError(
        400,
        "Esta empresa no tiene Registro de unidades: escribe el activo en texto"
      );
    }
    const { fila, creado } = await withTenant(tenantId, (client) =>
      FatigaService.crear(client, tenantId, req.usuario!.id, data, conUnidades)
    );
    // Un reintento (la respuesta se perdió) no se audita ni se avisa dos veces.
    if (creado && fila) {
      await registrarAuditoria({
        accion: "fatiga.registrar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { fatigaId: fila.id, resultado: fila.resultado },
        contexto: contextoAuditoriaModulo(req),
      });
      // Se avisa en vivo: el líder ve de inmediato quién no conduce hoy o necesita evaluación médica.
      await publicarEventoTenant(tenantId, "fatiga.registrada", {
        fatigaId: fila.id,
        resultado: fila.resultado,
      });
    }
    res.status(creado ? 201 : 200).json(fila);
  })
);

export default router;
