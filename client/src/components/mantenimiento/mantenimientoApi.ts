// client/src/components/mantenimiento/mantenimientoApi.ts
//
// Lectura del ecosistema «Gestión de mantenimiento» (/api/erp/mantenimiento).
import type { CalendarioPreventivo, ServicioProgramado } from "./calendarioPreventivo";
import type {
  ChecklistsDeHoy,
  OpcionesDeRegistros,
  DetalleDeChecklist,
  RegistroDeChecklist,
} from "./checklistsMantenimiento";
import type { CostosDeLaOrden } from "./costosDeOrden";
import type { RegistroDeFatiga } from "./fatigaMantenimiento";
import type { FilaDeFormato } from "./formatosMantenimiento";
import {
  consultaDe,
  type FiltrosDeIndicadores,
  type Indicadores,
} from "./indicadoresMantenimiento";
import type {
  CifrasDeOrdenes,
  DetalleDeOrdenEnOficina,
  FilaDeOrden,
  MecanicoConCarga,
} from "./ordenesMantenimiento";
import type { CuerpoDelPlan } from "./planesFormulario";
import type {
  EquipoConPlan,
  LecturaDelEquipo,
  ListaDePlanes,
  PlanPreventivo,
  ResumenPreventivo,
  ServicioRegistrado,
} from "./planesPreventivo";
import type { RecursosDeAlmacen } from "./recursosAlmacen";
import type { RecursosDeIperc, ResumenDeIperc } from "./recursosIperc";
import type {
  LineaDeRepuesto,
  RepuestosDeLaOrden,
  ResultadoDelCatalogo,
  ResumenDeRepuestos,
} from "./repuestosDeOrden";
import { apiFetch } from "../../services/apiClient";

export interface EquipoMantenimiento {
  id: number;
  placa_codigo: string;
  tipo: string;
  marca: string | null;
  modelo: string | null;
  medidor: "horometro" | "odometro";
  lectura: number;
  propiedad: "propia" | "alquilada";
  area_id: number | null;
  area: string | null;
  /** Unidad creada sin ficha (por ejemplo desde Combustible): falta completar sus datos. */
  por_completar: boolean;
  /** Calculado por el servidor al consultar la lista (M5). */
  estado?: EstadoDeUnidad;
  /** «Qué pasa»; null si está operativa. */
  motivo?: string | null;
}

export type EstadoDeUnidad = "detenida" | "en_mantenimiento" | "operativa";

export interface ListaDeEquipos {
  equipos: EquipoMantenimiento[];
  tipos: string[];
  total: number;
}

/** Lo que el servidor devuelve cuando algo falla: un mensaje o la lista de campos inválidos. */
async function mensajeDeError(res: Response): Promise<string> {
  const data = await res.json().catch(() => ({}));
  return (
    data.errors?.[0]?.message ||
    data.message ||
    data.error ||
    `No se pudo guardar (HTTP ${res.status})`
  );
}

async function leer<T>(ruta: string): Promise<T> {
  const res = await apiFetch(`/api/erp/mantenimiento${ruta}`);
  if (!res.ok) throw new Error(await mensajeDeError(res));
  return (await res.json()) as T;
}

async function escribir<T>(
  metodo: "POST" | "PUT" | "PATCH" | "DELETE",
  ruta: string,
  cuerpo?: unknown
) {
  const res = await apiFetch(`/api/erp/mantenimiento${ruta}`, {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (!res.ok) throw new Error(await mensajeDeError(res));
  return (await res.json()) as T;
}

export interface AreaMantenimiento {
  id: number;
  nombre: string;
  /** Equipos activos que tiene; con alguno no se puede quitar. */
  equipos: number;
  /** Una desactivada no se ofrece al elegir área; las unidades que ya la tienen la conservan. */
  activa: boolean;
}

/** Lo que se manda al registrar o editar un equipo. */
export interface DatosDeEquipo {
  placa_codigo: string;
  tipo: string;
  marca: string;
  modelo: string;
  medidor: "horometro" | "odometro";
  lectura: number;
  propiedad: "propia" | "alquilada";
  area_id: number | null;
}

export const listarEquipos = () => leer<ListaDeEquipos>("/equipos");
export const listarAreas = () => leer<AreaMantenimiento[]>("/areas");
/** `clienteUuid` se fija al abrir el formulario: un reintento (doble clic, mala señal) no crea otro equipo. */
export const crearEquipo = (datos: DatosDeEquipo, clienteUuid: string) =>
  escribir<EquipoMantenimiento>("POST", "/equipos", { ...datos, cliente_uuid: clienteUuid });
export const actualizarEquipo = (id: number, datos: DatosDeEquipo) =>
  escribir<EquipoMantenimiento>("PUT", `/equipos/${id}`, datos);
export const quitarEquipo = (id: number, motivo: string) =>
  escribir<{ ok: true }>("PATCH", `/equipos/${id}/quitar`, { motivo });
export const crearArea = (nombre: string) =>
  escribir<AreaMantenimiento>("POST", "/areas", { nombre });
export const actualizarArea = (id: number, cambios: { nombre?: string; activa?: boolean }) =>
  escribir<AreaMantenimiento>("PATCH", `/areas/${id}`, cambios);
export const quitarArea = (id: number) => escribir<{ ok: true }>("DELETE", `/areas/${id}`);

/** Un turno de la empresa y cuántas personas lo tienen; con alguna no se puede quitar. */
export interface TurnoMantenimiento {
  id: number;
  nombre: string;
  personas: number;
  /** «HH:MM» en hora de Lima, o `null` si el turno no tiene horario. */
  inicio: string | null;
  fin: string | null;
}

/** Una persona a la que se le puede poner turno. */
export interface PersonaConTurno {
  id: string;
  nombre: string;
  rol: string;
  turno_id: number | null;
}

export const listarTurnos = () => leer<TurnoMantenimiento[]>("/turnos");
export const crearTurno = (nombre: string) =>
  escribir<TurnoMantenimiento>("POST", "/turnos", { nombre });
export const quitarTurno = (id: number) => escribir<{ ok: true }>("DELETE", `/turnos/${id}`);
export const guardarHorarioDeTurno = (id: number, inicio: string | null, fin: string | null) =>
  escribir<{ ok: true }>("PUT", `/turnos/${id}/horario`, { inicio, fin });
/** Solo el administrador ve esta lista (el servidor responde 403 a los demás). */
export const listarPersonal = () => leer<PersonaConTurno[]>("/personas");
export const asignarTurno = (personaId: string, turnoId: number | null) =>
  escribir<{ usuario_id: string; turno_id: number | null }>("PUT", `/personas/${personaId}/turno`, {
    turno_id: turnoId,
  });

export type TipoReglaAlcance = "persona" | "turno" | "unidad" | "area";

/** Una regla de alcance de un líder: el destino (uuid de la persona o id numérico) y cómo se ve en pantalla. */
export interface ReglaAlcance {
  tipo: TipoReglaAlcance;
  id: string | number;
  etiqueta: string;
}

export interface LiderConReglas {
  id: string;
  nombre: string;
  reglas: number;
}

export interface AlcanceResuelto {
  personas: string[];
  equipos: number[];
}

/** Solo el administrador (el servidor responde 403 a los demás). */
export const listarLideres = () => leer<LiderConReglas[]>("/lideres");
export const leerAlcanceDelLider = (liderId: string) =>
  leer<{ reglas: ReglaAlcance[] }>(`/lideres/${liderId}/alcance`).then((d) => d.reglas);
export const guardarAlcanceDelLider = (
  liderId: string,
  reglas: { tipo: TipoReglaAlcance; id: string | number }[]
) =>
  escribir<{ reglas: ReglaAlcance[] }>("PUT", `/lideres/${liderId}/alcance`, { reglas }).then(
    (d) => d.reglas
  );
export const leerAlcanceResuelto = (liderId: string) =>
  leer<AlcanceResuelto>(`/lideres/${liderId}/alcance/resuelto`);

export interface ResumenMantenimiento {
  total: number | null;
  propios: number | null;
  alquilados: number | null;
  sin_area: number | null;
  areas: AreaMantenimiento[] | null;
  /** Unidades que registró Operaciones (Flota) y Mantenimiento aún no completó. 0 sin Flota. */
  por_importar: number | null;
  /** La meta de Configuración: tiñe cada área en el Centro; null si la cifra no es visible. */
  meta_disponibilidad: number | null;
  estados: { operativas: number; en_mantenimiento: number; detenidas: number } | null;
  /** Solo las áreas con equipos, por nombre; «sin área» al final. */
  estado_por_area: AreaDelCentro[] | null;
  /** null si la persona no tiene Órdenes de trabajo. */
  ordenes: OrdenesDelCentro | null;
  /** null si la persona no tiene Checklists. */
  checklists: ChecklistsDelCentro | null;
  /** null si la persona no tiene Fatiga. */
  fatiga?: FatigaDelCentro | null;
  vista_lider_resumida: boolean;
}

export interface UnidadDelCentro {
  id: number;
  placa: string;
  estado: EstadoDeUnidad;
  alquilada: boolean;
}
export interface AreaDelCentro {
  area_id: number | null;
  nombre: string | null;
  unidades: UnidadDelCentro[];
}
/** Cuántos casos hay y los primeros que se nombran. */
export interface Aviso<T> {
  total: number;
  casos: T[];
}
export interface OrdenSinMecanico {
  id: number;
  unidad: string | null;
  titulo: string;
  urgente: boolean;
}
export interface OrdenesDelCentro {
  abiertas: number | null;
  urgentes: number | null;
  ordenes_de_checklist?: number | null;
  /** Completadas que esperan conformidad; solo viene con la regla encendida. */
  por_conformar?: Aviso<{ id: number; unidad: string | null; titulo: string }> | null;
  sin_mecanico: (Aviso<OrdenSinMecanico> & { urgentes: number }) | null;
  del_mes: { correctivo: number; preventivo: number } | null;
}
export interface ChecklistDelCentro {
  id: number;
  unidad: string | null;
  fallas: string | null;
}
export interface CasoDeFatiga {
  id: number;
  persona: string;
  resultado: "apto" | "no_conduce" | "evaluacion_medica";
}
export interface FatigaDelCentro {
  /** Quien, según su última fatiga de hoy, no conduce o necesita evaluación médica. */
  no_conducen_hoy: Aviso<CasoDeFatiga> | null;
  /** Fatigas de la última semana que todavía no tienen la firma de revisión. */
  sin_revision: Aviso<CasoDeFatiga> | null;
}
export interface ChecklistsDelCentro {
  hechos_hoy: number | null;
  sin_checklist_hoy: Aviso<string> | null;
  no_aptos_hoy: Aviso<ChecklistDelCentro> | null;
  por_autorizar: Aviso<ChecklistDelCentro> | null;
  /** Checklists de líderes de la última semana que esperan el visto bueno de SSOMA. */
  sin_visto_bueno?: Aviso<ChecklistDelCentro> | null;
}
export const indicadoresMantenimiento = (filtros: FiltrosDeIndicadores) =>
  leer<Indicadores>(`/indicadores${consultaDe(filtros)}`);

/** Lo que le importa a Mantenimiento del Almacén (M12). Solo para quien tiene el módulo; sin él el servidor dice 403. */
export const recursosDeAlmacen = () => leer<RecursosDeAlmacen>("/recursos/almacen");
/** Cómo está la autorización de seguridad de las órdenes (M12). Solo para quien tiene IPERC; sin él, 403. */
export const recursosDeIperc = () => leer<RecursosDeIperc>("/recursos/iperc");
/** Solo las cifras: es lo que lleva la insignia del menú. */
export const resumenDeIperc = () => leer<ResumenDeIperc>("/recursos/iperc/resumen");

export const resumenMantenimiento = () => leer<ResumenMantenimiento>("/resumen");

/** Las unidades de Operaciones sin completar: comparten el maestro de equipos, solo les falta su área y su propiedad. */
export const listarPendientes = () =>
  leer<{ equipos: EquipoMantenimiento[] }>("/equipos/pendientes").then((d) => d.equipos);
/** Les da el área y la propiedad. Repetirla no hace nada (devuelve 0 completadas). */
export const completarEquipos = (datos: {
  ids: number[];
  propiedad: "propia" | "alquilada";
  area_id: number | null;
}) => escribir<{ completados: number; ids: number[] }>("POST", "/equipos/completar", datos);

/** Las reglas y metas de la empresa. Se guardan; todavía no actúan (ver configMantenimiento.ts). */
export interface ConfigMantenimiento {
  ot_de_hallazgo: boolean;
  bloquea_sin_iperc: boolean;
  alerta_repuestos: boolean;
  exige_conformidad: boolean;
  /** El líder libera la unidad con un botón después de cerrar (F5). */
  exige_liberacion: boolean;
  meta_disponibilidad: number;
  meta_preventivo: number;
  meta_mttr_horas: number;
  meta_mtbf_horas: number;
  /** Soles por hora de taller; null = sin definir. */
  tarifa_hora: number | null;
  /** Soles al mes; null = sin presupuesto. */
  presupuesto_mensual: number | null;
  centro_areas_por_cifra: Record<ClaveCifraCentro, AreaCifraCentro>;
  lider_centro_resumido: boolean;
  /** Quién recibe la orden de falla (F4). */
  recepcion_ot_falla: "sin_pasos" | "lider" | "jefe";
  /** Años que se conservan checklists e IPERC antes de poder eliminarse. */
  retencion_anios: number;
}

export const CIFRAS_CENTRO_CONFIG = [
  { clave: "estado_unidades", nombre: "Estado de unidades" },
  { clave: "ordenes_abiertas", nombre: "Órdenes abiertas y urgentes" },
  { clave: "ordenes_sin_mecanico", nombre: "Órdenes sin mecánico" },
  { clave: "ordenes_por_conformar", nombre: "Órdenes por conformar" },
  { clave: "ordenes_del_mes", nombre: "Órdenes del mes" },
  { clave: "carga_por_mecanico", nombre: "Carga por mecánico" },
  { clave: "disponibilidad", nombre: "Disponibilidad" },
  { clave: "mttr", nombre: "MTTR" },
  { clave: "mtbf", nombre: "MTBF" },
  { clave: "horas_perdidas", nombre: "Horas perdidas" },
  { clave: "unidades_con_mas_fallas", nombre: "Unidades con más fallas" },
  { clave: "correctivo_vs_preventivo", nombre: "Correctivo vs. preventivo" },
  { clave: "cumplimiento_mp", nombre: "Cumplimiento MP1-MP3" },
  { clave: "checklists_hechos_hoy", nombre: "Checklists hechos hoy" },
  { clave: "checklists_sin_hoy", nombre: "Unidades sin checklist hoy" },
  { clave: "unidad_no_apta_estado", nombre: "Estado de unidad no apta" },
  { clave: "unidad_no_apta_motivo", nombre: "Motivo de unidad no apta" },
  { clave: "salidas_por_autorizar", nombre: "Salidas por autorizar" },
  { clave: "ordenes_de_checklist", nombre: "Órdenes originadas en checklist" },
  { clave: "checklists_sin_visto_bueno", nombre: "Checklists de líderes sin visto bueno" },
  { clave: "fatiga_no_conducen", nombre: "Quién no conduce hoy por fatiga" },
  { clave: "fatiga_sin_revision", nombre: "Fatigas sin revisar" },
] as const;
export type ClaveCifraCentro = (typeof CIFRAS_CENTRO_CONFIG)[number]["clave"];
export type AreaCifraCentro = "mecanica" | "ssoma";
export const leerConfig = () => leer<ConfigMantenimiento>("/config");
/** Se manda solo lo que cambia; devuelve cómo quedó. Solo el admin. */
export const guardarConfig = (cambios: Partial<ConfigMantenimiento>) =>
  escribir<ConfigMantenimiento>("PUT", "/config", cambios);

interface MovimientoComun {
  /** Cuándo pasó (ISO). */
  en: string;
  unidad: string | null;
}
export interface MovimientoDeOrden extends MovimientoComun {
  tipo: "orden_creada" | "orden_iniciada" | "orden_cerrada";
  orden_id: number;
  titulo: string;
  estado: "abierta" | "en_progreso" | "completada" | "cancelada";
  detiene: boolean;
  sin_mecanico: boolean;
  desde_checklist: boolean;
  unidad_hoy: EstadoDeUnidad | null;
}
export type Movimiento =
  | (MovimientoComun & {
      tipo: "checklist";
      checklist_id: number;
      resultado: "bien" | "observado" | "no_apta";
      fallas: string | null;
      por_autorizar: boolean;
      orden: { id: number; nueva: boolean } | null;
    })
  | (MovimientoComun & {
      tipo: "salida";
      checklist_id: number;
      autorizada: boolean;
      fallas: string | null;
    })
  | MovimientoDeOrden;
export const actividadDelTurno = () =>
  leer<{ movimientos: Movimiento[] }>("/actividad").then((d) => d.movimientos);

// ── Checklists (datos del módulo Checklists) ────────────────────────────
async function leerChecklists<T>(ruta: string): Promise<T> {
  const res = await apiFetch(`/api/erp/checklists${ruta}`);
  if (!res.ok) throw new Error(await mensajeDeError(res));
  return (await res.json()) as T;
}
export const listarRegistros = (consulta: string) =>
  leerChecklists<{
    data: RegistroDeChecklist[];
    pagination: { nextCursor: number | null; hasMore: boolean };
  }>(consulta).then((r) => ({
    filas: r.data,
    siguiente: r.pagination.hasMore ? r.pagination.nextCursor : null,
  }));
export const registrosDeHoy = () => leerChecklists<ChecklistsDeHoy>("/hoy");
export const opcionesDeRegistros = () => leerChecklists<OpcionesDeRegistros>("/filtros");
export const leerRegistro = (id: number) => leerChecklists<DetalleDeChecklist>(`/${id}`);
/** Hasta 200 formatos, el tope por página del servidor. */
export const listarFormatos = () =>
  leerChecklists<{ data: FilaDeFormato[]; pagination: { total: number } }>(
    "/plantillas?pageSize=200"
  ).then((r) => ({ filas: r.data, total: r.pagination.total }));

// ── Órdenes de trabajo (datos del módulo Órdenes de trabajo) ────────────
async function pedirOrdenes<T>(ruta: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(`/api/erp/ordenes_trabajo${ruta}`, init);
  if (!res.ok) throw new Error(await mensajeDeError(res));
  return (await res.json()) as T;
}
export const listarOrdenes = (consulta: string) =>
  pedirOrdenes<{ data: FilaDeOrden[]; pagination: { total: number; totalPages: number } }>(
    consulta
  ).then((r) => ({
    filas: r.data,
    total: r.pagination.total,
    paginas: Math.max(1, r.pagination.totalPages),
  }));
export const cifrasDeOrdenes = () => pedirOrdenes<CifrasDeOrdenes>("/resumen");
export const leerOrden = (id: number) => pedirOrdenes<DetalleDeOrdenEnOficina>(`/${id}`);
export const listarMecanicos = () => pedirOrdenes<MecanicoConCarga[]>("/mecanicos");
/** Para lo que no se encola: sin red lo dice en palabras. */
async function conSenal<T>(accion: string, pedir: () => Promise<T>): Promise<T> {
  try {
    return await pedir();
  } catch (e) {
    if (e instanceof TypeError) {
      throw new Error(`Sin conexión: ${accion} necesita señal.`, { cause: e });
    }
    throw e;
  }
}
/** Solo con señal: asignar no queda en la cola del equipo. */
export const asignarMecanico = (id: number, asignadoA: string | null) =>
  conSenal("asignar un mecánico", () =>
    pedirOrdenes<{ asignado_a: string | null }>(`/${id}/asignado`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ asignado_a: asignadoA }),
    })
  );
/** Mandar la orden a un taller externo (se saca al mecánico). Solo con señal. */
export const enviarATallerExterno = (id: number, taller: string) =>
  conSenal("enviar la orden a un taller", () =>
    pedirOrdenes<{ taller_externo: string | null }>(`/${id}/asignado`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taller_externo: taller }),
    })
  );
/** Solo con señal: iniciar, completar y cancelar no quedan en la cola del equipo. Al cerrar, dice qué pasó con los
 *  repuestos de la orden. */
export async function cambiarEstadoDeOrden(
  id: number,
  estado: "en_progreso" | "completada" | "cancelada",
  observaciones_cierre?: string
) {
  const r = await conSenal("cambiar el estado de la orden", () =>
    pedirOrdenes<{ id: number; repuestos?: ResumenDeRepuestos | null }>(`/${id}/estado`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ estado, observaciones_cierre }),
    })
  );
  return { repuestos: r.repuestos ?? null };
}
/** Los repuestos de una orden, con señal. */
export const repuestosDeOrden = (id: number) =>
  conSenal("ver los repuestos", () => pedirOrdenes<RepuestosDeLaOrden>(`/${id}/repuestos`));
export const buscarEnElCatalogo = (q: string) =>
  conSenal("buscar el repuesto", () =>
    pedirOrdenes<ResultadoDelCatalogo>(`/repuestos/catalogo?q=${encodeURIComponent(q)}`)
  );
/** Solo con señal: anotar un repuesto no queda en la cola del equipo. */
export const anotarRepuestoDeOrden = (id: number, cuerpo: unknown) =>
  conSenal("anotar el repuesto", () =>
    pedirOrdenes<LineaDeRepuesto>(`/${id}/repuestos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    })
  );
export const quitarRepuestoDeOrden = (id: number, lineaId: number) =>
  conSenal("quitar el repuesto", () =>
    pedirOrdenes<{ ok: true }>(`/${id}/repuestos/${lineaId}`, { method: "DELETE" })
  );
/** Horas de taller y servicios externos de una orden (M14), con señal. */
export const costosDeOrden = (id: number) =>
  conSenal("ver las horas y servicios", () => pedirOrdenes<CostosDeLaOrden>(`/${id}/costos`));
/** Solo con señal: anotar horas o un servicio no queda en la cola del equipo. */
export const anotarCostoDeOrden = (
  id: number,
  tipo: "horas" | "servicios",
  cuerpo: Record<string, unknown>
) =>
  conSenal(tipo === "horas" ? "anotar las horas" : "anotar el servicio", () =>
    pedirOrdenes<{ id: number }>(`/${id}/${tipo}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    })
  );
export const quitarCostoDeOrden = (id: number, tipo: "horas" | "servicios", lineaId: number) =>
  conSenal(tipo === "horas" ? "quitar las horas" : "quitar el servicio", () =>
    pedirOrdenes<{ ok: true }>(`/${id}/${tipo}/${lineaId}`, { method: "DELETE" })
  );
export const darConformidad = (id: number) =>
  conSenal("dar la conformidad", () =>
    pedirOrdenes<{ id: number }>(`/${id}/conformidad`, { method: "PATCH" })
  );
/** Cuántas personas tienen la casilla (solo lo puede preguntar el administrador). */
export const quienesDanConformidad = () =>
  pedirOrdenes<{ total: number }>("/conformidad/personas").then((r) => r.total);
/** El estado del IPERC vinculado (datos del módulo IPERC); null si no se pudo leer. */
export async function estadoDelIperc(id: number): Promise<string | null> {
  try {
    const res = await apiFetch(`/api/erp/iperc/${id}`);
    return res.ok ? ((await res.json()).estado ?? null) : null;
  } catch {
    return null;
  }
}

/** Preventivo (M9): se lee con señal. */
/** El buscador del catálogo de Almacén para armar el kit de un plan. */
export const buscarRepuestoDelKit = (q: string) =>
  conSenal("buscar el repuesto", () =>
    leer<ResultadoDelCatalogo>(`/planes/catalogo?q=${encodeURIComponent(q)}`)
  );
export const listarPlanes = () => conSenal("ver los planes", () => leer<ListaDePlanes>("/planes"));
export const resumenPreventivo = () =>
  conSenal("ver los planes", () => leer<ResumenPreventivo>("/preventivo"));
/** El calendario de un rango de días («AAAA-MM-DD»): lo programado y lo que falta programar. */
export const calendarioPreventivo = (desde: string, hasta: string) =>
  conSenal("ver el calendario", () =>
    leer<CalendarioPreventivo>(`/preventivo/calendario?desde=${desde}&hasta=${hasta}`)
  );
/** Solo con señal: programar crea una orden de trabajo y no queda en la cola del equipo. */
export const programarServicio = (cuerpo: unknown) =>
  conSenal("programar el servicio", () =>
    escribir<ServicioProgramado>("POST", "/preventivo/programaciones", cuerpo)
  );
/** Solo con señal: un servicio anotado no queda en la cola del equipo. */
export const registrarServicio = (cuerpo: unknown) =>
  conSenal("registrar el servicio", () =>
    escribir<{ id: number }>("POST", "/preventivo/servicios", cuerpo)
  );
export const serviciosDeEquipo = (equipoId: number) =>
  conSenal("ver el historial", () =>
    leer<{ servicios: ServicioRegistrado[] }>(`/preventivo/equipos/${equipoId}/servicios`)
  );
export const lecturasDeEquipo = (equipoId: number) =>
  conSenal("ver las lecturas", () =>
    leer<{ lecturas: LecturaDelEquipo[] }>(`/preventivo/equipos/${equipoId}/lecturas`)
  );
/** Solo con señal: la lectura no queda en la cola del equipo. */
export const anotarLectura = (equipoId: number, cuerpo: unknown) =>
  conSenal("anotar la lectura", () =>
    escribir<{ id: number }>("POST", `/preventivo/equipos/${equipoId}/lecturas`, cuerpo)
  );
export const anularLectura = (equipoId: number, lecturaId: number, motivo: string) =>
  conSenal("anular la lectura", () =>
    escribir<{ id: number }>(
      "PATCH",
      `/preventivo/equipos/${equipoId}/lecturas/${lecturaId}/anular`,
      { motivo }
    )
  );
/** Anula el servicio y la lectura que dejó. Solo con señal. */
export const anularServicio = (id: number, motivo: string) =>
  conSenal("anular el servicio", () =>
    escribir<{ id: number }>("PATCH", `/preventivo/servicios/${id}/anular`, { motivo })
  );
/** Solo con señal: los planes no quedan en la cola del equipo. */
export const crearPlan = (cuerpo: CuerpoDelPlan) =>
  conSenal("guardar el plan", () => escribir<PlanPreventivo>("POST", "/planes", cuerpo));
export const actualizarPlan = (id: number, cuerpo: CuerpoDelPlan & { version: number }) =>
  conSenal("guardar el plan", () => escribir<PlanPreventivo>("PUT", `/planes/${id}`, cuerpo));
export const quitarPlan = (id: number) =>
  conSenal("quitar el plan", () => escribir<{ ok: true }>("DELETE", `/planes/${id}`));

// ── Unidades y líderes (#740) ─────────────────────────────────────────────

export interface UnidadDelReparto {
  id: number;
  placa_codigo: string;
  tipo: string;
  marca: string | null;
  modelo: string | null;
  conductor: string | null;
  area: string | null;
  /** El líder a cargo; null = sin líder. */
  lider_id: string | null;
  /** Otros líderes que también la alcanzan, por el área entera. */
  por_area: { id: string; nombre: string }[];
  /** Si la tiene un líder temporal: cuándo y a quién vuelve; o que no se pudo devolver. */
  regreso: RegresoDeUnidad | null;
}
export interface RegresoDeUnidad {
  traspaso_id: number;
  /** Último día con el líder temporal (YYYY-MM-DD). */
  hasta: string;
  estado: "pendiente" | "no_devuelto";
  /** El líder al que vuelve (o al que debía volver). */
  a_nombre: string | null;
}
export interface LiderDelReparto {
  id: string;
  nombre: string;
  unidades: number;
}
export interface RepartoDeUnidades {
  lideres: LiderDelReparto[];
  unidades: UnidadDelReparto[];
  /** Motivos usados antes, del más reciente al más viejo. */
  motivos: string[];
}
export interface TraspasoRegistrado {
  id: number;
  equipo_id: number;
  placa_codigo: string;
  de_nombre: string | null;
  a_nombre: string | null;
  motivo: string;
  cambiado_por_nombre: string | null;
  cambiado_en: string;
  /** Solo en los traspasos temporales. */
  hasta: string | null;
  regreso_estado: "pendiente" | "devuelto" | "cancelado" | "no_devuelto" | null;
}
export interface ResultadoDeTraspaso {
  movidas: number[];
  sinCambio: number[];
  /** Unidades que no tenían líder: no hay a quién volver, así que el traspaso quedó definitivo. */
  sinRegreso: number[];
}

export const repartoDeUnidades = () => leer<RepartoDeUnidades>("/lideres/unidades");
export const historialDeTraspasos = (limite = 20) =>
  leer<TraspasoRegistrado[]>(`/lideres/traspasos?limite=${limite}`);
export const traspasarUnidades = (
  unidades: number[],
  aLiderId: string | null,
  motivo: string,
  hasta: string | null = null
) =>
  escribir<ResultadoDeTraspaso>("POST", "/lideres/traspasos", {
    unidades,
    a_leader_id: aLiderId,
    motivo,
    hasta,
  });
export const traspasarEquipo = (
  deLiderId: string,
  aLiderId: string,
  motivo: string,
  hasta: string | null = null
) =>
  escribir<ResultadoDeTraspaso>("POST", "/lideres/traspasos/equipo", {
    de_leader_id: deLiderId,
    a_leader_id: aLiderId,
    motivo,
    hasta,
  });
export const cancelarRegreso = (traspasoId: number) =>
  escribir<{ ok: true }>("POST", `/lideres/traspasos/${traspasoId}/cancelar-regreso`, {});

// ── Fatiga (datos del módulo Fatiga) ────────────────────────────────────
export const listarFatigas = async (consulta: string) => {
  const res = await apiFetch(`/api/erp/fatiga${consulta}`);
  if (!res.ok) throw new Error(await mensajeDeError(res));
  const r = (await res.json()) as {
    data: RegistroDeFatiga[];
    pagination: { nextCursor: number | null; hasMore: boolean };
  };
  return { filas: r.data, siguiente: r.pagination.hasMore ? r.pagination.nextCursor : null };
};
export const personasDeFatiga = async () => {
  const res = await apiFetch("/api/erp/fatiga/personas");
  if (!res.ok) throw new Error(await mensajeDeError(res));
  return (await res.json()) as { id: string; nombre: string }[];
};
/** Todas las de un día (hasta 100), para las alertas de arriba. */
export const fatigasDelDia = (desde: string, hasta: string = desde) =>
  listarFatigas(`?pageSize=100&desde=${desde}&hasta=${hasta}`).then((r) => r.filas);
export const leerFatiga = async (id: number) => {
  const res = await apiFetch(`/api/erp/fatiga/${id}`);
  if (!res.ok) throw new Error(await mensajeDeError(res));
  return (await res.json()) as RegistroDeFatiga;
};

/** Baja un PDF de la fatiga (el de un test o el resumen de un rango) como archivo. */
export async function bajarPdf(ruta: string, nombre: string) {
  const res = await apiFetch(ruta);
  if (!res.ok) throw new Error(await mensajeDeError(res));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}
export const descargarFatigaPdf = (id: number) =>
  bajarPdf(`/api/erp/fatiga/${id}/pdf`, `fatiga-${id}.pdf`);
export const descargarResumenDeFatigaPdf = (desde: string, hasta: string) =>
  bajarPdf(
    `/api/erp/fatiga/resumen/pdf?desde=${desde}&hasta=${hasta}`,
    `fatiga-${desde}-${hasta}.pdf`
  );

// ── Checklists: resúmenes en PDF (#755) ────────────────────────────────
export const descargarChecklistPdf = (id: number) =>
  bajarPdf(`/api/erp/checklists/${id}/pdf`, `checklist-${id}.pdf`);
export const descargarResumenDeChecklistsPdf = (desde: string, hasta: string) =>
  bajarPdf(
    `/api/erp/checklists/resumen/pdf?desde=${desde}&hasta=${hasta}`,
    `checklists-${desde}-${hasta}.pdf`
  );

// ── IPERC: resúmenes en PDF (#756) ─────────────────────────────────────
/** Dónde está el PDF de un IPERC en el servidor (la vista previa lo pide aquí). */
export const rutaDelPdfDeIperc = (id: number) => `/api/erp/iperc/${id}/pdf`;
export const descargarIpercPdf = (id: number) =>
  bajarPdf(`/api/erp/iperc/${id}/pdf`, `iperc-${id}.pdf`);
export const descargarResumenDeIpercsPdf = (
  desde: string,
  hasta: string,
  tipo: "continuo" | "especifico"
) =>
  bajarPdf(
    `/api/erp/iperc/resumen/pdf?desde=${desde}&hasta=${hasta}&tipo=${tipo}`,
    `iperc-${tipo === "especifico" ? "especifico-" : ""}${desde}-${hasta}.pdf`
  );
