/** src/modules/checklists/checklists.fotos.routes.ts
 *
 * Fotos de las fallas de un checklist (0223). Las sube quien lo llenó; las ve quien ve el checklist (con «solo lo
 * suyo»). La subida está entre las escrituras que el celular guarda sin señal (registry.ts). */
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { withTenant } from "../../server/config/database";
import { leerArchivoDocumento } from "../../server/services/documentStorage";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { tieneUnidades } from "../../server/shared/utils/modulos";
import { getTenantId } from "../../server/shared/utils/request";
import { ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import { crearMiddlewareDeSubida } from "../../server/shared/utils/subidaDeArchivo";
import { agregarFotoDeFalla, fotosDelChecklist, leerFotoDeFalla } from "./checklists.fotos";
import { ChecklistsService } from "./checklists.service";

const router = Router();

// El celular achica la foto antes de subirla; el tope es holgado por si llega sin achicar.
const subirFoto = crearMiddlewareDeSubida({
  campo: "archivo",
  mimeTypesPermitidos: new Set(["image/jpeg", "image/png"]),
  maxBytes: 6 * 1024 * 1024,
  etiquetaMaximo: "6 MB",
});

const uuid = z.string().uuid();
const cuerpo = z.object({ pregunta: z.string().min(1).max(300) });

router.post(
  "/por-uuid/:clienteUuid/fotos",
  requireRole("admin", "operador", "conductor_mina", "conductor_ruta", ...ROLES_DE_LIDER),
  subirFoto,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    // Mal formado es un 404 y no un 500: un 500 la cola del celular lo reintentaría siempre.
    const codigo = uuid.safeParse(req.params.clienteUuid);
    if (!codigo.success) throw new AppError(404, "No se encontró el checklist de esta foto");
    const datos = cuerpo.safeParse(req.body);
    if (!datos.success) throw new AppError(400, "Falta la pregunta de la foto");
    const r = await withTenant(tenantId, (client) =>
      agregarFotoDeFalla(
        client,
        tenantId,
        req.usuario!.id,
        codigo.data,
        datos.data.pregunta,
        req.file!
      )
    );
    if (r.creada) {
      await registrarAuditoria({
        accion: "checklists.foto_falla",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { checklistId: r.checklistId, fotoId: r.id },
        contexto: contextoAuditoriaModulo(req),
      });
    }
    res.status(r.creada ? 201 : 200).json({ id: r.id });
  })
);

const idDe = (valor: unknown, mensaje: string) => {
  const id = Number(valor);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new AppError(404, mensaje);
  }
  return id;
};

/** El checklist, si quien pregunta lo puede ver; si no, 404. */
async function exigirVisible(
  client: Parameters<Parameters<typeof withTenant>[1]>[0],
  req: Request,
  checklistId: number
) {
  const tenantId = getTenantId(req);
  const checklist = await ChecklistsService.getById(
    client,
    tenantId,
    checklistId,
    tieneUnidades(req.usuario),
    await visibilidadDe(client, tenantId, req.usuario!)
  );
  if (!checklist) throw new AppError(404, "Checklist no encontrado");
}

router.get(
  "/:id(\\d{1,9})/fotos",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const id = idDe(req.params.id, "Checklist no encontrado");
    res.json(
      await withTenant(tenantId, async (client) => {
        await exigirVisible(client, req, id);
        return { fotos: await fotosDelChecklist(client, tenantId, id) };
      })
    );
  })
);

router.get(
  "/:id(\\d{1,9})/fotos/:fotoId(\\d{1,9})",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const id = idDe(req.params.id, "Checklist no encontrado");
    const fotoId = idDe(req.params.fotoId, "Esa foto no está en el checklist");
    const foto = await withTenant(tenantId, async (client) => {
      await exigirVisible(client, req, id);
      return leerFotoDeFalla(client, tenantId, id, fotoId);
    });
    const contenido = await leerArchivoDocumento(foto.storage_driver, foto.storage_key);
    res.setHeader("Content-Type", foto.mime);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(contenido);
  })
);

export default router;
