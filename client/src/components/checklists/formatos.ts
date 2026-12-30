// client/src/components/checklists/formatos.ts
//
// Los formatos de checklist y sus versiones, sin React: tipos, las llamadas y cómo se arma lo que se guarda.
import { apiFetch } from "../../services/apiClient";
import { PERFILES_DE_TAREA, perfilDeTarea } from "../iperc/quienLaHace";

export interface Plantilla {
  id: number;
  nombre: string;
  tipo_equipo: string | null;
  /** El área de Mantenimiento a la que sirve el formato (#770); null o ausente: no está ligado a un área. */
  area_id?: number | null;
  /** Los perfiles que lo llenan (#833) y cuándo cambiaron; vacío o ausente: todos. */
  perfiles?: string[];
  perfiles_en?: string | null;
  creado_en: string;
  /** Pueden faltar en una respuesta guardada sin señal antes de que existieran las versiones. */
  version?: number;
  activa?: boolean;
}

export interface PlantillaConItems extends Plantilla {
  items: { id: number; descripcion: string; orden: number; critica?: boolean }[];
}

export interface ItemDeFormato {
  descripcion: string;
  critica: boolean;
}

export interface VersionDeFormato {
  version: number;
  nombre: string;
  tipo_equipo: string | null;
  items: ItemDeFormato[];
  cambio: string | null;
  creado_en: string;
  creado_por_nombre: string | null;
}

export interface FormularioDeFormato {
  nombre: string;
  tipo_equipo: string;
  cambio: string;
  /** Solo al crear: después se cambian con «Asignar formato», sin hacer una versión nueva. */
  perfiles: string[];
  items: ItemDeFormato[];
}

export const FORMULARIO_VACIO: FormularioDeFormato = {
  nombre: "",
  tipo_equipo: "",
  cambio: "",
  perfiles: [],
  items: [{ descripcion: "", critica: false }],
};

export function formularioDe(p: PlantillaConItems): FormularioDeFormato {
  return {
    nombre: p.nombre,
    tipo_equipo: p.tipo_equipo ?? "",
    cambio: "",
    perfiles: p.perfiles ?? [],
    items: p.items.map((i) => ({ descripcion: i.descripcion, critica: i.critica ?? false })),
  };
}

/** Lo que se manda: sin las preguntas en blanco. `versionBase` null es un formato nuevo. */
export function cuerpoDelFormato(f: FormularioDeFormato, versionBase: number | null) {
  const items = f.items
    .map((i) => ({ descripcion: i.descripcion.trim(), critica: i.critica }))
    .filter((i) => i.descripcion)
    .map((i, orden) => ({ ...i, orden }));
  const base = { nombre: f.nombre.trim(), tipo_equipo: f.tipo_equipo.trim() || undefined, items };
  return versionBase === null
    ? { ...base, perfiles: f.perfiles }
    : { ...base, version_base: versionBase, cambio: f.cambio.trim() };
}

/** Por qué no se puede guardar todavía, o null. */
export function problemaDelFormato(f: FormularioDeFormato, esEdicion: boolean): string | null {
  if (!f.nombre.trim()) return "Escribe el nombre del formato.";
  if (!f.items.some((i) => i.descripcion.trim())) return "La plantilla necesita al menos un ítem.";
  if (esEdicion && f.cambio.trim().length < 3) return "Escribe qué cambió (al menos 3 letras).";
  return null;
}

/** Los formatos que se ofrecen para llenar: los desactivados no. */
export const formatosParaLlenar = (lista: Plantilla[]) => lista.filter((p) => p.activa !== false);

/** Los formatos que le tocan a esta persona (#833): los de su perfil y los de todos. A quien no llena en campo (oficina)
 *  no se le quita ninguno. Se filtra aquí, con la lista completa, para que sirva también sin señal y cuando dos
 *  personas usan el mismo teléfono. */
export function formatosDelPerfil(lista: Plantilla[], rol: string | undefined): Plantilla[] {
  const perfil = perfilDeTarea(rol);
  if (!PERFILES_DE_TAREA.some((p) => p.id === perfil)) return lista;
  return lista.filter((f) => !f.perfiles?.length || f.perfiles.includes(perfil!));
}

/** Lo que cambia la lista de formatos: las pantallas lo escuchan en vivo (ver useEnVivo). */
export const EVENTOS_DE_FORMATOS = [
  "checklists.plantilla_creada",
  "checklists.plantilla_actualizada",
  "checklists.plantilla_eliminada",
] as const;

const RUTA = "/api/erp/checklists/plantillas";

async function mensaje(res: Response, porDefecto: string) {
  const data = await res.json().catch(() => ({}));
  return data.errors?.[0]?.message || data.message || data.error || porDefecto;
}

async function pedir(ruta: string, porDefecto: string, metodo = "GET", cuerpo?: unknown) {
  const res = await apiFetch(`${RUTA}${ruta}`, {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  if (!res.ok) throw new Error(await mensaje(res, porDefecto));
  return res.json();
}

export const leerFormato = (id: number): Promise<PlantillaConItems> =>
  pedir(`/${id}`, "No se pudo abrir el formato.");
export const guardarFormato = (f: FormularioDeFormato, editando: PlantillaConItems | null) =>
  editando
    ? pedir(
        `/${editando.id}`,
        "No se pudo guardar el formato.",
        "PUT",
        cuerpoDelFormato(f, editando.version ?? 1)
      )
    : pedir("", "Error al crear la plantilla.", "POST", cuerpoDelFormato(f, null));
export const leerVersiones = (id: number): Promise<VersionDeFormato[]> =>
  pedir(`/${id}/versiones`, "No se pudieron leer las versiones.");
export const volverAVersion = (id: number, version: number, versionBase: number) =>
  pedir(`/${id}/versiones/${version}/restaurar`, "No se pudo volver a esa versión.", "POST", {
    version_base: versionBase,
  });
export const activarFormato = (id: number, activa: boolean) =>
  pedir(`/${id}/estado`, "No se pudo cambiar el estado.", "PATCH", { activa });
export const eliminarFormato = (id: number) =>
  pedir(`/${id}`, "No se pudo eliminar el formato.", "DELETE");

/** Las áreas de Mantenimiento y el área de cada unidad (vacío sin ese módulo). */
export interface AreasDeChecklist {
  areas: { id: number; nombre: string }[];
  unidades: { equipo_id: number; area_id: number }[];
}
export const SIN_AREAS: AreasDeChecklist = { areas: [], unidades: [] };

export async function leerAreas(): Promise<AreasDeChecklist> {
  const res = await apiFetch("/api/erp/checklists/areas");
  if (!res.ok) throw new Error(await mensaje(res, "No se pudieron leer las áreas."));
  const c = await res.json();
  return {
    areas: Array.isArray(c.areas) ? c.areas : [],
    unidades: Array.isArray(c.unidades) ? c.unidades : [],
  };
}
/** Liga el formato a un área (o lo deja sin área con null). */
export const asignarAreaAFormato = (id: number, areaId: number | null) =>
  pedir(`/${id}/area`, "No se pudo guardar el área del formato.", "PATCH", { area_id: areaId });

/** El área de la unidad, o null si no tiene (o no se sabe). */
export function areaDeLaUnidad(areas: AreasDeChecklist, equipoId: number | null): number | null {
  if (equipoId === null) return null;
  return areas.unidades.find((u) => u.equipo_id === equipoId)?.area_id ?? null;
}

/** El formato que corresponde a un área: el de ese área y activo (si hay varios, el más antiguo). Ninguno: null, y
 *  quien llena elige el formato a mano. No hay respaldo por tipo de unidad (decisión de #770). */
export function formatoParaArea(formatos: Plantilla[], areaId: number | null): Plantilla | null {
  if (areaId === null) return null;
  return (
    formatosParaLlenar(formatos)
      .filter((f) => f.area_id === areaId)
      .sort((a, b) => a.id - b.id)[0] ?? null
  );
}

/** ¿Hay formatos ligados a un área? Solo entonces «llenar» pide el área de la unidad: sin ninguno, nada cambia. */
export const hayFormatosPorArea = (formatos: Plantilla[], areas: AreasDeChecklist) =>
  areas.areas.length > 0 && formatosParaLlenar(formatos).some((f) => f.area_id != null);
