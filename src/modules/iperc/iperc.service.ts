/** src/modules/iperc/iperc.service.ts */

import type { PoolClient } from "pg";
import type { Paginacion, CursorPaginacion } from "../../server/shared/utils/pagination";
import type {
  CrearIpercInput,
  CorregirTareaInput,
  CrearLineaBaseInput,
  QueSeMuestraInput,
  ReevaluarLineaBaseInput,
} from "../../server/schemas/iperc.schema";
import type { Visibilidad } from "../../server/services/soloLoSuyo.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { idempotentInsert } from "../../server/shared/utils/idempotentInsert";
import { GRUPOS_SIEMPRE } from "./formatoSic013";
import { IpercRepository } from "./iperc.repository";
import { leerReglasDeSalida } from "./iperc.reglas";
import { perfilParaTareas, puedeLlenarLaTarea } from "../../server/shared/utils/perfilesAsignados";
import { calcularSalida, eppQueFrena } from "./salida";

export const IpercService = {
  getAll(
    client: PoolClient,
    tenantId: string,
    paginacion: CursorPaginacion,
    tipo?: string,
    visibilidad: Visibilidad | null = null
  ) {
    return IpercRepository.findAll(client, tenantId, paginacion, tipo, visibilidad);
  },

  getById(
    client: PoolClient,
    tenantId: string,
    id: number,
    visibilidad: Visibilidad | null = null
  ) {
    return IpercRepository.findById(client, tenantId, id, visibilidad);
  },

  firmaDelAutor(client: PoolClient, tenantId: string, ipercId: number, usuarioId: string) {
    return IpercRepository.firmaDelAutor(client, tenantId, ipercId, usuarioId);
  },

  firmantesPosibles(client: PoolClient, tenantId: string, yoId: string) {
    return IpercRepository.firmantesPosibles(client, tenantId, yoId);
  },

  firmantesDe(client: PoolClient, tenantId: string, ipercId: number) {
    return IpercRepository.firmantesDe(client, tenantId, ipercId);
  },

  firmantesParaPdf(client: PoolClient, tenantId: string, ipercId: number) {
    return IpercRepository.firmantesParaPdf(client, tenantId, ipercId);
  },

  porFirmar(client: PoolClient, tenantId: string, usuarioId: string) {
    return IpercRepository.porFirmar(client, tenantId, usuarioId);
  },

  porResponder(
    client: PoolClient,
    tenantId: string,
    yoId: string,
    visibilidad: Visibilidad | null,
    todos = false
  ) {
    return IpercRepository.porResponder(client, tenantId, yoId, visibilidad, todos);
  },

  /**
   * Quien llenó el IPERC (o el administrador) elige a los compañeros que deben firmarlo. Solo mientras está en
   * borrador: «la firma lo cierra», un IPERC aprobado o rechazado no cambia.
   */
  async elegirFirmantes(
    client: PoolClient,
    tenantId: string,
    usuario: { id: string; rol: string },
    ipercId: number,
    ids: string[]
  ) {
    const { rows } = await client.query<{ usuario_id: string | null; estado: string }>(
      `SELECT usuario_id, estado FROM ipercs WHERE tenant_id = $1 AND id = $2`,
      [tenantId, ipercId]
    );
    const iperc = rows[0];
    // Si no es suyo, para él no existe (no se revela que el IPERC está).
    if (!iperc || (usuario.rol !== "admin" && iperc.usuario_id !== usuario.id)) {
      throw new AppError(404, "IPERC no encontrado");
    }
    if (iperc.estado !== "borrador") {
      throw new AppError(409, "El IPERC ya fue procesado: no se puede cambiar quién lo firma.");
    }
    const r = await IpercRepository.guardarFirmantes(
      client,
      tenantId,
      ipercId,
      iperc.usuario_id,
      usuario.id,
      ids
    );
    if (!r.ok) {
      throw new AppError(400, "Alguna de las personas elegidas no puede firmar este IPERC.");
    }
    return IpercRepository.firmantesDe(client, tenantId, ipercId);
  },

  rango(
    client: PoolClient,
    tenantId: string,
    desde: string,
    hasta: string,
    visibilidad: Visibilidad | null = null,
    tipo?: "continuo" | "especifico"
  ) {
    return IpercRepository.rango(client, tenantId, desde, hasta, visibilidad, tipo);
  },

  /** Devuelve `creado: false` cuando este IPERC ya se había creado con el
   *  mismo `cliente_uuid` -- el reintento de un envío cuya respuesta se
   *  perdió. El controller usa ese flag para no auditar ni publicar el
   *  evento dos veces. Sin `cliente_uuid` en el body, se comporta igual
   *  que antes: siempre crea. */
  crear(
    client: PoolClient,
    tenantId: string,
    usuario: { id: string; rol: string },
    data: CrearIpercInput,
    /** Cuándo se llenó, si estuvo en la cola sin señal (ver llenadoSinSenal.ts). */
    llenadoEn: Date | null = null
  ) {
    return idempotentInsert({
      client,
      tenantId,
      modulo: "iperc",
      clienteUuid: data.cliente_uuid,
      insertar: async () => {
        if (data.origen === "celular") {
          const ids = data.items.map((i) => i.linea_base_item_id!);
          const coincide = await IpercRepository.lineaBaseCoincide(
            client,
            tenantId,
            data.linea_base_id!,
            ids
          );
          if (!coincide) {
            throw new AppError(
              400,
              "La línea base no está aprobada o sus peligros no coinciden con los enviados"
            );
          }
          const tarea = await IpercRepository.quienLaHace(client, tenantId, data.linea_base_id!);
          if (!tarea || !puedeLlenarLaTarea(usuario.rol, tarea, data.perfiles_vistos_en)) {
            throw new AppError(
              403,
              "Esa tarea no está asignada a tu perfil. Elige otra o avisa a SSOMA."
            );
          }
        }
        const fila = await IpercRepository.crear(client, tenantId, usuario.id, data, llenadoEn);
        // Solo el del conductor de mina dice si puede empezar (#803): el líder y la oficina siguen como hoy.
        if (usuario.rol !== "conductor_mina") return { id: fila.id as number, fila };
        const { salida, motivos } = calcularSalida(
          fila.verificacion,
          fila.requiere_petar,
          fila.items,
          await leerReglasDeSalida(client, tenantId)
        );
        await IpercRepository.guardarSalida(client, tenantId, fila.id, salida, motivos);
        return { id: fila.id as number, fila: { ...fila, salida, salida_motivos: motivos } };
      },
      recuperar: (filaId) => IpercRepository.findById(client, tenantId, filaId),
    });
  },

  cambiarEstado(
    client: PoolClient,
    tenantId: string,
    id: number,
    estado: "aprobado" | "rechazado",
    aprobadoPor: string,
    escrito: { observacion?: string; medida_correctiva?: string; motivo?: string } = {}
  ) {
    return IpercRepository.cambiarEstado(client, tenantId, id, estado, aprobadoPor, escrito);
  },

  eliminar(client: PoolClient, tenantId: string, id: number) {
    return IpercRepository.eliminar(client, tenantId, id);
  },

  // ── Línea Base ───────────────────────────────────────────────────────
  lineasBaseParaLlenar(client: PoolClient, tenantId: string, rol: string) {
    return IpercRepository.lineasBaseParaLlenar(client, tenantId, perfilParaTareas(rol));
  },

  corregirTarea(client: PoolClient, tenantId: string, id: number, data: CorregirTareaInput) {
    return IpercRepository.corregirTarea(client, tenantId, id, data);
  },

  cambiarQuienLaHace(client: PoolClient, tenantId: string, id: number, perfiles: string[]) {
    return IpercRepository.cambiarQuienLaHace(client, tenantId, id, perfiles);
  },

  cambiarUsarUltima(client: PoolClient, tenantId: string, id: number, usar: boolean) {
    return IpercRepository.cambiarUsarUltima(client, tenantId, id, usar);
  },

  /** Un EPP que frena la salida del conductor no se oculta: no sabría por qué no puede salir. */
  async cambiarQueSeMuestra(
    client: PoolClient,
    tenantId: string,
    id: number,
    ocultos: QueSeMuestraInput["ocultos"]
  ) {
    const reglas = await leerReglasDeSalida(client, tenantId);
    const epp = GRUPOS_SIEMPRE.find((g) => g.id === "epp")!;
    const frenan = epp.conceptos
      .filter((c) => ocultos.epp.includes(c.id) && eppQueFrena(c.id, reglas))
      .map((c) => c.texto);
    if (frenan.length > 0) return { frenan, fila: null };
    const fila = await IpercRepository.cambiarQueSeMuestra(client, tenantId, id, ocultos);
    return { frenan, fila };
  },

  ultimosDeLaPersona(client: PoolClient, tenantId: string, usuarioId: string) {
    return IpercRepository.ultimosDeLaPersona(client, tenantId, usuarioId);
  },

  getLineasBase(client: PoolClient, tenantId: string, paginacion: Paginacion) {
    return IpercRepository.findLineasBase(client, tenantId, paginacion);
  },

  getLineaBase(client: PoolClient, tenantId: string, id: number) {
    return IpercRepository.findLineaBaseConItems(client, tenantId, id);
  },

  crearLineaBase(
    client: PoolClient,
    tenantId: string,
    creadoPor: string,
    data: CrearLineaBaseInput
  ) {
    return IpercRepository.crearLineaBase(client, tenantId, creadoPor, data);
  },

  reevaluarLineaBase(
    client: PoolClient,
    tenantId: string,
    id: number,
    data: ReevaluarLineaBaseInput
  ) {
    return IpercRepository.reevaluarLineaBase(client, tenantId, id, data);
  },

  cambiarEstadoLineaBase(
    client: PoolClient,
    tenantId: string,
    id: number,
    estado: "aprobado" | "rechazado",
    aprobadoPor: string
  ) {
    return IpercRepository.cambiarEstadoLineaBase(client, tenantId, id, estado, aprobadoPor);
  },

  eliminarLineaBase(client: PoolClient, tenantId: string, id: number) {
    return IpercRepository.eliminarLineaBase(client, tenantId, id);
  },
};
