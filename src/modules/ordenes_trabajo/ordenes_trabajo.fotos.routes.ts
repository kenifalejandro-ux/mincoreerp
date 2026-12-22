/** src/modules/ordenes_trabajo/ordenes_trabajo.fotos.routes.ts
 *
 * Fotos de una orden (F8): las ve quien ve la orden; las suben admin, operador, jefe de mantenimiento y el
 * mecánico (solo en las suyas). Necesitan señal: no van a la cola del equipo. La imagen se sirve desde aquí, no
 * con un enlace al almacenamiento, para que pase por la misma sesión y el mismo permiso que la orden. */
import { Router, type Request, type Response } from "express";

import { withTenant } from "../../server/config/database";
import { leerArchivoDocumento } from "../../server/services/documentStorage";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { visibilidadDeOrdenes } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { getTenantId } from "../../server/shared/utils/request";
import { crearMiddlewareDeSubida } from "../../server/shared/utils/subidaDeArchivo";
import { exigirOrdenVisible } from "./ordenes_trabajo.consulta";
import {
  agregarFoto,
  borrarArchivos,
  leerFoto,
  leerFotoDeUnaFalla,
  listarFotos,
  quitarFoto,
} from "./ordenes_trabajo.fotos";
import { esMecanico, exigirAsignada } from "./ordenes_trabajo.mecanico";

const router = Router();
const escribe = requireRole("admin", "operador", "jefe_mantenimiento", "mecanico");

// La pantalla achica la foto antes de subirla; el tope es holgado por si llega sin achicar.
const subirFoto = crearMiddlewareDeSubida({
  campo: "archivo",
  mimeTypesPermitidos: new Set(["image/jpeg", "image/png"]),
  maxBytes: 6 * 1024 * 1024,
  etiquetaMaximo: "6 MB",
});

/** Un id que no cabe en la base es algo que no existe: 404 y no un 500. */
const idDe = (valor: string, mensaje: string) => {
  const id = Number(valor);
  if (!Number.isSafeInteger(id) || id > 2_147_483_647) throw new AppError(404, mensaje);
  return id;
};
const ordenDe = (req: Request) => idDe(String(req.params.id), "Orden de trabajo no encontrada");
const fotoDe = (req: Request) => idDe(String(req.params.fotoId), "Esa foto no está en la orden");

async function avisar(req: Request, accion: string, ordenTrabajoId: number, fotoId: number) {
  const tenantId = getTenantId(req);
  await registrarAuditoria({
    accion,
    tenantId,
    usuarioId: req.usuario!.id,
    detalle: { ordenTrabajoId, fotoId },
    contexto: contextoAuditoriaModulo(req),
  });
  await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId });
}

router.get(
  "/:id(\\d{1,15})/fotos",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    res.json(
      await withTenant(tenantId, async (client) => {
        const visible = await visibilidadDeOrdenes(client, tenantId, req.usuario!);
        await exigirOrdenVisible(client, tenantId, ordenId, visible);
        return listarFotos(client, tenantId, ordenId, req.usuario!);
      })
    );
  })
);

router.get(
  "/:id(\\d{1,15})/fotos/:fotoId(\\d{1,15})",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const fotoId = fotoDe(req);
    const foto = await withTenant(tenantId, async (client) => {
      const visible = await visibilidadDeOrdenes(client, tenantId, req.usuario!);
      await exigirOrdenVisible(client, tenantId, ordenId, visible);
      return leerFoto(client, tenantId, ordenId, fotoId);
    });
    const contenido = await leerArchivoDocumento(foto.storage_driver, foto.storage_key);
    res.setHeader("Content-Type", foto.mime);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(contenido);
  })
);

// La foto de una falla del checklist, vista desde la orden que la atiende.
router.get(
  "/:id(\\d{1,15})/fotos/falla/:fotoId(\\d{1,15})",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const fotoId = fotoDe(req);
    const foto = await withTenant(tenantId, async (client) => {
      const visible = await visibilidadDeOrdenes(client, tenantId, req.usuario!);
      await exigirOrdenVisible(client, tenantId, ordenId, visible);
      return leerFotoDeUnaFalla(client, tenantId, ordenId, fotoId);
    });
    const contenido = await leerArchivoDocumento(foto.storage_driver, foto.storage_key);
    res.setHeader("Content-Type", foto.mime);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(contenido);
  })
);

router.post(
  "/:id(\\d{1,15})/fotos",
  escribe,
  subirFoto,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const nueva = await withTenant(tenantId, async (client) => {
      if (esMecanico(req.usuario)) {
        await exigirAsignada(client, tenantId, ordenId, req.usuario!.id);
      }
      return agregarFoto(client, tenantId, req.usuario!.id, ordenId, req.file!);
    });
    await avisar(req, "ordenes_trabajo.foto_subir", ordenId, nueva.id);
    res.status(201).json(nueva);
  })
);

router.delete(
  "/:id(\\d{1,15})/fotos/:fotoId(\\d{1,15})",
  escribe,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const ordenId = ordenDe(req);
    const fotoId = fotoDe(req);
    const archivo = await withTenant(tenantId, async (client) => {
      if (esMecanico(req.usuario)) {
        await exigirAsignada(client, tenantId, ordenId, req.usuario!.id);
      }
      return quitarFoto(client, tenantId, ordenId, fotoId, req.usuario!);
    });
    // Después del commit: si algo fallaba antes, la foto tenía que seguir existiendo.
    await borrarArchivos([archivo]);
    await avisar(req, "ordenes_trabajo.foto_quitar", ordenId, fotoId);
    res.json({ ok: true });
  })
);

export default router;
