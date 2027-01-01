/** src/modules/checklists/checklists.controller.ts */

import { Request, Response } from "express";
import { withTenant } from "../../server/config/database";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { tieneUnidades } from "../../server/shared/utils/modulos";
import { getTenantId } from "../../server/shared/utils/request";
import { esLider } from "../../server/shared/utils/rolesDeLider";
import {
  parsePaginacion,
  armarRespuestaPaginada,
  parseCursorPaginacion,
  armarRespuestaCursor,
} from "../../server/shared/utils/pagination";
import { llenadoSinSenal } from "../../server/shared/utils/llenadoSinSenal";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { borrarArchivoDocumento } from "../../server/services/documentStorage";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { pestanaPermitida } from "../../server/services/permisosPestanas.service";
import type {
  CrearPlantillaInput,
  CrearChecklistInput,
  DecidirSalidaInput,
  FiltrosDeListaInput,
} from "../../server/schemas/checklists.schema";
import {
  aniosDeRetencion,
  estadoDeRetencion,
} from "../../server/services/retencionRegistros.service";
import { contarSinFirmaDelLider } from "../../server/services/firmaDelLider.service";
import { contarSinVistoBueno, ROL_SSOMA } from "../../server/services/vistoBuenoSsoma.service";
import { quitarFotosDelChecklist } from "./checklists.fotos";
import { ChecklistsService } from "./checklists.service";
import { decidirSalida } from "./checklists.salida";

export const ChecklistsController = {
  async getPlantillas(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const filas = await withTenant(tenantId, (client) =>
        ChecklistsService.getPlantillas(client, tenantId, paginacion, tieneUnidades(req.usuario))
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ message: "Error al obtener plantillas" });
    }
  },

  async getPlantilla(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const plantilla = await withTenant(tenantId, (client) =>
        ChecklistsService.getPlantilla(client, tenantId, Number(req.params.id))
      );
      if (!plantilla) {
        res.status(404).json({ message: "Plantilla no encontrada" });
        return;
      }
      res.json(plantilla);
    } catch {
      res.status(500).json({ message: "Error al obtener plantilla" });
    }
  },

  async crearPlantilla(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearPlantillaInput;
      const plantilla = await withTenant(tenantId, (client) =>
        ChecklistsService.crearPlantilla(client, tenantId, data)
      );
      await registrarAuditoria({
        accion: "checklists.crear_plantilla",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { plantillaId: plantilla.id },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "checklists.plantilla_creada", {
        plantillaId: plantilla.id,
      });
      res.status(201).json(plantilla);
    } catch {
      res.status(500).json({ message: "Error al crear plantilla" });
    }
  },

  async eliminarPlantilla(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const eliminado = await withTenant(tenantId, (client) =>
        ChecklistsService.eliminarPlantilla(client, tenantId, id)
      );
      if (!eliminado) {
        res.status(404).json({ message: "Plantilla no encontrada" });
        return;
      }
      await registrarAuditoria({
        accion: "checklists.eliminar_plantilla",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { plantillaId: id },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "checklists.plantilla_eliminada", { plantillaId: id });
      res.json({ message: "Eliminada" });
    } catch (error) {
      // Con checklists ya llenados la base no deja borrarlo: se desactiva en su lugar.
      if ((error as { code?: string }).code === "23503") {
        res.status(409).json({
          message: "Este formato ya tiene checklists llenados: desactívalo en lugar de borrarlo",
        });
        return;
      }
      res.status(500).json({ message: "Error al eliminar plantilla" });
    }
  },

  async getAll(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parseCursorPaginacion(req.query);
      const { q, resultado, visto_bueno, firma_lider, desde, hasta, usuario_id, equipo_id } =
        req.validatedQuery as FiltrosDeListaInput;
      const filas = await withTenant(tenantId, async (client) =>
        ChecklistsService.getAll(
          client,
          tenantId,
          paginacion,
          tieneUnidades(req.usuario),
          {
            soloPorAutorizar: req.query.salida === "por_autorizar",
            sinPorAutorizar: req.query.salida === "resuelta",
            q: q || undefined,
            resultado,
            soloSinVistoBueno: visto_bueno === "pendiente",
            soloSinFirmaDelLider: firma_lider === "pendiente",
            desde,
            hasta,
            usuarioId: usuario_id,
            equipoId: equipo_id,
          },
          await visibilidadDe(client, tenantId, req.usuario!)
        )
      );
      res.json(armarRespuestaCursor(filas, paginacion.pageSize));
    } catch {
      res.status(500).json({ message: "Error al obtener checklists" });
    }
  },

  async getOpcionesDeFiltro(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, async (client) =>
        ChecklistsService.opcionesDeFiltro(
          client,
          tenantId,
          tieneUnidades(req.usuario),
          await visibilidadDe(client, tenantId, req.usuario!)
        )
      )
    );
  },

  async getDeHoy(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      res.json(
        await withTenant(tenantId, async (client) => {
          const visibilidad = await visibilidadDe(client, tenantId, req.usuario!);
          return {
            ...(await ChecklistsService.deHoy(client, tenantId, visibilidad)),
            // Para el supervisor SSOMA: cuántos checklists de líderes esperan su visto bueno (#739).
            ...(req.usuario?.rol === ROL_SSOMA
              ? { sin_visto_bueno: await contarSinVistoBueno(client, tenantId) }
              : {}),
            // Para el líder: cuántos checklists de su gente esperan su firma.
            ...(esLider(req.usuario?.rol)
              ? { sin_firma_lider: await contarSinFirmaDelLider(client, tenantId, visibilidad) }
              : {}),
          };
        })
      );
    } catch {
      res.status(500).json({ message: "Error al obtener los checklists de hoy" });
    }
  },

  async getById(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const checklist = await withTenant(tenantId, async (client) =>
        ChecklistsService.getById(
          client,
          tenantId,
          Number(req.params.id),
          tieneUnidades(req.usuario),
          await visibilidadDe(client, tenantId, req.usuario!)
        )
      );
      if (!checklist) {
        res.status(404).json({ message: "Checklist no encontrado" });
        return;
      }
      res.json(checklist);
    } catch {
      res.status(500).json({ message: "Error al obtener checklist" });
    }
  },

  async crear(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearChecklistInput;
      // La unidad viene del maestro (Flota o Mantenimiento): sin ninguno de los dos el checklist se identifica por el texto
      // (`opcionales` en registry.ts). Se rechaza en vez de ignorarla, para que el cliente se entere.
      const conUnidades = tieneUnidades(req.usuario);
      if (data.equipo_id !== undefined && !conUnidades) {
        res.status(400).json({
          message: "Esta empresa no tiene Registro de unidades: escribe el activo o lugar en texto",
        });
        return;
      }
      const { fila: checklist, creado } = await withTenant(tenantId, (client) =>
        ChecklistsService.crear(
          client,
          tenantId,
          req.usuario!,
          data,
          conUnidades,
          pestanaPermitida(req.usuario!, "checklists", "salida:omitir_criticas"),
          llenadoSinSenal(req)
        )
      );

      // Reintento de un envío que ya se había guardado (la respuesta
      // original se perdió en la red). No se audita ni se publica el evento
      // de nuevo: eso ya pasó la primera vez, y repetirlo le mostraría a
      // los demás usuarios un checklist "nuevo" que no existe. 200 y no
      // 201 porque esta llamada no creó nada — pero sí es un éxito, así que
      // la cola offline del dispositivo puede darlo por sincronizado.
      if (!creado) {
        res
          .status(200)
          .json(
            checklist ?? { message: "Este checklist ya se había registrado y luego se eliminó" }
          );
        return;
      }

      await registrarAuditoria({
        accion: "checklists.crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          checklistId: checklist!.id,
          equipoId: data.equipo_id ?? null,
          activo: data.activo_texto ?? null,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "checklists.creado", {
        checklistId: checklist!.id,
        equipoId: data.equipo_id ?? null,
      });
      // La orden que nació de una falla crítica se audita y se avisa como cualquier otra.
      const ordenTrabajoId = (checklist as { orden_nueva_id?: number | null }).orden_nueva_id;
      if (ordenTrabajoId) {
        await registrarAuditoria({
          accion: "ordenes_trabajo.crear",
          tenantId,
          usuarioId: req.usuario!.id,
          detalle: { ordenTrabajoId, checklistId: checklist!.id, origen: "checklist" },
          contexto: contextoAuditoriaModulo(req),
        });
        await publicarEventoTenant(tenantId, "ordenes_trabajo.creada", {
          ordenTrabajoId,
          equipoId: data.equipo_id ?? null,
        });
      }
      res.status(201).json(checklist);
    } catch (error) {
      if (error instanceof AppError) {
        res.status(error.statusCode).json({ message: error.message });
        return;
      }
      res.status(500).json({ message: "Error al crear checklist" });
    }
  },

  async decidirSalida(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as DecidirSalidaInput;
      const resultado = await withTenant(tenantId, async (client) => {
        const visibilidad = await visibilidadDe(client, tenantId, req.usuario!);
        const decidido = await decidirSalida(
          client,
          tenantId,
          req.usuario!.id,
          id,
          data,
          visibilidad
        );
        if (!decidido) return null;
        const checklist = await ChecklistsService.getById(
          client,
          tenantId,
          id,
          tieneUnidades(req.usuario),
          visibilidad
        );
        return { ...decidido, checklist };
      });
      if (!resultado) {
        res.status(404).json({ message: "Checklist no encontrado" });
        return;
      }
      await registrarAuditoria({
        accion: "checklists.decidir_salida",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { checklistId: id, ...data, ordenTrabajoId: resultado.ordenNueva },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "checklists.salida_decidida", { checklistId: id });
      if (resultado.ordenNueva) {
        await publicarEventoTenant(tenantId, "ordenes_trabajo.creada", {
          ordenTrabajoId: resultado.ordenNueva,
          equipoId: resultado.equipoId,
        });
      }
      res.json(resultado.checklist);
    } catch (error) {
      if (error instanceof AppError) {
        res.status(error.statusCode).json({ message: error.message });
        return;
      }
      res.status(500).json({ message: "Error al decidir la salida" });
    }
  },

  async eliminar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      let fotos: Awaited<ReturnType<typeof quitarFotosDelChecklist>> = [];
      // Nadie elimina un checklist antes de cumplir el plazo de conservación de la empresa (#730).
      const retencion = await withTenant(tenantId, async (client) => ({
        estado: await estadoDeRetencion(client, tenantId, "checklists", id),
        anios: await aniosDeRetencion(client, tenantId),
      }));
      if (retencion.estado === "vigente") {
        res.status(409).json({
          message: `Este checklist se conserva ${retencion.anios} años desde su fecha: todavía no se puede eliminar.`,
        });
        return;
      }
      const eliminado = await withTenant(tenantId, async (client) => {
        const borrado = await ChecklistsService.eliminar(client, tenantId, id);
        if (borrado) fotos = await quitarFotosDelChecklist(client, tenantId, id);
        return borrado;
      });
      // Los archivos se borran después del commit.
      await Promise.all(
        fotos.map((f) => borrarArchivoDocumento(f.storage_driver, f.storage_key))
      ).catch(() => {});
      if (!eliminado) {
        res.status(404).json({ message: "Checklist no encontrado" });
        return;
      }
      await registrarAuditoria({
        accion: "checklists.eliminar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { checklistId: id },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "checklists.eliminado", { checklistId: id });
      res.json({ message: "Eliminado" });
    } catch {
      res.status(500).json({ message: "Error al eliminar checklist" });
    }
  },
};
