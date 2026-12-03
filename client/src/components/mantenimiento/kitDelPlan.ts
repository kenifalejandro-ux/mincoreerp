// client/src/components/mantenimiento/kitDelPlan.ts
//
// El kit de repuestos de cada nivel del plan (M10), sin React: las líneas del formulario, qué las hace inválidas, qué
// se envía y cómo se ve el stock. Los límites son espejo de mantenimientoPlanes.schema.ts; el servidor es la barrera
// real. Un servicio lleva el kit de todos los niveles hasta el suyo, igual que sus tareas (así lo cuenta el servidor).
import type { ItemDelKit, Nivel, NivelDelPlan, PlanPreventivo } from "./planesPreventivo";
import type { ItemDelCatalogo } from "./repuestosDeOrden";

export const MAX_REPUESTOS_DEL_KIT = 40;
export const MAX_CANTIDAD_DEL_KIT = 100_000;

/** Una línea del kit en el formulario. La cantidad se escribe como texto; el nombre y el stock son solo para mirar. */
export interface LineaDeKit {
  codigo: string;
  cantidad: string;
  /** null: no se conoce (el repuesto ya no está en el catálogo). */
  nombre: string | null;
  stock: number | null;
}

export const lineasDelKit = (nivel?: NivelDelPlan): LineaDeKit[] =>
  (nivel?.kit ?? []).map((i) => ({
    codigo: i.codigo,
    cantidad: String(i.cantidad),
    nombre: i.repuesto?.nombre ?? null,
    stock: i.repuesto?.stock ?? null,
  }));

/** Agrega un repuesto del catálogo con cantidad 1; si ya está en el kit, no lo repite. */
export function agregarAlKit(lineas: LineaDeKit[], item: ItemDelCatalogo): LineaDeKit[] {
  if (lineas.some((l) => l.codigo === item.codigo)) return lineas;
  return [
    ...lineas,
    { codigo: item.codigo, cantidad: "1", nombre: item.nombre, stock: item.stock },
  ];
}

/** El primer problema del kit de un nivel, o null. */
export function problemaDelKit(lineas: LineaDeKit[], nivel: Nivel): string | null {
  if (lineas.length > MAX_REPUESTOS_DEL_KIT) {
    return `El kit del MP${nivel} admite hasta ${MAX_REPUESTOS_DEL_KIT} repuestos.`;
  }
  for (const l of lineas) {
    const n = /^\d+$/.test(l.cantidad.trim()) ? Number(l.cantidad.trim()) : NaN;
    if (!(n >= 1 && n <= MAX_CANTIDAD_DEL_KIT)) {
      return `La cantidad de ${l.codigo} en el MP${nivel} es un número entero de 1 a ${MAX_CANTIDAD_DEL_KIT}.`;
    }
  }
  return null;
}

/** Lo que se envía de un kit: solo código y cantidad (el servidor no acepta el resto). */
export const cuerpoDelKit = (lineas: LineaDeKit[]) =>
  lineas.map((l) => ({ codigo: l.codigo, cantidad: Number(l.cantidad.trim()) }));

/** Lo que lleva el servicio de ese nivel: el kit de los niveles 1 hasta el suyo, sumando los repetidos. */
export function kitDelServicio(plan: Pick<PlanPreventivo, "niveles">, nivel: Nivel): ItemDelKit[] {
  const total = new Map<string, ItemDelKit>();
  for (const n of [1, 2, 3] as Nivel[]) {
    if (n > nivel) continue;
    for (const i of plan.niveles[`${n}`]?.kit ?? []) {
      const antes = total.get(i.codigo);
      total.set(i.codigo, antes ? { ...antes, cantidad: antes.cantidad + i.cantidad } : { ...i });
    }
  }
  return [...total.values()];
}

/** Cómo se ve un repuesto del kit frente al stock de hoy. `falta`: no alcanza (o no se puede saber en el catálogo). */
export function estadoDelItem(i: ItemDelKit, conAlmacen: boolean) {
  if (!conAlmacen) return { texto: "Sin Almacén: no se revisa el stock", falta: false };
  if (!i.repuesto) return { texto: "Ya no está en el catálogo", falta: true };
  const hay = i.repuesto.stock;
  return hay >= i.cantidad
    ? { texto: `Hay ${hay}`, falta: false }
    : { texto: `Hay ${hay}, se necesitan ${i.cantidad}`, falta: true };
}
