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
  horarioDeTurnoSchema,
  guardarAlcanceLiderSchema,
  traspasarTodoSchema,
  traspasarUnidadesSchema,
  type AsignarTurnoInput,
  type CrearTurnoMantenimientoInput,
  type HorarioDeTurnoInput,
  type GuardarAlcanceLiderInput,
  type TraspasarTodoInput,
  type TraspasarUnidadesInput,
} from "../../server/schemas/mantenimiento.schema";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { getTenantId } from "../../server/shared/utils/request";
import {
  alcanceDelLider,
  asignarTurno,
  crearTurno,
  guardarHorarioDeTurno,
  guardarAlcance,
  leerAlcance,
  listarLideres,
  listarPersonal,
  listarTurnos,
  quitarTurno,
} from "./mantenimiento.lideres";
import {
  cancelarRegreso,
  historialDeTraspasos,
  repartoDeUnidades,
  traspasarTodoElEquipo,
  traspasarUnidades,
} from "./mantenimiento.traspasos";

const router = Router();
const soloAdmin = requireRole("admin");

/** Solo los ids: quién lo hizo y a qué líder pasó, sin el motivo (que queda en el historial de la empresa). */
async function auditarTraspaso(
  req: Request,
  tenantId: string,
  unidades: number[],
  aLiderId: string | null
) {
  if (unidades.length === 0) return;
  await registrarAuditoria({
    accion: "mantenimiento.traspaso_unidades",
    tenantId,
    usuarioId: req.usuario!.id,
    detalle: { unidades, aLiderId },
    contexto: contextoAuditoriaModulo(req),
  });
}

/** Cambió a quién lidera alguien: su celular abierto vuelve a leer lo de su equipo. */
const avisarEquipoCambiado = (tenantId: string) =>
  publicarEventoTenant(tenantId, "jornada.equipo_cambiado", {});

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

// El horario cambia la jornada de todos (#813): los celulares abiertos lo releen en el momento.
router.put(
  "/turnos/:id(\\d+)/horario",
  soloAdmin,
  validate(horarioDeTurnoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const { inicio, fin } = req.validatedBody as HorarioDeTurnoInput;
    await withTenant(tenantId, (client) =>
      guardarHorarioDeTurno(client, tenantId, id, inicio, fin)
    );
    await registrarAuditoria({
      accion: "mantenimiento.turno_horario",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { turnoId: id, inicio, fin },
      contexto: contextoAuditoriaModulo(req),
    });
    await publicarEventoTenant(tenantId, "jornada.turnos_cambiados", {});
    res.json({ ok: true });
  })
);

router.delete(
  "/turnos/:id(\\d+)",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    await withTenant(tenantId, (client) => quitarTurno(client, tenantId, id));
    await publicarEventoTenant(tenantId, "jornada.turnos_cambiados", {});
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
    await avisarEquipoCambiado(tenantId);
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

// «Unidades y líderes» (#740): el reparto de las unidades, pasarlas de un líder a otro y el historial. Va ANTES de
// «/lideres/:id/...» a propósito. Solo el administrador.
router.get(
  "/lideres/unidades",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => repartoDeUnidades(client, tenantId)));
  })
);

router.get(
  "/lideres/traspasos",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const equipoId = Number(req.query.equipo_id);
    const limite = Math.min(Math.max(Number(req.query.limite) || 50, 1), 200);
    res.json(
      await withTenant(tenantId, (client) =>
        historialDeTraspasos(client, tenantId, {
          equipoId: Number.isInteger(equipoId) && equipoId > 0 ? equipoId : undefined,
          limite,
        })
      )
    );
  })
);

router.post(
  "/lideres/traspasos",
  soloAdmin,
  validate(traspasarUnidadesSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const cuerpo = req.validatedBody as TraspasarUnidadesInput;
    const resultado = await withTenant(tenantId, (client) =>
      traspasarUnidades(client, tenantId, req.usuario!.id, {
        unidades: cuerpo.unidades,
        aLiderId: cuerpo.a_leader_id,
        motivo: cuerpo.motivo,
        hasta: cuerpo.hasta,
      })
    );
    await auditarTraspaso(req, tenantId, resultado.movidas, cuerpo.a_leader_id);
    await avisarEquipoCambiado(tenantId);
    res.json(resultado);
  })
);

router.post(
  "/lideres/traspasos/equipo",
  soloAdmin,
  validate(traspasarTodoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const cuerpo = req.validatedBody as TraspasarTodoInput;
    const resultado = await withTenant(tenantId, (client) =>
      traspasarTodoElEquipo(client, tenantId, req.usuario!.id, {
        deLiderId: cuerpo.de_leader_id,
        aLiderId: cuerpo.a_leader_id,
        motivo: cuerpo.motivo,
        hasta: cuerpo.hasta,
      })
    );
    await auditarTraspaso(req, tenantId, resultado.movidas, cuerpo.a_leader_id);
    await avisarEquipoCambiado(tenantId);
    res.json(resultado);
  })
);

router.post(
  "/lideres/traspasos/:id/cancelar-regreso",
  soloAdmin,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new AppError(400, "El traspaso no es válido");
    await withTenant(tenantId, (client) => cancelarRegreso(client, tenantId, id));
    await registrarAuditoria({
      accion: "mantenimiento.traspaso_regreso_cancelado",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { traspasoId: id },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json({ ok: true });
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
    await avisarEquipoCambiado(tenantId);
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
