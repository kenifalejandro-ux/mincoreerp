/** src/modules/ordenes_trabajo/ordenes_trabajo.controller.ts */

import { Request, Response } from "express";
import { withTenant } from "../../server/config/database";
import { tieneModulo, tieneUnidades } from "../../server/shared/utils/modulos";
import { getTenantId } from "../../server/shared/utils/request";
import { parsePaginacion, armarRespuestaPaginada } from "../../server/shared/utils/pagination";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { visibilidadDeOrdenes } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import type {
  CrearOrdenTrabajoInput,
  ActualizarOrdenTrabajoInput,
  CambiarEstadoOrdenTrabajoInput,
  CambiarTareasInput,
  AsignarOrdenInput,
  FiltrosDeOrdenesInput,
  PausaOrdenInput,
} from "../../server/schemas/ordenes_trabajo.schema";
import { HorasInvalidasError, OrdenSinActivoError } from "./ordenes_trabajo.repository";
import { iniciarCronometro, pausarOrden, reanudarOrden } from "./ordenes_trabajo.cronometro";
import { archivosDeLaOrden, borrarArchivos } from "./ordenes_trabajo.fotos";
import { pasarAlJefe, pasosDeLaOrden } from "./ordenes_trabajo.falla";
import { esMecanico, exigirAsignada } from "./ordenes_trabajo.mecanico";
import { ordenesPorConfirmar, ordenesPorFirmar } from "./ordenes_trabajo.pendientes";
import { OrdenesTrabajoService } from "./ordenes_trabajo.service";

/** Para la auditoría: solo las horas y la marca de «no opera» que cambiaron, antes y después. */
function horasCambiadas(antes: object, despues: object) {
  const campos = ["inicio_en", "fecha_cierre", "unidad_no_opera"] as const;
  const valor = (o: object, c: string) => (o as Record<string, unknown>)[c];
  const cambios = campos
    .filter((c) => String(valor(antes, c)) !== String(valor(despues, c)))
    .map((c) => [c, { antes: valor(antes, c), despues: valor(despues, c) }]);
  return cambios.length > 0 ? { cambios: Object.fromEntries(cambios) } : {};
}

export const OrdenesTrabajoController = {
  async getUsuariosAsignables(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const usuarios = await withTenant(tenantId, (client) =>
        OrdenesTrabajoService.getUsuariosAsignables(client, tenantId)
      );
      res.json(usuarios);
    } catch {
      res.status(500).json({ message: "Error al obtener usuarios asignables" });
    }
  },

  async getResumen(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      res.json(
        await withTenant(tenantId, async (client) =>
          OrdenesTrabajoService.resumen(
            client,
            tenantId,
            await visibilidadDeOrdenes(client, tenantId, req.usuario!)
          )
        )
      );
    } catch {
      res.status(500).json({ message: "Error al obtener el resumen de órdenes" });
    }
  },

  async getResumenDelMecanico(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      res.json(
        await withTenant(tenantId, (client) =>
          OrdenesTrabajoService.resumenDelMecanico(client, tenantId, req.usuario!.id)
        )
      );
    } catch {
      res.status(500).json({ message: "Error al obtener el resumen de tu trabajo" });
    }
  },

  async getMecanicos(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      res.json(
        await withTenant(tenantId, (client) => OrdenesTrabajoService.mecanicos(client, tenantId))
      );
    } catch {
      res.status(500).json({ message: "Error al obtener los mecánicos" });
    }
  },

  async asignar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as AsignarOrdenInput;
      const asignado_a = data.asignado_a ?? null;
      const taller = data.taller_externo ?? null;
      const resultado = await withTenant(tenantId, (client) =>
        OrdenesTrabajoService.asignar(client, tenantId, id, asignado_a, taller)
      );
      if (!resultado) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      if (resultado.cambio) {
        await registrarAuditoria({
          accion: "ordenes_trabajo.asignar",
          tenantId,
          usuarioId: req.usuario!.id,
          detalle: {
            ordenTrabajoId: id,
            antes: resultado.antes,
            asignadoA: asignado_a,
            tallerExterno: taller,
          },
          contexto: contextoAuditoriaModulo(req),
        });
        await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId: id });
      }
      res.json(resultado.orden);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al asignar la orden de trabajo" });
    }
  },

  async getQuienesConforman(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const total = await withTenant(tenantId, (client) =>
        OrdenesTrabajoService.cuantosDanConformidad(client, tenantId)
      );
      res.json({ total });
    } catch {
      res.status(500).json({ message: "Error al obtener quién da la conformidad" });
    }
  },

  async liberarUnidad(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const resultado = await withTenant(tenantId, async (client) => {
        // El líder solo libera las órdenes que puede ver: las de su gente y sus unidades.
        const orden = await OrdenesTrabajoService.getById(
          client,
          tenantId,
          id,
          tieneUnidades(req.usuario),
          await visibilidadDeOrdenes(client, tenantId, req.usuario!)
        );
        return orden
          ? OrdenesTrabajoService.liberarUnidad(client, tenantId, id, req.usuario!.id)
          : null;
      });
      if (!resultado) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      if (resultado.cambio) {
        await registrarAuditoria({
          accion: "ordenes_trabajo.liberar_unidad",
          tenantId,
          usuarioId: req.usuario!.id,
          detalle: { ordenTrabajoId: id },
          contexto: contextoAuditoriaModulo(req),
        });
        await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId: id });
      }
      res.json(resultado.orden);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al liberar la unidad" });
    }
  },

  async darConformidad(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const resultado = await withTenant(tenantId, (client) =>
        OrdenesTrabajoService.darConformidad(client, tenantId, id, req.usuario!.id)
      );
      if (!resultado) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      if (resultado.cambio) {
        await registrarAuditoria({
          accion: "ordenes_trabajo.conformidad",
          tenantId,
          usuarioId: req.usuario!.id,
          detalle: { ordenTrabajoId: id },
          contexto: contextoAuditoriaModulo(req),
        });
        await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId: id });
      }
      res.json(resultado.orden);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al dar la conformidad" });
    }
  },

  async getAll(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const equipoIdRaw = req.query.equipo_id;
      const equipoId =
        typeof equipoIdRaw === "string" && equipoIdRaw.trim() !== ""
          ? Number(equipoIdRaw)
          : undefined;
      const filtros = req.validatedQuery as FiltrosDeOrdenesInput;
      const filas = await withTenant(tenantId, async (client) =>
        OrdenesTrabajoService.getAll(
          client,
          tenantId,
          paginacion,
          { ...filtros, equipoId },
          {
            conUnidades: tieneUnidades(req.usuario),
            conAreas: tieneModulo(req.usuario, "mantenimiento"),
            conIperc: tieneModulo(req.usuario, "iperc"),
          },
          await visibilidadDeOrdenes(client, tenantId, req.usuario!)
        )
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ message: "Error al obtener órdenes de trabajo" });
    }
  },

  /** Las órdenes de su equipo que esperan algo del líder («Por confirmar» del celular). */
  async getPorConfirmar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = await withTenant(tenantId, async (client) =>
        ordenesPorConfirmar(
          client,
          tenantId,
          req.usuario!.id,
          await visibilidadDeOrdenes(client, tenantId, req.usuario!),
          tieneUnidades(req.usuario)
        )
      );
      res.json({ data });
    } catch {
      res.status(500).json({ message: "Error al obtener las órdenes por confirmar" });
    }
  },

  /** Las órdenes que esperan la firma de quien consulta, porque él llenó el checklist. */
  async getPorFirmar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = await withTenant(tenantId, (client) =>
        ordenesPorFirmar(client, tenantId, req.usuario!.id, tieneUnidades(req.usuario))
      );
      res.json({ data });
    } catch {
      res.status(500).json({ message: "Error al obtener las órdenes por firmar" });
    }
  },

  async getPasos(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const resultado = await withTenant(tenantId, async (client) => {
        // El mecánico solo ve los pasos de las órdenes que tiene asignadas.
        if (esMecanico(req.usuario)) await exigirAsignada(client, tenantId, id, req.usuario!.id);
        const orden = await OrdenesTrabajoService.getById(
          client,
          tenantId,
          id,
          tieneUnidades(req.usuario),
          await visibilidadDeOrdenes(client, tenantId, req.usuario!)
        );
        return orden
          ? { pasos: await pasosDeLaOrden(client, tenantId, id, req.usuario!.id) }
          : null;
      });
      if (!resultado) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      res.json(resultado);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al obtener los pasos de la orden" });
    }
  },

  async pasarAlJefe(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const resultado = await withTenant(tenantId, async (client) => {
        // El líder solo pasa las órdenes que puede ver: las de su gente y sus unidades.
        const orden = await OrdenesTrabajoService.getById(
          client,
          tenantId,
          id,
          tieneUnidades(req.usuario),
          await visibilidadDeOrdenes(client, tenantId, req.usuario!)
        );
        return orden ? pasarAlJefe(client, tenantId, id, req.usuario!.id) : null;
      });
      if (!resultado) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      if (resultado.cambio) {
        await registrarAuditoria({
          accion: "ordenes_trabajo.pasar_al_jefe",
          tenantId,
          usuarioId: req.usuario!.id,
          detalle: { ordenTrabajoId: id },
          contexto: contextoAuditoriaModulo(req),
        });
        await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId: id });
      }
      res.json({ pasada: true });
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al pasar la orden al jefe" });
    }
  },

  async getById(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const ordenTrabajo = await withTenant(tenantId, async (client) =>
        OrdenesTrabajoService.getById(
          client,
          tenantId,
          Number(req.params.id),
          tieneUnidades(req.usuario),
          await visibilidadDeOrdenes(client, tenantId, req.usuario!)
        )
      );
      if (!ordenTrabajo) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      res.json(ordenTrabajo);
    } catch {
      res.status(500).json({ message: "Error al obtener la orden de trabajo" });
    }
  },

  async crear(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearOrdenTrabajoInput;
      // La unidad viene del maestro (Flota o Mantenimiento): sin ninguno de los dos la orden se identifica por el texto
      // (`opcionales` en registry.ts). Se rechaza en vez de ignorarla, para que el cliente se entere.
      const conUnidades = tieneUnidades(req.usuario);
      if (data.equipo_id !== undefined && !conUnidades) {
        res.status(400).json({
          message: "Esta empresa no tiene Registro de unidades: escribe el activo o lugar en texto",
        });
        return;
      }
      const { fila, creado } = await withTenant(tenantId, (client) =>
        OrdenesTrabajoService.crear(client, tenantId, req.usuario!.id, data, conUnidades)
      );

      // Reintento de un envío que ya se había guardado (la respuesta
      // original se perdió en la red, o quedó en la cola offline). No se
      // audita ni se publica el evento de nuevo -- eso ya pasó la primera
      // vez. 200 y no 201 porque esta llamada no creó nada, pero sí es un
      // éxito para la cola offline del dispositivo.
      if (!creado) {
        res
          .status(200)
          .json(
            fila ?? { message: "Esta orden de trabajo ya se había registrado y luego se eliminó" }
          );
        return;
      }

      await registrarAuditoria({
        accion: "ordenes_trabajo.crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          ordenTrabajoId: fila!.id,
          equipoId: data.equipo_id ?? null,
          activo: data.activo_texto ?? null,
          asignadoA: data.asignado_a,
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.creada", {
        ordenTrabajoId: fila!.id,
        equipoId: data.equipo_id ?? null,
      });
      res.status(201).json(fila);
    } catch (err) {
      if (err instanceof Error && err.message.includes("no existe en este tenant")) {
        res.status(400).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al crear la orden de trabajo" });
    }
  },

  async actualizar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as ActualizarOrdenTrabajoInput;
      const cambio = await withTenant(tenantId, (client) =>
        OrdenesTrabajoService.actualizar(client, tenantId, id, data)
      );
      if (!cambio) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      await registrarAuditoria({
        accion: "ordenes_trabajo.actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          ordenTrabajoId: id,
          asignadoA: data.asignado_a,
          // Las horas se escriben a mano: queda quién las puso y cómo estaban antes.
          ...horasCambiadas(cambio.antes, cambio.orden),
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId: id });
      res.json(cambio.orden);
    } catch (err) {
      if (
        err instanceof OrdenSinActivoError ||
        err instanceof HorasInvalidasError ||
        (err instanceof Error && err.message.includes("no existe en este tenant"))
      ) {
        res.status(400).json({ message: (err as Error).message });
        return;
      }
      res.status(500).json({ message: "Error al actualizar la orden de trabajo" });
    }
  },

  async cambiarEstado(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      let data = req.validatedBody as CambiarEstadoOrdenTrabajoInput;
      const { estado } = data;
      const mecanico = esMecanico(req.usuario);
      if (mecanico) {
        if (estado === "cancelada") throw new AppError(403, "Cancelar la orden es del jefe");
        // Las horas las pone el momento en que aprieta el botón: no las escribe él.
        data = { estado, observaciones_cierre: data.observaciones_cierre };
      }
      const resultado = await withTenant(tenantId, async (client) => {
        if (mecanico) await exigirAsignada(client, tenantId, id, req.usuario!.id);
        const r = await OrdenesTrabajoService.cambiarEstado(
          client,
          tenantId,
          id,
          data,
          req.usuario!.id
        );
        // «Empezar» del mecánico pone a correr su cronómetro.
        if (mecanico && r.ok && estado === "en_progreso") {
          await iniciarCronometro(client, tenantId, id, req.usuario!.id);
        }
        return r;
      });
      if (!resultado.ok) {
        if (resultado.motivo === "no_encontrado") {
          res.status(404).json({ message: "Orden de trabajo no encontrada" });
          return;
        }
        // 409, no 500: cubre tanto un salto inválido (abierta -> completada)
        // como la carrera real (dos personas transicionando casi al mismo
        // tiempo) -- mismo criterio que IpercController.cambiarEstado.
        res.status(409).json({
          message: `La orden de trabajo no admite esa transición desde su estado actual (estado actual: ${resultado.estadoActual})`,
        });
        return;
      }
      await registrarAuditoria({
        accion: "ordenes_trabajo.cambiar_estado",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: {
          ordenTrabajoId: id,
          estado,
          inicioAnotado: data.inicio_en,
          cierreAnotado: data.fecha_cierre,
          // Qué pasó con los repuestos al cerrar (solo cantidades, nunca nombres).
          ...(resultado.repuestos
            ? {
                repuestos: {
                  descontados: resultado.repuestos.descontados,
                  sinStock: resultado.repuestos.sin_stock,
                  anuladas: resultado.repuestos.anuladas,
                  error: resultado.repuestos.error,
                },
              }
            : {}),
        },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.estado_cambiado", {
        ordenTrabajoId: id,
        estado,
      });
      // Las pantallas de Almacén se enteran de que cambió su stock.
      for (const repuestoId of resultado.repuestos?.tocados ?? []) {
        await publicarEventoTenant(tenantId, "repuestos.actualizado", { repuestoId });
      }
      const { tocados: _tocados, ...repuestos } = resultado.repuestos ?? {
        tocados: [],
      };
      res.json({ ...resultado.fila, repuestos: resultado.repuestos ? repuestos : null });
    } catch (err) {
      if (err instanceof HorasInvalidasError) {
        res.status(400).json({ message: err.message });
        return;
      }
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      if ((err as { code?: string }).code === "23505") {
        res.status(409).json({ message: "Ya estás contando tiempo en otra orden" });
        return;
      }
      res.status(500).json({ message: "Error al cambiar el estado de la orden de trabajo" });
    }
  },

  async pausa(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as PausaOrdenInput;
      const usuario = req.usuario!;
      const resultado = await withTenant(tenantId, async (client) => {
        if (esMecanico(usuario)) await exigirAsignada(client, tenantId, id, usuario.id);
        return data.accion === "pausar"
          ? pausarOrden(client, tenantId, id, data.motivo)
          : reanudarOrden(client, tenantId, id, usuario);
      });
      await registrarAuditoria({
        accion: `ordenes_trabajo.${data.accion}`,
        tenantId,
        usuarioId: usuario.id,
        detalle: { ordenTrabajoId: id, ...data, horas: resultado.horas },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId: id });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      // Dos «empezar» a la vez en órdenes distintas: la segunda la frena el índice único.
      if ((err as { code?: string }).code === "23505") {
        res.status(409).json({ message: "Ya estás contando tiempo en otra orden" });
        return;
      }
      res.status(500).json({ message: "Error al pausar o reanudar la orden" });
    }
  },

  async cambiarTareas(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as CambiarTareasInput;
      const mecanico = esMecanico(req.usuario);
      if (mecanico && (data.agregar.length > 0 || data.quitar.length > 0)) {
        throw new AppError(403, "Solo puedes marcar las tareas, no agregarlas ni quitarlas");
      }
      const tareas = await withTenant(tenantId, async (client) => {
        if (mecanico) await exigirAsignada(client, tenantId, id, req.usuario!.id);
        return OrdenesTrabajoService.cambiarTareas(client, tenantId, id, data);
      });
      if (!tareas) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      await registrarAuditoria({
        accion: "ordenes_trabajo.tareas",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { ordenTrabajoId: id, ...data },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.actualizada", { ordenTrabajoId: id });
      res.json({ tareas });
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al cambiar las tareas de la orden" });
    }
  },

  async eliminar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      let fotos: Awaited<ReturnType<typeof archivosDeLaOrden>> = [];
      const eliminado = await withTenant(tenantId, async (client) => {
        fotos = await archivosDeLaOrden(client, tenantId, id);
        return OrdenesTrabajoService.eliminar(client, tenantId, id);
      });
      // Las filas cayeron con la orden; los archivos se borran después del commit.
      if (eliminado) await borrarArchivos(fotos).catch(() => {});
      if (!eliminado) {
        res.status(404).json({ message: "Orden de trabajo no encontrada" });
        return;
      }
      await registrarAuditoria({
        accion: "ordenes_trabajo.eliminar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { ordenTrabajoId: id },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "ordenes_trabajo.eliminada", { ordenTrabajoId: id });
      res.json({ message: "Eliminada" });
    } catch {
      res.status(500).json({ message: "Error al eliminar la orden de trabajo" });
    }
  },
};
