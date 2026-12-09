/** src/modules/mantenimiento/mantenimiento.lideres.routes.ts
 *
 * Turnos del personal y alcance del líder (0219, F2b-1a): ver mantenimiento.lideres.ts.
 *
 * Por ahora lo configura SOLO el administrador (el perfil «Líder de mina» todavía no tiene ningún módulo; abrirle
 * lo suyo, como asignar turnos a su gente, es la entrega siguiente). La lista de turnos la ve cualquiera que tenga
 * el módulo, igual que las áreas. Cada cambio deja quién lo hizo y qué ids toca en la auditoría de la empresa.
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { withTenant } from "../../server/config/database";
import { validate } from "../../server/middleware/validate";
import {
  asignarTurnoSchema,
  crearTurnoMantenimientoSchema,
  guardarAlcanceLiderSchema,
  type AsignarTurnoInput,
  type CrearTurnoMantenimientoInput,
  type GuardarAlcanceLiderInput,
} from "../../server/schemas/mantenimiento.schema";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { getTenantId } from "../../server/shared/utils/request";
import {
  alcanceDelLider,
  asignarTurno,
  crearTurno,
  guardarAlcance,
  leerAlcance,
  listarLideres,
  listarPersonal,
  listarTurnos,
  quitarTurno,
} from "./mantenimiento.lideres";

const router = Router();
const soloAdmin = requireRole("admin");

const uuidSchema = z.string().uuid();
function uuidDe(req: Request): string {
  const r = uuidSchema.safeParse(req.params.id);
  if (!r.success) throw new AppError(400, "El identificador de la persona no es válido");
  return r.data;
}

router.get(
  "/turnos",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => listarTurnos(client, tenantId)));
  })
);

router.post(
  "/turnos",
  soloAdmin,
  validate(crearTurnoMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { nombre } = req.validatedBody as CrearTurnoMantenimientoInput;
    let turno;
    try {
      turno = await withTenant(tenantId, (client) =>
        crearTurno(client, tenantId, req.usuario!.id, nombre)
      );
    } catch (error) {
      // Dos altas a la vez con el mismo nombre: la segunda la frena el índice único.
      if ((error as { code?: string }).code === "23505") {
        throw new AppError(409, `Ya hay un turno llamado «${nombre}»`);
      }
      throw error;
    }
    await registrarAuditoria({
      accion: "mantenimiento.turno_crear",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { turnoId: turno.id },
      contexto: contextoAuditoriaModulo(req),
    });
    res.status(201).json(turno);
  })
);

router.delete(
  "/turnos/:id(\\d+)",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    await withTenant(tenantId, (client) => quitarTurno(client, tenantId, id));
    await registrarAuditoria({
      accion: "mantenimiento.turno_quitar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { turnoId: id },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json({ ok: true });
  })
);

router.get(
  "/personas",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => listarPersonal(client, tenantId)));
  })
);

router.put(
  "/personas/:id/turno",
  soloAdmin,
  validate(asignarTurnoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const personaId = uuidDe(req);
    const { turno_id } = req.validatedBody as AsignarTurnoInput;
    const resultado = await withTenant(tenantId, (client) =>
      asignarTurno(client, tenantId, req.usuario!.id, personaId, turno_id)
    );
    await registrarAuditoria({
      accion: "mantenimiento.turno_asignar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { personaId, turnoId: turno_id },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json(resultado);
  })
);

router.get(
  "/lideres",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => listarLideres(client, tenantId)));
  })
);

router.get(
  "/lideres/:id/alcance",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const liderId = uuidDe(req);
    res.json({
      reglas: await withTenant(tenantId, (client) => leerAlcance(client, tenantId, liderId)),
    });
  })
);

router.put(
  "/lideres/:id/alcance",
  soloAdmin,
  validate(guardarAlcanceLiderSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const liderId = uuidDe(req);
    const { reglas } = req.validatedBody as GuardarAlcanceLiderInput;
    const guardadas = await withTenant(tenantId, (client) =>
      guardarAlcance(client, tenantId, req.usuario!.id, liderId, reglas)
    );
    await registrarAuditoria({
      accion: "mantenimiento.alcance_guardar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { liderId, reglas: guardadas.length },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json({ reglas: guardadas });
  })
);

/** Lo que el líder alcanza HOY, ya resuelto (personas y unidades). Es lo que leerán las pantallas de «solo lo suyo». */
router.get(
  "/lideres/:id/alcance/resuelto",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const liderId = uuidDe(req);
    res.json(
      await withTenant(tenantId, async (client) => {
        await leerAlcance(client, tenantId, liderId); // 404 si no es un líder de esta empresa
        return alcanceDelLider(client, tenantId, liderId);
      })
    );
  })
);

export default router;
