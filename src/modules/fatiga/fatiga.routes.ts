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
import {
  rangoDeFechasSchema,
  type RangoDeFechasInput,
} from "../../server/schemas/rangoDeFechas.schema";
import { nombreDeEmpresa } from "../../server/services/pdfBase.service";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { llenadoSinSenal } from "../../server/shared/utils/llenadoSinSenal";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { tieneUnidades } from "../../server/shared/utils/modulos";
import { armarRespuestaCursor, parseCursorPaginacion } from "../../server/shared/utils/pagination";
import { getTenantId } from "../../server/shared/utils/request";
import { esLider, ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import { FORMATO_DE_FATIGA, LICENCIAS, PREGUNTAS_DE_FATIGA } from "./fatiga.formato";
import { pdfDeFatiga, pdfDeResumen, type FilaParaPdf } from "./fatiga.pdf";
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
    // «Lo que me toca firmar»: los líderes, a sus conductores; SSOMA, a los líderes. A los demás, nada que firmar.
    const quien = esLider(req.usuario!.rol)
      ? "lider"
      : req.usuario!.rol === "supervisor_ssoma"
        ? "ssoma"
        : null;
    if (filtros.revision === "mia" && !quien) {
      res.json(armarRespuestaCursor([], paginacion.pageSize));
      return;
    }
    const filas = await withTenant(tenantId, async (client) =>
      FatigaService.lista(
        client,
        tenantId,
        paginacion,
        tieneUnidades(req.usuario),
        {
          resultado: filtros.resultado,
          soloSinRevision: filtros.revision !== undefined,
          porFirmarDe:
            filtros.revision === "mia" && quien ? { quien, usuarioId: req.usuario!.id } : undefined,
          desde: filtros.desde,
          hasta: filtros.hasta,
          usuarioId: filtros.usuario_id,
        },
        await visibilidadDe(client, tenantId, req.usuario!)
      )
    );
    res.json(armarRespuestaCursor(filas, paginacion.pageSize));
  })
);

/** Las personas para el filtro de la lista: solo las que aparecen en lo que se puede ver. */
router.get(
  "/personas",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, async (client) =>
        FatigaService.personas(
          client,
          tenantId,
          await visibilidadDe(client, tenantId, req.usuario!)
        )
      )
    );
  })
);

/** El resumen de un rango en PDF: SSOMA y el administrador, todo; el líder, el de su equipo. */
router.get(
  "/resumen/pdf",
  requireRole("admin", "supervisor_ssoma", ...ROLES_DE_LIDER),
  validateQuery(rangoDeFechasSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { desde, hasta } = req.validatedQuery as RangoDeFechasInput;
    const { filas, empresa } = await withTenant(tenantId, async (client) => ({
      filas: await FatigaService.rango(
        client,
        tenantId,
        desde,
        hasta,
        tieneUnidades(req.usuario),
        await visibilidadDe(client, tenantId, req.usuario!)
      ),
      empresa: await nombreDeEmpresa(client, tenantId),
    }));
    const pdf = await pdfDeResumen(filas as FilaParaPdf[], { desde, hasta }, empresa);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="fatiga-${desde}-${hasta}.pdf"`);
    res.send(pdf);
  })
);

/** El resumen de un test en PDF: lo descarga quien puede verlo. */
router.get(
  "/:id(\\d+)/pdf",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { fila, empresa } = await withTenant(tenantId, async (client) => ({
      fila: await FatigaService.porId(
        client,
        tenantId,
        Number(req.params.id),
        tieneUnidades(req.usuario),
        await visibilidadDe(client, tenantId, req.usuario!)
      ),
      empresa: await nombreDeEmpresa(client, tenantId),
    }));
    if (!fila) throw new AppError(404, "Fatiga no encontrada");
    const pdf = await pdfDeFatiga(fila as FilaParaPdf, empresa);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="fatiga-${req.params.id}.pdf"`);
    res.send(pdf);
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
  requireRole("admin", "operador", "conductor_mina", "conductor_ruta", ...ROLES_DE_LIDER),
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
      FatigaService.crear(
        client,
        tenantId,
        req.usuario!.id,
        data,
        conUnidades,
        llenadoSinSenal(req)
      )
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
