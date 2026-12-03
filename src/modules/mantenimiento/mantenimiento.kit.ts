/** src/modules/mantenimiento/mantenimiento.kit.ts
 *
 * El kit de repuestos de cada nivel del plan (M10): qué lleva un servicio, con el nombre, el stock y el precio de HOY
 * del catálogo de Almacén, y qué le falta a un servicio próximo. Almacén es opcional (`opcionales` en registry.ts):
 *  - sin Almacén no se lee ningún catálogo, el kit guardado se conserva y no hay alerta;
 *  - con Almacén pero con la regla «alerta_repuestos» apagada, el kit se ve y no se alerta;
 *  - un servicio sin kit no puede faltar nada.
 * Un servicio lleva el kit de todos los niveles hasta el suyo (el MP2 incluye lo del MP1, igual que sus tareas), y se
 * compara contra el stock de hoy sin descontar otros servicios de la misma semana. Un código que ya no está en el
 * catálogo cuenta como faltante: el servicio lo pide y no hay de dónde sacarlo. Corre dentro de `withTenant`. */
import type { PoolClient } from "pg";

import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";
import { repuestosPorCodigo, type RepuestoDelCatalogo } from "../repuestos/repuestos.catalogo";
import { planDeCadaEquipo } from "./mantenimiento.preventivo";
import {
  listarPlanes,
  type ItemDelKit,
  type NivelDelPlan,
  type Plan,
} from "./mantenimiento.planes";
import { MantenimientoService } from "./mantenimiento.service";

const service = new MantenimientoService();
const NIVELES = ["1", "2", "3"] as const;

/** El repuesto tal como está hoy en el catálogo, o null si ya no está (o la empresa no tiene Almacén). */
export type RepuestoVisto = Pick<RepuestoDelCatalogo, "id" | "nombre" | "stock" | "precio">;
export type ItemDelKitVisto = ItemDelKit & { repuesto: RepuestoVisto | null };
export type NivelConKit = Omit<NivelDelPlan, "kit"> & { kit?: ItemDelKitVisto[] };
export type PlanConKit = Omit<Plan, "niveles"> & {
  niveles: Partial<Record<"1" | "2" | "3", NivelConKit>>;
};

export interface Faltante {
  codigo: string;
  /** null: el repuesto ya no está en el catálogo. */
  nombre: string | null;
  necesita: number;
  /** null: el repuesto ya no está en el catálogo. */
  hay: number | null;
}

/** Lo que lleva un servicio de ese nivel: el kit de los niveles 1 hasta `nivel`, sumando los repuestos repetidos. */
export function kitDelServicio(niveles: Plan["niveles"], nivel: number): Map<string, number> {
  const total = new Map<string, number>();
  for (const n of NIVELES) {
    if (Number(n) > nivel) continue;
    for (const i of niveles[n]?.kit ?? [])
      total.set(i.codigo, (total.get(i.codigo) ?? 0) + i.cantidad);
  }
  return total;
}

/** Lo que no alcanza del kit con el catálogo de hoy. */
export function faltantesDelKit(
  kit: Map<string, number>,
  catalogo: Map<string, RepuestoDelCatalogo>
): Faltante[] {
  const faltan: Faltante[] = [];
  for (const [codigo, necesita] of kit) {
    const r = catalogo.get(codigo);
    if (r && r.stock >= necesita) continue;
    faltan.push({ codigo, nombre: r?.nombre ?? null, necesita, hay: r ? r.stock : null });
  }
  return faltan;
}

const codigosDe = (planes: Pick<Plan, "niveles">[]) =>
  planes.flatMap((p) => NIVELES.flatMap((n) => (p.niveles[n]?.kit ?? []).map((i) => i.codigo)));

/** Los planes con cada repuesto del kit visto en el catálogo de hoy. Sin Almacén los repuestos vienen en null. */
export async function conKitVisto(
  client: PoolClient,
  tenantId: string,
  planes: Plan[]
): Promise<PlanConKit[]> {
  const catalogo = await repuestosPorCodigo(client, tenantId, codigosDe(planes));
  return planes.map((p) => {
    const niveles: PlanConKit["niveles"] = {};
    for (const n of NIVELES) {
      const nivel = p.niveles[n];
      if (!nivel) continue;
      niveles[n] = nivel.kit
        ? {
            ...nivel,
            kit: nivel.kit.map((i) => {
              const r = catalogo.get(i.codigo);
              return {
                ...i,
                repuesto: r
                  ? { id: r.id, nombre: r.nombre, stock: r.stock, precio: r.precio }
                  : null,
              };
            }),
          }
        : { tareas: nivel.tareas, repuestos: nivel.repuestos };
    }
    return { ...p, niveles };
  });
}

/** Revisa los servicios del calendario contra el stock. Solo con Almacén y con la regla encendida; si no, no revisa
 *  nada y lo dice (`revisados: false`) para que la pantalla no afirme que todo está completo. */
export async function revisarRepuestos(
  client: PoolClient,
  tenantId: string,
  servicios: { equipo_id: number; nivel: number }[]
): Promise<{
  con_almacen: boolean;
  revisados: boolean;
  faltan: (equipoId: number, nivel: number) => Faltante[];
}> {
  const sinFaltas = () => [] as Faltante[];
  const conAlmacen = await empresaTieneModulo(client, tenantId, "repuestos");
  if (!conAlmacen) return { con_almacen: false, revisados: false, faltan: sinFaltas };
  const { alerta_repuestos } = await service.obtenerConfig(client, tenantId);
  if (!alerta_repuestos || servicios.length === 0) {
    return { con_almacen: true, revisados: alerta_repuestos, faltan: sinFaltas };
  }
  const planDelEquipo = await planDeCadaEquipo(client, tenantId);
  const planes = new Map((await listarPlanes(client, tenantId)).planes.map((p) => [p.id, p]));
  const kits = new Map<string, Map<string, number>>();
  const kitDe = (equipoId: number, nivel: number) => {
    const plan = planes.get(planDelEquipo.get(equipoId) ?? -1);
    if (!plan) return null;
    const clave = `${plan.id}:${nivel}`;
    if (!kits.has(clave)) kits.set(clave, kitDelServicio(plan.niveles, nivel));
    return kits.get(clave)!;
  };
  const todos = new Set<string>();
  for (const s of servicios)
    for (const codigo of kitDe(s.equipo_id, s.nivel)?.keys() ?? []) todos.add(codigo);
  const catalogo = await repuestosPorCodigo(client, tenantId, [...todos]);
  return {
    con_almacen: true,
    revisados: true,
    faltan: (equipoId, nivel) => {
      const kit = kitDe(equipoId, nivel);
      return kit ? faltantesDelKit(kit, catalogo) : [];
    },
  };
}
