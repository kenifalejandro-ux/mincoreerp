// client/src/components/mantenimiento/calendarioPreventivo.ts
//
// El calendario del preventivo (M10) sin React: las fechas, las cinco semanas y qué se dibuja en cada día. Todas las
// fechas son «AAAA-MM-DD» y se calculan en UTC para que la zona horaria del equipo no corra un día. El «hoy» es el
// de Lima, el mismo que usa el servidor.
import {
  numero,
  unidadDe,
  type EstadoPreventivo,
  type Medida,
  type Nivel,
} from "./planesPreventivo";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

/** Un repuesto del kit del servicio que no alcanza con el stock de hoy. null: ya no está en el catálogo. */
export interface RepuestoFaltante {
  codigo: string;
  nombre: string | null;
  necesita: number;
  hay: number | null;
}

export interface ProgramadoDelCalendario {
  id: number;
  orden_trabajo_id: number;
  equipo_id: number;
  placa_codigo: string;
  tipo: string;
  nivel: Nivel;
  paso: number;
  /** null si alguien le quitó la fecha a la orden. */
  fecha: string | null;
  hora: string;
  lugar: string;
  duracion_horas: number;
  orden_estado: string;
  asignado_a: string | null;
  mecanico: string | null;
  /** Abierta y con una fecha que ya pasó. */
  atrasado: boolean;
  /** Lo que no alcanza del kit (vacío si no se revisó o si alcanza). */
  faltan_repuestos: RepuestoFaltante[];
}

export interface PorProgramar {
  equipo_id: number;
  placa_codigo: string;
  tipo: string;
  area: string | null;
  estado: EstadoPreventivo;
  nivel: Nivel;
  paso: number;
  medida: Medida;
  lectura: number;
  en_lectura: number;
  faltan: number;
  dias_estimados: number;
  fecha_estimada: string;
  /** Lo que no alcanza del kit (vacío si no se revisó o si alcanza). */
  faltan_repuestos: RepuestoFaltante[];
}

/** Una orden de preventivo ya completada cuyo servicio nadie registró. */
export interface PorRegistrar {
  orden_trabajo_id: number;
  equipo_id: number;
  placa_codigo: string;
  nivel: Nivel;
  paso: number;
  /** Cuándo se cerró la orden (ISO). */
  cerrada_en: string;
}

/** Lo que devuelve GET /preventivo/calendario. */
export interface CalendarioPreventivo {
  hoy: string;
  desde: string;
  hasta: string;
  /** La empresa tiene Órdenes de trabajo: sin ellas el calendario se ve pero no se programa. */
  puede_programar: boolean;
  /** La empresa tiene Almacén. */
  con_almacen: boolean;
  /** false: no se miró el stock (sin Almacén o con la regla apagada); no quiere decir «completo». */
  repuestos_revisados: boolean;
  programados: ProgramadoDelCalendario[];
  por_programar: PorProgramar[];
  por_registrar: PorRegistrar[];
}

export const SEMANAS = 5;
const DIA_MS = 86_400_000;
/** Cuántas semanas salta cada flecha. */
export const SALTO_DE_SEMANAS = 4;

/** El día de hoy en Lima, como lo cuenta el servidor. */
export const hoyEnLima = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });

const msDe = (fecha: string) => Date.parse(`${fecha}T00:00:00Z`);

export const sumarDias = (fecha: string, dias: number) =>
  new Date(msDe(fecha) + dias * DIA_MS).toISOString().slice(0, 10);

/** 0 = lunes … 6 = domingo. */
export const diaDeLaSemana = (fecha: string) => (new Date(msDe(fecha)).getUTCDay() + 6) % 7;

export const lunesDe = (fecha: string) => sumarDias(fecha, -diaDeLaSemana(fecha));

/** Los 35 días que se dibujan: desde el lunes de la semana de hoy, corridos `desplazamiento` semanas. */
export function diasDelCalendario(hoy: string, desplazamiento: number) {
  const primero = sumarDias(lunesDe(hoy), desplazamiento * 7);
  return Array.from({ length: SEMANAS * 7 }, (_, i) => sumarDias(primero, i));
}

export const rangoDelCalendario = (dias: string[]) => ({
  desde: dias[0],
  hasta: dias[dias.length - 1],
});

const corto = (fecha: string, conAnio = false) =>
  new Date(msDe(fecha)).toLocaleDateString("es-PE", {
    day: "numeric",
    month: "short",
    ...(conAnio ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });

/** «30 nov – 3 ene 2027». */
export const textoDelRango = (desde: string, hasta: string) =>
  `${corto(desde)} – ${corto(hasta, true)}`;

/** «1 dic»: el rótulo de una celda; el número solo cuando no es el primer día del mes ni de la primera celda. */
export const rotuloDelDia = (fecha: string, primera: boolean) => {
  const dia = Number(fecha.slice(8));
  return dia === 1 || primera ? corto(fecha) : String(dia);
};

export const nombreDelDia = (fecha: string) =>
  new Date(msDe(fecha)).toLocaleDateString("es-PE", { weekday: "short", timeZone: "UTC" });

export type TipoDeEvento = "programado" | "atrasado" | "vencido" | "estimado";

export interface EventoDelCalendario {
  clave: string;
  tipo: TipoDeEvento;
  equipo_id: number;
  /** Lo que dice la etiqueta. */
  texto: string;
  /** Lo que dice al dejar el puntero encima. */
  detalle: string;
}

const ORDEN: Record<TipoDeEvento, number> = { atrasado: 0, programado: 1, vencido: 2, estimado: 3 };

/** Qué cae en cada día. Lo vencido y lo atrasado se muestran HOY (no tienen un día mejor); lo que no tiene fecha
 *  no se dibuja y se cuenta aparte. Los eventos de fuera de las cinco semanas se descartan. */
export function eventosPorDia(c: CalendarioPreventivo, dias: string[]) {
  const visibles = new Set(dias);
  const porDia = new Map<string, EventoDelCalendario[]>();
  let sinFecha = 0;
  const poner = (fecha: string, e: EventoDelCalendario) => {
    if (!visibles.has(fecha)) return;
    porDia.set(fecha, [...(porDia.get(fecha) ?? []), e]);
  };

  for (const p of c.programados) {
    if (p.fecha === null) {
      sinFecha++;
      continue;
    }
    const donde = [p.mecanico ?? "sin mecánico", p.lugar, `${p.duracion_horas} h`].join(" · ");
    poner(p.atrasado ? c.hoy : p.fecha, {
      clave: `p${p.id}`,
      tipo: p.atrasado ? "atrasado" : "programado",
      equipo_id: p.equipo_id,
      texto: `${p.placa_codigo} · MP${p.nivel} · ${p.hora}`,
      detalle: p.atrasado
        ? `Programado para el ${corto(p.fecha)} y sigue abierto · ${donde}`
        : `${p.hora} · ${donde}`,
    });
  }
  // Lo que ya se completó y espera su servicio no se vuelve a dibujar como vencido o por vencer.
  const esperan = new Set(c.por_registrar.map((r) => r.equipo_id));
  for (const x of c.por_programar) {
    if (esperan.has(x.equipo_id)) continue;
    if (x.estado === "vencido") {
      poner(c.hoy, {
        clave: `v${x.equipo_id}`,
        tipo: "vencido",
        equipo_id: x.equipo_id,
        texto: `${x.placa_codigo} · MP${x.nivel} vencido`,
        detalle: "Sin programar",
      });
    } else {
      poner(x.fecha_estimada, {
        clave: `e${x.equipo_id}`,
        tipo: "estimado",
        equipo_id: x.equipo_id,
        texto: `${x.placa_codigo} · MP${x.nivel} · vence`,
        detalle: "Vence aproximadamente este día, sin programar",
      });
    }
  }
  for (const [dia, lista] of porDia) {
    porDia.set(
      dia,
      [...lista].sort(
        (a, b) => ORDEN[a.tipo] - ORDEN[b.tipo] || a.texto.localeCompare(b.texto, "es")
      )
    );
  }
  return { porDia, sinFecha };
}

const NOVEDAD = "mantenimiento-preventivo-calendario-2026-12";
export const calendarioEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD);
export const marcarCalendarioVisto = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD);

const NOVEDAD_PROGRAMAR = "mantenimiento-preventivo-programar-2026-12";
export const programarEsNuevo = () => novedadVigente(Date.now(), undefined, NOVEDAD_PROGRAMAR);
export const marcarProgramarVisto = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD_PROGRAMAR);

/** El día de Lima («AAAA-MM-DD») de un instante ISO. */
export const diaDeLima = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Lima" });

/** «dd/mm» de una fecha «AAAA-MM-DD». */
export const diaYMes = (fecha: string) => `${fecha.slice(8)}/${fecha.slice(5, 7)}`;

/** Cuándo le toca a un equipo sin programar: «vencido: pasó 90 h», «toca ahora» o «vence aprox. el 03/12 · en
 *  2 días». */
export function textoDeVencimiento(x: PorProgramar) {
  const un = unidadDe(x.medida);
  // Justo en la lectura del servicio (faltan 0) ya venció, pero no se pasó: «-0» no es un número que se lea.
  if (x.faltan === 0) return x.estado === "vencido" ? "vencido: toca ahora" : "toca ahora";
  if (x.estado === "vencido") return `vencido: pasó ${numero(-x.faltan)} ${un}`;
  const dias = x.dias_estimados;
  return `vence aprox. el ${diaYMes(x.fecha_estimada)} · en ${dias} ${dias === 1 ? "día" : "días"}`;
}

/** Lo que devuelve el servidor al programar. Un reintento que ya se había guardado responde sin los datos. */
export interface ServicioProgramado {
  id?: number;
  orden_trabajo_id?: number;
  placa_codigo?: string;
  nivel?: number;
  fecha?: string | null;
  hora?: string;
}

/** El aviso de que se programó: dice qué, cuándo y a qué hora, para que se sepa aunque el día no se vea. */
export function textoDeProgramado(p: ServicioProgramado | null) {
  if (!p?.placa_codigo || !p.fecha || !p.hora) return "Servicio programado.";
  return `Servicio programado: ${p.placa_codigo} · MP${p.nivel} el ${diaYMes(p.fecha)} a las ${p.hora}.`;
}

/** Cuántas semanas hay que correr el calendario para que `fecha` salga en la primera fila; 0 si es hoy o ya pasó. */
export function desplazamientoParaVer(hoy: string, fecha: string) {
  const semanas = Math.floor((msDe(fecha) - msDe(lunesDe(hoy))) / (7 * DIA_MS));
  return Math.max(0, semanas);
}

const NOVEDAD_PREPARACION = "mantenimiento-preventivo-preparacion-2026-12";
export const preparacionEsNueva = () => novedadVigente(Date.now(), undefined, NOVEDAD_PREPARACION);
export const marcarPreparacionVista = () =>
  marcarNovedadVista(Date.now(), undefined, NOVEDAD_PREPARACION);

/** Cuántos días mira «Próximos 7 días»: hoy y los siete siguientes. */
export const DIAS_DE_PREPARACION = 7;

export type EstadoDePreparacion =
  "listo" | "restriccion" | "atrasado" | "vencido" | "sin_programar";

export interface FilaDePreparacion {
  clave: string;
  fecha: string;
  /** null si todavía no hay hora (no está programado). */
  hora: string | null;
  equipo_id: number;
  placa_codigo: string;
  tipo: string;
  nivel: Nivel;
  estado: EstadoDePreparacion;
  /** Quién lo hace, o por qué falta. */
  detalle: string;
  /** Cuántos repuestos del kit no alcanzan. */
  faltan_repuestos: number;
}

/** «FIL-AIR (hay 0, se necesitan 1)», hasta 3 repuestos y «y 2 más». */
export function textoDeRepuestosFaltantes(faltan: RepuestoFaltante[]) {
  const cada = (r: RepuestoFaltante) =>
    r.hay === null
      ? `${r.codigo} (ya no está en el catálogo)`
      : `${r.codigo} (hay ${numero(r.hay)}, se necesitan ${numero(r.necesita)})`;
  const resto = faltan.length - 3;
  return faltan.slice(0, 3).map(cada).join(", ") + (resto > 0 ? ` y ${resto} más` : "");
}

/** Cómo está la revisión de repuestos del calendario: de eso depende qué dice la pantalla. */
export type RevisionDeRepuestos = "revisados" | "sin_almacen" | "regla_apagada";
export const revisionDeRepuestos = (
  c: Pick<CalendarioPreventivo, "con_almacen" | "repuestos_revisados">
): RevisionDeRepuestos =>
  c.repuestos_revisados ? "revisados" : c.con_almacen ? "regla_apagada" : "sin_almacen";

const ORDEN_DE_PREPARACION: Record<EstadoDePreparacion, number> = {
  atrasado: 0,
  restriccion: 1,
  listo: 1,
  vencido: 2,
  sin_programar: 3,
};

/** Lo que pasa en los próximos 7 días, con qué le falta a cada servicio. «Listo» es un servicio programado con
 *  mecánico y con los repuestos de su kit en stock (si se revisan: sin Almacén o con la regla apagada, solo cuenta
 *  el mecánico). Lo vencido y lo atrasado cuentan desde hoy. */
export function filasDePreparacion(c: CalendarioPreventivo, hoy: string): FilaDePreparacion[] {
  const limite = sumarDias(hoy, DIAS_DE_PREPARACION);
  const filas: FilaDePreparacion[] = [];
  for (const p of c.programados) {
    if (p.fecha === null) continue;
    const atrasado = p.atrasado || p.fecha < hoy;
    if (!atrasado && p.fecha > limite) continue;
    const faltan = p.faltan_repuestos ?? [];
    filas.push({
      clave: `p${p.id}`,
      fecha: atrasado ? hoy : p.fecha,
      hora: p.hora,
      equipo_id: p.equipo_id,
      placa_codigo: p.placa_codigo,
      tipo: p.tipo,
      nivel: p.nivel,
      estado: atrasado ? "atrasado" : p.asignado_a && faltan.length === 0 ? "listo" : "restriccion",
      detalle:
        (p.mecanico ?? "falta mecánico") +
        (faltan.length > 0 ? ` · faltan repuestos: ${textoDeRepuestosFaltantes(faltan)}` : ""),
      faltan_repuestos: faltan.length,
    });
  }
  const esperan = new Set(c.por_registrar.map((r) => r.equipo_id));
  for (const x of c.por_programar) {
    if (esperan.has(x.equipo_id)) continue;
    const vencido = x.estado === "vencido";
    if (!vencido && x.fecha_estimada > limite) continue;
    filas.push({
      clave: `${vencido ? "v" : "e"}${x.equipo_id}`,
      fecha: vencido ? hoy : x.fecha_estimada,
      hora: null,
      equipo_id: x.equipo_id,
      placa_codigo: x.placa_codigo,
      tipo: x.tipo,
      nivel: x.nivel,
      estado: vencido ? "vencido" : "sin_programar",
      detalle:
        "sin fecha ni mecánico" +
        ((x.faltan_repuestos ?? []).length > 0
          ? ` · faltan repuestos: ${textoDeRepuestosFaltantes(x.faltan_repuestos)}`
          : ""),
      faltan_repuestos: (x.faltan_repuestos ?? []).length,
    });
  }
  return filas.sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      ORDEN_DE_PREPARACION[a.estado] - ORDEN_DE_PREPARACION[b.estado] ||
      (a.hora ?? "99:99").localeCompare(b.hora ?? "99:99") ||
      a.placa_codigo.localeCompare(b.placa_codigo, "es")
  );
}
