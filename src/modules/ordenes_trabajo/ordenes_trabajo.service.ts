/** src/modules/ordenes_trabajo/ordenes_trabajo.service.ts */

import type { PoolClient } from "pg";
import type { Paginacion } from "../../server/shared/utils/pagination";
import type {
  CrearOrdenTrabajoInput,
  ActualizarOrdenTrabajoInput,
  CambiarEstadoOrdenTrabajoInput,
  CambiarTareasInput,
} from "../../server/schemas/ordenes_trabajo.schema";
import { cuantosOperanConCasilla } from "../../server/services/permisosPestanas.service";
import { idempotentInsert } from "../../server/shared/utils/idempotentInsert";
import { asignarOrden } from "./ordenes_trabajo.asignacion";
import { darConformidad } from "./ordenes_trabajo.conformidad";
import { liberarUnidad } from "./ordenes_trabajo.liberacion";
import { exigirFirmaParaCompletar } from "./ordenes_trabajo.falla";
import {
  mecanicosConCarga,
  resumenDeOrdenes,
  type FiltrosDeOrdenes,
  type Vecinos,
} from "./ordenes_trabajo.consulta";
import type { Visibilidad } from "../../server/services/soloLoSuyo.service";
import {
  descartarCronometro,
  detenerCronometro,
  detenerSiCambioElResponsable,
  quitarEspera,
} from "./ordenes_trabajo.cronometro";
import { OrdenesTrabajoRepository } from "./ordenes_trabajo.repository";
import { cerrarRepuestosDeLaOrden } from "./ordenes_trabajo.repuestos";
import { cambiarTareas } from "./ordenes_trabajo.tareas";

export const OrdenesTrabajoService = {
  getAll(
    client: PoolClient,
    tenantId: string,
    paginacion: Paginacion,
    filtros: FiltrosDeOrdenes,
    vecinos: Vecinos,
    visibilidad: Visibilidad | null = null
  ) {
    return OrdenesTrabajoRepository.findAll(
      client,
      tenantId,
      paginacion,
      filtros,
      vecinos,
      visibilidad
    );
  },

  resumen(client: PoolClient, tenantId: string, visibilidad: Visibilidad | null = null) {
    return resumenDeOrdenes(client, tenantId, visibilidad);
  },

  resumenDelMecanico(client: PoolClient, tenantId: string, mecanicoId: string) {
    return OrdenesTrabajoRepository.resumenDelMecanico(client, tenantId, mecanicoId);
  },

  mecanicos(client: PoolClient, tenantId: string) {
    return mecanicosConCarga(client, tenantId);
  },

  asignar(
    client: PoolClient,
    tenantId: string,
    id: number,
    asignadoA: string | null,
    tallerExterno: string | null = null
  ) {
    return asignarOrden(client, tenantId, id, asignadoA, tallerExterno).then(async (r) => {
      if (r?.cambio) await detenerSiCambioElResponsable(client, tenantId, id);
      return r;
    });
  },

  /** `conUnidades`: el usuario tiene un módulo que mantiene unidades (Flota o Mantenimiento). Sin él no se lee `equipos` (ver `opcionales`). */
  getById(
    client: PoolClient,
    tenantId: string,
    id: number,
    conUnidades = true,
    visibilidad: Visibilidad | null = null
  ) {
    return OrdenesTrabajoRepository.findById(client, tenantId, id, conUnidades, visibilidad);
  },

  /** Devuelve `creado: false` cuando esta OT ya se había creado con el
   *  mismo `cliente_uuid` -- el reintento de un envío cuya respuesta se
   *  perdió (online u offline: la creación de OT participa de la cola
   *  offline, ver src/modules/registry.ts). El controller usa ese flag
   *  para no auditar ni publicar el evento dos veces. */
  crear(
    client: PoolClient,
    tenantId: string,
    usuarioId: string,
    data: CrearOrdenTrabajoInput,
    conUnidades = true
  ) {
    return idempotentInsert({
      client,
      tenantId,
      modulo: "ordenes_trabajo",
      clienteUuid: data.cliente_uuid,
      insertar: async () => {
        const fila = await OrdenesTrabajoRepository.crear(client, tenantId, usuarioId, data);
        return { id: fila.id as number, fila };
      },
      recuperar: (filaId) =>
        OrdenesTrabajoRepository.findById(client, tenantId, filaId, conUnidades),
    });
  },

  async actualizar(
    client: PoolClient,
    tenantId: string,
    id: number,
    data: ActualizarOrdenTrabajoInput
  ) {
    const resultado = await OrdenesTrabajoRepository.actualizar(client, tenantId, id, data);
    if (resultado) await detenerSiCambioElResponsable(client, tenantId, id);
    return resultado;
  },

  /** Cambia el estado y, si la orden se cierra, aplica sus repuestos (en la misma transacción). */
  async cambiarEstado(
    client: PoolClient,
    tenantId: string,
    id: number,
    data: CambiarEstadoOrdenTrabajoInput,
    usuarioId: string
  ) {
    // Lo pendiente de la falla no detiene el taller: solo completar pide la firma (F4).
    if (data.estado === "completada") await exigirFirmaParaCompletar(client, tenantId, id);
    const resultado = await OrdenesTrabajoRepository.cambiarEstado(client, tenantId, id, data);
    if (!resultado.ok || (data.estado !== "completada" && data.estado !== "cancelada")) {
      return { ...resultado, repuestos: null };
    }
    // Al cerrar: lo contado queda como horas (cancelada no tiene costo) y se quita la espera.
    if (data.estado === "completada") await detenerCronometro(client, tenantId, id);
    else await descartarCronometro(client, tenantId, id);
    await quitarEspera(client, tenantId, id);
    const cerradaEn = resultado.fila.fecha_cierre
      ? new Date(resultado.fila.fecha_cierre)
      : new Date();
    const repuestos = await cerrarRepuestosDeLaOrden(
      client,
      tenantId,
      usuarioId,
      id,
      data.estado,
      cerradaEn
    );
    return { ...resultado, repuestos };
  },

  cambiarTareas(client: PoolClient, tenantId: string, id: number, data: CambiarTareasInput) {
    return cambiarTareas(client, tenantId, id, data);
  },

  liberarUnidad(client: PoolClient, tenantId: string, id: number, usuarioId: string) {
    return liberarUnidad(client, tenantId, id, usuarioId);
  },

  darConformidad(client: PoolClient, tenantId: string, id: number, usuarioId: string) {
    return darConformidad(client, tenantId, id, usuarioId);
  },

  cuantosDanConformidad(client: PoolClient, tenantId: string) {
    // Con ninguna, las unidades no se liberan.
    return cuantosOperanConCasilla(client, tenantId, "ordenes_trabajo", "conformidad:dar");
  },

  eliminar(client: PoolClient, tenantId: string, id: number) {
    return OrdenesTrabajoRepository.eliminar(client, tenantId, id);
  },

  getUsuariosAsignables(client: PoolClient, tenantId: string) {
    return OrdenesTrabajoRepository.findUsuariosAsignables(client, tenantId);
  },
};
