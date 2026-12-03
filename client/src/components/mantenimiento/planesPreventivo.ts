// client/src/components/mantenimiento/planesPreventivo.ts
//
// Los planes de preventivo tal como los pinta la pantalla: tipos, textos y cuentas. Sin React. El próximo
// servicio y su estado los calcula el servidor; aquí solo se escriben.
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export type Nivel = 1 | 2 | 3;
export type Medida = "horometro" | "odometro";
export type EstadoPreventivo = "vencido" | "proximo" | "al_dia" | "sin_datos";

/** Un repuesto del catálogo de Almacén que lleva el servicio, visto con el catálogo de hoy. `repuesto` es null si ya
 *  no está en el catálogo o la empresa no tiene Almacén. */
export interface ItemDelKit {
  codigo: string;
  cantidad: number;
  repuesto: { id: number; nombre: string; stock: number; precio: number } | null;
}

export interface NivelDelPlan {
  tareas: string[];
  /** Texto sugerido, sin vínculo con Almacén. */
  repuestos: string[];
  /** El kit del catálogo; ausente = sin kit. */
  kit?: ItemDelKit[];
}

export interface PlanPreventivo {
  id: number;
  tipo_equipo: string;
  medida: Medida;
  intervalo: number;
  aviso_antes: number;
  ciclo: Nivel[];
  niveles: Partial<Record<`${Nivel}`, NivelDelPlan>>;
  version: number;
  equipos: number;
}

export interface ListaDePlanes {
  planes: PlanPreventivo[];
  tiposSinPlan: { tipo: string; equipos: number }[];
  /** La empresa tiene Almacén: el kit se arma del catálogo. */
  con_almacen: boolean;
}

export interface EquipoConPlan {
  equipo_id: number;
  placa_codigo: string;
  tipo: string;
  plan_id: number;
  /** En qué cuenta su plan. */
  medida: Medida;
  medidor_del_equipo: Medida;
  lectura: number;
  propiedad: "propia" | "alquilada";
  estado: EstadoPreventivo;
  motivo: "medidor_distinto" | "sin_servicio" | null;
  /** El último servicio que cuenta; null si no hay desde dónde calcular. */
  ultimo: { lectura: number } | null;
  /** Lo que toca; `paso` es su posición en el ciclo (empieza en 0). */
  proximo: { nivel: Nivel; paso: number; faltan: number; en_lectura: number } | null;
}

export const NOMBRE_DE_NIVEL: Record<Nivel, string> = {
  1: "Inspección y lubricación",
  2: "Servicio intermedio",
  3: "Intervención mayor",
};

export const ETIQUETA_DE_ESTADO: Record<EstadoPreventivo, string> = {
  vencido: "Vencido",
  proximo: "Próximo",
  al_dia: "Al día",
  sin_datos: "Sin datos",
};

export const FONDO_DE_NIVEL: Record<Nivel, string> = {
  1: "bg-[#7cb518]",
  2: "bg-[#1768e4]",
  3: "bg-[#9333ea]",
};
export const BORDE_DE_NIVEL: Record<Nivel, string> = {
  1: "border-[#7cb518]",
  2: "border-[#1768e4]",
  3: "border-[#9333ea]",
};
export const caja = "rounded-xl border border-slate-200 bg-white shadow-sm";
export const antetitulo = "text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500";

export const unidadDe = (medida: Medida) => (medida === "horometro" ? "h" : "km");
export const numero = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 2 });
export const cantidad = (n: number, uno: string, varios: string) =>
  `${numero(n)} ${n === 1 ? uno : varios}`;

/** Los niveles que el plan define, de menor a mayor. */
export const nivelesDelPlan = (p: Pick<PlanPreventivo, "niveles">) =>
  ([1, 2, 3] as Nivel[]).filter((n) => p.niveles[`${n}`]);

/** El nivel cuyas tareas también se hacen en este (cada uno suma a las del anterior). */
export function nivelQueIncluye(p: Pick<PlanPreventivo, "niveles">, nivel: Nivel) {
  const lista = nivelesDelPlan(p);
  return lista[lista.indexOf(nivel) - 1] ?? null;
}

export const vecesEnElCiclo = (ciclo: Nivel[], nivel: Nivel) =>
  cantidad(ciclo.filter((n) => n === nivel).length, "vez por ciclo", "veces por ciclo");

/** Los puntos de la regla: a qué lectura, contando desde cero, cae cada servicio de una vuelta. */
export const marcasDelCiclo = (p: Pick<PlanPreventivo, "ciclo" | "intervalo">) =>
  p.ciclo.map((nivel, i) => ({ nivel, en: p.intervalo * (i + 1) }));

/** «en 20 h», «pasó 90 km» o «toca ahora»; sin cálculo, por qué no lo hay. */
export function textoDeFaltan(e: EquipoConPlan, medida: Medida) {
  if (!e.proximo) {
    return e.motivo === "medidor_distinto"
      ? `El equipo mide en ${unidadDe(e.medidor_del_equipo)} y el plan en ${unidadDe(medida)}`
      : "Sin un servicio registrado";
  }
  const { faltan } = e.proximo;
  if (faltan === 0) return "toca ahora";
  return `${faltan < 0 ? "pasó" : "en"} ${numero(Math.abs(faltan))} ${unidadDe(medida)}`;
}

/** Cuánto del intervalo se lleva recorrido, de 3 a 100 (para que la barra siempre se vea). */
export const avanceDelIntervalo = (faltan: number, intervalo: number) =>
  Math.min(100, Math.max(3, ((intervalo - faltan) / intervalo) * 100));

const NOVEDAD = "mantenimiento-preventivo-2026-11";
export const preventivoEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarPreventivoVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

const NOVEDAD_EDITAR = "mantenimiento-planes-editar-2026-11";
export const editarPlanesEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD_EDITAR);
export const marcarEditarPlanesVisto = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD_EDITAR);

/** Lo que devuelve el resumen del preventivo (GET /preventivo). */
export interface ResumenPreventivo {
  meta: number;
  cumplimiento: number | null;
  totales: Record<EstadoPreventivo, number> & { sin_plan: number };
  niveles: { nivel: number; al_dia: number; proximo: number; vencido: number }[];
  equipos: EquipoConPlan[];
}

/** El color suave de la etiqueta de cada nivel en las tarjetas del resumen. */
export const TONO_DE_NIVEL: Record<Nivel, string> = {
  1: "bg-[#ecf9c4] text-[#4d7c0f]",
  2: "bg-blue-100 text-blue-700",
  3: "bg-purple-100 text-purple-700",
};
export const BARRA_DE_ESTADO: Record<EstadoPreventivo, string> = {
  vencido: "bg-red-600",
  proximo: "bg-amber-600",
  al_dia: "bg-[#7cb518]",
  sin_datos: "bg-slate-300",
};

const URGENCIA: Record<EstadoPreventivo, number> = {
  vencido: 0,
  proximo: 1,
  al_dia: 2,
  sin_datos: 3,
};
/** Primero lo vencido, luego lo próximo, lo que está al día y al final lo que no tiene datos. */
export const ordenarPorUrgencia = (equipos: EquipoConPlan[]) =>
  [...equipos].sort((a, b) => URGENCIA[a.estado] - URGENCIA[b.estado]);

const NOVEDAD_REGISTRAR = "mantenimiento-registrar-servicio-2026-11";
export const registrarServicioEsNuevo = () =>
  novedadVigente(Date.now(), undefined, NOVEDAD_REGISTRAR);
export const marcarRegistrarServicioVisto = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD_REGISTRAR);

const NOVEDAD_PANEL = "mantenimiento-panel-equipo-2026-11";
export const panelDeEquipoEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD_PANEL);
export const marcarPanelDeEquipoVisto = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD_PANEL);

/** El aviso de arriba del panel de un equipo: qué le pasa y qué conviene hacer. */
export function avisoDelEquipo(e: EquipoConPlan) {
  if (!e.proximo) {
    return e.motivo === "medidor_distinto"
      ? { titulo: "No se puede calcular", detalle: `${textoDeFaltan(e, e.medida)}.` }
      : {
          titulo: "Sin un servicio registrado",
          detalle: "Registra el último que se le hizo para saber cuándo toca el siguiente.",
        };
  }
  const servicio = `MP${e.proximo.nivel}`;
  if (e.estado === "al_dia") {
    const falta = `${numero(e.proximo.faltan)} ${unidadDe(e.medida)}`;
    return { titulo: "Al día", detalle: `Faltan ${falta} para el ${servicio}` };
  }
  const falta = textoDeFaltan(e, e.medida);
  return e.estado === "vencido"
    ? {
        titulo: `${servicio} vencido: ${falta}`,
        detalle: "Cuando se haga, regístralo con la lectura del medidor.",
      }
    : {
        titulo: `${servicio} próximo: ${falta.replace(/^en /, "faltan ")}`,
        detalle: "Conviene programarlo antes de que venza.",
      };
}

/** Un servicio como lo devuelve GET /preventivo/equipos/:id/servicios. */
export interface ServicioRegistrado {
  id: number;
  nivel: Nivel;
  medida: Medida;
  lectura: number;
  hecho_en: string;
  observacion: string | null;
  registrado_por: string | null;
  /** La lectura que dejó fue anulada (desde la ficha de la unidad): el servicio no cuenta. */
  lectura_anulada: boolean;
  anulado_en: string | null;
  motivo_anulacion: string | null;
  anulado_por_nombre: string | null;
}

export const fechaYHora = (iso: string) =>
  new Date(iso).toLocaleString("es-PE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

const NOVEDAD_HISTORIAL = "mantenimiento-historial-servicios-2026-12";
export const historialEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD_HISTORIAL);
export const marcarHistorialVisto = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD_HISTORIAL);

/** Una lectura del medidor como la devuelve GET /preventivo/equipos/:id/lecturas. */
export interface LecturaDelEquipo {
  id: number;
  tipo: Medida;
  valor: number;
  leido_en: string;
  origen: "manual" | "checklist";
  registrado_por: string | null;
  anulada_en: string | null;
  motivo_anulacion: string | null;
  anulada_por_nombre: string | null;
  /** La dejó un servicio vigente de ese nivel: se anula desde el servicio. */
  servicio_nivel: Nivel | null;
}

const NOVEDAD_LECTURAS = "mantenimiento-lecturas-2026-12";
export const lecturasEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD_LECTURAS);
export const marcarLecturasVisto = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD_LECTURAS);
