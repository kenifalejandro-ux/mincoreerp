/** src/modules/iperc/iperc.controller.ts */

import { Request, Response } from "express";
import { withTenant } from "../../server/config/database";
import { getTenantId } from "../../server/shared/utils/request";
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
import { leerAreasParaIperc } from "./iperc.areas";
import { guardarReglasDeSalida, leerReglasDeSalida } from "./iperc.reglas";
import type {
  ReglasDeSalidaInput,
  UsarUltimaInput,
  QueSeMuestraInput,
  QuienLaHaceInput,
  CorregirTareaInput,
  CrearIpercInput,
  CambiarEstadoIpercInput,
  CambiarEstadoLineaBaseInput,
  CrearLineaBaseInput,
  ElegirFirmantesInput,
  ReevaluarLineaBaseInput,
} from "../../server/schemas/iperc.schema";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { esLider } from "../../server/shared/utils/rolesDeLider";
import { faltaLaFirmaDelAprobador, impideLaTarea, veredictoDeAprobacion } from "./iperc.aprobacion";
import { IpercService } from "./iperc.service";
import { perfilParaTareas } from "../../server/shared/utils/perfilesAsignados";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { aniosDeRetencion } from "../../server/services/retencionRegistros.service";

export const IpercController = {
  async getAll(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parseCursorPaginacion(req.query);
      const tipo = typeof req.query.tipo === "string" ? req.query.tipo : undefined;
      const filas = await withTenant(tenantId, async (client) =>
        IpercService.getAll(
          client,
          tenantId,
          paginacion,
          tipo,
          await visibilidadDe(client, tenantId, req.usuario!)
        )
      );
      res.json(armarRespuestaCursor(filas, paginacion.pageSize));
    } catch {
      res.status(500).json({ message: "Error al obtener IPERC" });
    }
  },

  async getById(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const iperc = await withTenant(tenantId, async (client) =>
        IpercService.getById(
          client,
          tenantId,
          Number(req.params.id),
          await visibilidadDe(client, tenantId, req.usuario!)
        )
      );
      if (!iperc) {
        res.status(404).json({ message: "IPERC no encontrado" });
        return;
      }
      // A quiénes se les pidió firmar y quiénes ya firmaron (quien lo llenó los ve para saber a quién falta).
      const firmantes = await withTenant(tenantId, (client) =>
        IpercService.firmantesDe(client, tenantId, iperc.id)
      );
      res.json({ ...iperc, firmantes });
    } catch {
      res.status(500).json({ message: "Error al obtener IPERC" });
    }
  },

  /** Los compañeros a quienes se les puede pedir la firma (la lista que elige quien llena el IPERC). */
  async firmantesPosibles(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = await withTenant(tenantId, (client) =>
      IpercService.firmantesPosibles(client, tenantId, req.usuario!.id)
    );
    res.json({ data });
  },

  /** Los IPERC donde piden la firma de quien consulta y todavía no firmó («Por firmar» del celular). */
  async porFirmar(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = await withTenant(tenantId, (client) =>
      IpercService.porFirmar(client, tenantId, req.usuario!.id)
    );
    res.json({ data });
  },

  /** Los IPERC de conductores que esperan la respuesta de quien consulta para empezar, o que no pueden salir (#803). */
  async reglasDeSalida(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const reglas = await withTenant(tenantId, (client) => leerReglasDeSalida(client, tenantId));
    res.json({ reglas });
  },

  async guardarReglasDeSalida(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as ReglasDeSalidaInput;
    const reglas = await withTenant(tenantId, (client) =>
      guardarReglasDeSalida(client, tenantId, req.usuario!.id, data.reglas)
    );
    await registrarAuditoria({
      accion: "iperc.reglas_salida",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { reglas },
      contexto: contextoAuditoriaModulo(req),
    });
    // Los celulares abiertos las releen en el momento.
    await publicarEventoTenant(tenantId, "iperc.reglas_salida_cambiadas", {});
    res.json({ reglas });
  },

  async cambiarUsarUltima(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const { usar } = req.validatedBody as UsarUltimaInput;
    const fila = await withTenant(tenantId, (client) =>
      IpercService.cambiarUsarUltima(client, tenantId, id, usar)
    );
    if (!fila) {
      res.status(404).json({ message: "Línea base no encontrada" });
      return;
    }
    await registrarAuditoria({
      accion: "iperc.linea_base_usar_ultima",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { lineaBaseId: id, usar },
      contexto: contextoAuditoriaModulo(req),
    });
    // Los celulares abiertos vuelven a leer las tareas.
    await publicarEventoTenant(tenantId, "iperc.linea_base_usar_ultima", { lineaBaseId: id });
    res.json(fila);
  },

  async cambiarQueSeMuestra(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const { ocultos } = req.validatedBody as QueSeMuestraInput;
    const resultado = await withTenant(tenantId, (client) =>
      IpercService.cambiarQueSeMuestra(client, tenantId, id, ocultos)
    );
    if (resultado.frenan.length > 0) {
      res.status(409).json({
        message: `No se puede ocultar: ${resultado.frenan.join(", ")}. Sin ese EPP el conductor no sale o espera, según «Salida del conductor».`,
      });
      return;
    }
    if (!resultado.fila) {
      res.status(404).json({ message: "Línea base no encontrada" });
      return;
    }
    await registrarAuditoria({
      accion: "iperc.linea_base_que_se_muestra",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { lineaBaseId: id, ocultos },
      contexto: contextoAuditoriaModulo(req),
    });
    // Los celulares abiertos vuelven a leer las tareas.
    await publicarEventoTenant(tenantId, "iperc.linea_base_que_se_muestra", { lineaBaseId: id });
    res.json(resultado.fila);
  },

  async areas(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => leerAreasParaIperc(client, tenantId)));
  },

  async corregirTarea(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const data = req.validatedBody as CorregirTareaInput;
    const resultado = await withTenant(tenantId, (client) =>
      IpercService.corregirTarea(client, tenantId, id, data)
    );
    if (!resultado) {
      res.status(404).json({ message: "Línea base no encontrada" });
      return;
    }
    const { antes, fila } = resultado;
    await registrarAuditoria({
      accion: "iperc.corregir_linea_base",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { lineaBaseId: id, antes, despues: fila },
      contexto: contextoAuditoriaModulo(req),
    });
    // Los celulares abiertos vuelven a leer las tareas.
    await publicarEventoTenant(tenantId, "iperc.linea_base_corregida", { lineaBaseId: id });
    res.json(fila);
  },

  async cambiarQuienLaHace(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const { perfiles } = req.validatedBody as QuienLaHaceInput;
    const fila = await withTenant(tenantId, (client) =>
      IpercService.cambiarQuienLaHace(client, tenantId, id, perfiles)
    );
    if (!fila) {
      res.status(404).json({ message: "Línea base no encontrada" });
      return;
    }
    await registrarAuditoria({
      accion: "iperc.linea_base_quien_la_hace",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { lineaBaseId: id, perfiles },
      contexto: contextoAuditoriaModulo(req),
    });
    // Los celulares abiertos vuelven a leer las tareas.
    await publicarEventoTenant(tenantId, "iperc.linea_base_quien_la_hace", { lineaBaseId: id });
    res.json(fila);
  },

  async ultimos(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = await withTenant(tenantId, (client) =>
      IpercService.ultimosDeLaPersona(client, tenantId, req.usuario!.id)
    );
    res.json({ data });
  },

  async porResponder(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const data = await withTenant(tenantId, async (client) =>
      IpercService.porResponder(
        client,
        tenantId,
        req.usuario!.id,
        await visibilidadDe(client, tenantId, req.usuario!),
        req.query.todos === "1"
      )
    );
    res.json({ data });
  },

  /** Quien llenó el IPERC elige quiénes lo firman (hasta 19, renglones 2 a 20 del formato). */
  async elegirFirmantes(req: Request, res: Response) {
    const tenantId = getTenantId(req);
    const id = Number(req.params.id);
    const { usuario_ids } = req.validatedBody as ElegirFirmantesInput;
    const data = await withTenant(tenantId, (client) =>
      IpercService.elegirFirmantes(client, tenantId, req.usuario!, id, usuario_ids)
    );
    await registrarAuditoria({
      accion: "iperc.elegir_firmantes",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { ipercId: id, firmantes: usuario_ids.length },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json({ data });
  },

  async crear(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearIpercInput;
      // El conductor y el líder de mina llenan SU IPERC desde el celular, con peligros de una línea base: no arman uno
      // a mano como la oficina (#771).
      if (
        (req.usuario!.rol === "conductor_mina" || esLider(req.usuario!.rol)) &&
        data.origen !== "celular"
      ) {
        res.status(403).json({ message: "Tu perfil llena el IPERC desde «Mi jornada»" });
        return;
      }
      const { fila: iperc, creado } = await withTenant(tenantId, (client) =>
        IpercService.crear(client, tenantId, req.usuario!, data, llenadoSinSenal(req))
      );

      // Reintento de un envío que ya se había guardado (la respuesta
      // original se perdió en la red). No se audita ni se publica el
      // evento de nuevo -- eso ya pasó la primera vez. 200 y no 201 porque
      // esta llamada no creó nada, pero sí es un éxito para la cola offline
      // del dispositivo.
      if (!creado) {
        res
          .status(200)
          .json(iperc ?? { message: "Este IPERC ya se había registrado y luego se eliminó" });
        return;
      }

      await registrarAuditoria({
        accion: "iperc.crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { ipercId: iperc!.id, tipo: data.tipo },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "iperc.creado", { ipercId: iperc!.id, tipo: data.tipo });
      res.status(201).json(iperc);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      if (err instanceof Error && err.message.includes("no existe en este tenant")) {
        res.status(400).json({ message: err.message });
        return;
      }
      res.status(500).json({ message: "Error al crear IPERC" });
    }
  },

  async cambiarEstado(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const { estado, observacion, medida_correctiva, motivo } =
        req.validatedBody as CambiarEstadoIpercInput;
      const resultado = await withTenant(tenantId, async (client) => {
        const veredicto = await veredictoDeAprobacion(client, tenantId, req.usuario!, id);
        if (!veredicto.permitido) return veredicto;
        if (estado === "aprobado" && (await impideLaTarea(client, tenantId, id))) {
          return {
            permitido: false as const,
            estado: 409 as const,
            mensaje:
              "Con lo que registró, esta tarea no puede empezar. Recházalo con el motivo para que lo corrija.",
          };
        }
        // Quien autoriza la tarea firma el IPERC antes de aprobarlo (si la empresa tiene firmas). El IPERC que no existe
        // sigue el flujo de siempre (404 más abajo).
        if (
          estado === "aprobado" &&
          (await faltaLaFirmaDelAprobador(client, tenantId, req.usuario!.id, id))
        ) {
          return {
            permitido: false as const,
            estado: 409 as const,
            mensaje: "Firma el IPERC antes de aprobarlo: tu firma es la que autoriza la tarea.",
          };
        }
        return IpercService.cambiarEstado(client, tenantId, id, estado, req.usuario!.id, {
          observacion,
          medida_correctiva,
          motivo,
        });
      });
      if ("permitido" in resultado) {
        res.status(resultado.estado).json({ message: resultado.mensaje });
        return;
      }
      if (!resultado.ok) {
        if (resultado.motivo === "no_encontrado") {
          res.status(404).json({ message: "IPERC no encontrado" });
          return;
        }
        // 409, no 500: dos personas (ej. supervisor y gerente) intentando
        // aprobar/rechazar el mismo IPERC casi al mismo tiempo -- quien
        // llega segundo se entera de que ya no está en borrador, en vez
        // de pisar en silencio lo que decidió el primero.
        res.status(409).json({
          message: `El IPERC ya fue procesado (estado actual: ${resultado.estadoActual})`,
        });
        return;
      }
      // ¿Aprobó el mismo que lo redactó? No se bloquea --una operación chica
      // puede tener un solo admin-- pero un IPERC aprobado por su propio
      // autor no es una revisión, y el que audita tiene que poder encontrarlo
      // sin abrir uno por uno (mismo criterio que la autorrevisión de
      // alertas de combustible).
      const autoaprobado =
        resultado.fila.usuario_id != null && resultado.fila.usuario_id === req.usuario!.id;

      await registrarAuditoria({
        accion: autoaprobado ? "iperc.autoaprobado" : "iperc.cambiar_estado",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { ipercId: id, estado, motivo, autoaprobado, rol: req.usuario!.rol },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "iperc.estado_cambiado", { ipercId: id, estado });
      res.json(resultado.fila);
    } catch {
      res.status(500).json({ message: "Error al cambiar estado del IPERC" });
    }
  },

  async eliminar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const resultado = await withTenant(tenantId, (client) =>
        IpercService.eliminar(client, tenantId, id)
      );
      if (!resultado.ok) {
        if (resultado.motivo === "no_encontrado") {
          res.status(404).json({ message: "IPERC no encontrado" });
          return;
        }
        // Un IPERC aprobado es el registro de que alguien evaluó y autorizó el riesgo de una tarea: es lo que se
        // presenta en una fiscalización o después de un accidente. Nadie lo elimina antes de cumplir el plazo de
        // conservación de la empresa (20 años por defecto); después, solo el administrador.
        const anios = await withTenant(tenantId, (client) => aniosDeRetencion(client, tenantId));
        res.status(409).json({
          message:
            `Este IPERC está ${resultado.estadoActual} y se conserva ${anios} años desde su fecha: ` +
            `todavía no se puede eliminar. Solo se eliminan los que siguen en borrador.`,
        });
        return;
      }
      await registrarAuditoria({
        accion: "iperc.eliminar",
        tenantId,
        usuarioId: req.usuario!.id,
        // El CONTENIDO de lo que se borró, no solo el id: un DELETE deja la
        // fila fuera de la base para siempre, y "se eliminó el IPERC #12" no
        // le sirve a nadie seis meses después.
        detalle: { ipercId: id, eliminado: resultado.fila },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "iperc.eliminado", { ipercId: id });
      res.json({ message: "Eliminado" });
    } catch {
      res.status(500).json({ message: "Error al eliminar IPERC" });
    }
  },

  // ── Línea Base ───────────────────────────────────────────────────────
  /** Las líneas base aprobadas con sus peligros, para llenar el IPERC en el celular (#771). */
  async paraLlenar(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = await withTenant(tenantId, (client) =>
        IpercService.lineasBaseParaLlenar(client, tenantId, req.usuario!.rol)
      );
      // `perfil`: el teléfono guarda esta lista y no la usa para otra persona con otro perfil (#832).
      res.json({ data, perfil: perfilParaTareas(req.usuario!.rol) });
    } catch {
      res.status(500).json({ message: "Error al leer las líneas base" });
    }
  },

  async getLineasBase(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const paginacion = parsePaginacion(req.query);
      const filas = await withTenant(tenantId, (client) =>
        IpercService.getLineasBase(client, tenantId, paginacion)
      );
      res.json(armarRespuestaPaginada(filas, paginacion));
    } catch {
      res.status(500).json({ message: "Error al obtener líneas base" });
    }
  },

  async getLineaBase(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const lineaBase = await withTenant(tenantId, (client) =>
        IpercService.getLineaBase(client, tenantId, Number(req.params.id))
      );
      if (!lineaBase) {
        res.status(404).json({ message: "Línea base no encontrada" });
        return;
      }
      res.json(lineaBase);
    } catch {
      res.status(500).json({ message: "Error al obtener línea base" });
    }
  },

  async crearLineaBase(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const data = req.validatedBody as CrearLineaBaseInput;
      const lineaBase = await withTenant(tenantId, (client) =>
        IpercService.crearLineaBase(client, tenantId, req.usuario!.id, data)
      );
      await registrarAuditoria({
        accion: "iperc.crear_linea_base",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { lineaBaseId: lineaBase.id },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "iperc.linea_base_creada", {
        lineaBaseId: lineaBase.id,
      });
      res.status(201).json(lineaBase);
    } catch {
      res.status(500).json({ message: "Error al crear línea base" });
    }
  },

  /** Re-evalúa una línea base con la matriz 5×5 (la evaluación vieja no se convierte sola). Vuelve a «borrador». */
  async reevaluarLineaBase(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const data = req.validatedBody as ReevaluarLineaBaseInput;
      const resultado = await withTenant(tenantId, (client) =>
        IpercService.reevaluarLineaBase(client, tenantId, id, data)
      );
      if (!resultado.ok) {
        if (resultado.motivo === "no_encontrada") {
          res.status(404).json({ message: "Línea base no encontrada" });
        } else if (resultado.motivo === "items_no_coinciden") {
          res.status(400).json({
            message: "Hay que evaluar todos los ítems de la línea base, y solo los suyos",
          });
        } else {
          res.status(409).json({
            message:
              "Esta línea base ya está evaluada con la matriz 5×5 y no se vuelve a evaluar desde aquí",
          });
        }
        return;
      }
      await registrarAuditoria({
        accion: "iperc.reevaluar_linea_base",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { lineaBaseId: id, items: data.items.length },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "iperc.linea_base_reevaluada", { lineaBaseId: id });
      res.json({ id, estado: "borrador" });
    } catch {
      res.status(500).json({ message: "Error al re-evaluar la línea base" });
    }
  },

  async cambiarEstadoLineaBase(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const { estado } = req.validatedBody as CambiarEstadoLineaBaseInput;
      const resultado = await withTenant(tenantId, (client) =>
        IpercService.cambiarEstadoLineaBase(client, tenantId, id, estado, req.usuario!.id)
      );
      if (!resultado.ok) {
        if (resultado.motivo === "no_encontrado") {
          res.status(404).json({ message: "Línea base no encontrada" });
          return;
        }
        // 409, mismo motivo que cambiarEstado(): dos aprobaciones/
        // rechazos casi simultáneos ya no se pisan en silencio.
        res.status(409).json({
          message: `La línea base ya fue procesada (estado actual: ${resultado.estadoActual})`,
        });
        return;
      }
      await registrarAuditoria({
        accion: "iperc.cambiar_estado_linea_base",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { lineaBaseId: id, estado },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "iperc.linea_base_estado_cambiado", {
        lineaBaseId: id,
        estado,
      });
      res.json(resultado.fila);
    } catch {
      res.status(500).json({ message: "Error al cambiar estado de la línea base" });
    }
  },

  async eliminarLineaBase(req: Request, res: Response) {
    try {
      const tenantId = getTenantId(req);
      const id = Number(req.params.id);
      const resultado = await withTenant(tenantId, (client) =>
        IpercService.eliminarLineaBase(client, tenantId, id)
      );
      if (!resultado.ok) {
        if (resultado.motivo === "no_encontrado") {
          res.status(404).json({ message: "Línea base no encontrada" });
          return;
        }
        res.status(409).json({
          message:
            `Esta línea base está ${resultado.estadoActual} y no se puede eliminar. ` +
            `Los IPERC emitidos con ella la referencian.`,
        });
        return;
      }
      await registrarAuditoria({
        accion: "iperc.eliminar_linea_base",
        tenantId,
        usuarioId: req.usuario!.id,
        // El contenido, no solo el id: un DELETE la saca de la base para
        // siempre (mismo criterio que el IPERC).
        detalle: { lineaBaseId: id, eliminada: resultado.fila },
        contexto: contextoAuditoriaModulo(req),
      });
      await publicarEventoTenant(tenantId, "iperc.linea_base_eliminada", { lineaBaseId: id });
      res.json({ message: "Eliminada" });
    } catch {
      res.status(500).json({ message: "Error al eliminar línea base" });
    }
  },
};
