// client/src/components/combustible/auditoriaDatos.ts
//
// Lo que devuelven los reportes de Auditoría y la Bitácora, y cómo se llama cada cosa en castellano. Lo usan
// CombustiblePanel (pide los datos y los exporta) y sus vistas (las dibujan).

export interface EventoControl {
  cuando: string;
  accion: string;
  quien: string;
  combustible_id: number | null;
  motivo: string | null;
  aflojados: { control: string; de: string; a: string }[];
  despachado_despues_l: number;
  vales_despues: number;
  descuadre_medido_l: number | null;
  mediciones_despues: number;
}

export interface TanqueVigilado {
  id: number;
  codigo: string;
  tanque_nombre: string;
  activo: boolean;
  controles_apagados: string[];
  vigilancia: "completa" | "parcial" | "ninguna";
}

export interface ReporteControles {
  eventos: EventoControl[];
  tanques: TanqueVigilado[];
  resumen: {
    eventos: number;
    litros_bajo_vigilancia_reducida: number;
    peor_descuadre_medido_l: number | null;
    sin_mediciones: number;
  };
}

export interface FilaSegregacion {
  persona: string;
  usuario_id: string;
  vales_cargados: number;
  recepciones_cargadas: number;
  lecturas_cargadas: number;
  precintos_colocados: number;
  // Entrega 4 de urea: el conteo físico es el único control independiente
  // de la urea; "sobre lo propio" = contó quien también movió urea.
  conteos_urea: number;
  conteos_urea_sobre_lo_propio: number;
  anulaciones: number;
  anulaciones_propias: number;
  alertas_revisadas: number;
  autorevisiones: number;
}

export interface ReporteSegregacion {
  personas: FilaSegregacion[];
  resumen: {
    personas: number;
    concentracion_pct: number | null;
    anulaciones_propias: number;
    autorevisiones: number;
  };
}

export interface TramoConsumo {
  consumo: number;
  litros: number;
  recorrido: number;
  cargas: number;
}

export type DiagnosticoConsumo =
  "subio_y_alto" | "subio" | "alto" | "bajo" | "sin_referencia" | "normal" | "sin_datos";

export interface FilaConsumoEquipo {
  equipo_id: number;
  placa_codigo: string;
  tipo: string | null;
  marca: string | null;
  modelo: string | null;
  unidad_medida: "h" | "km";
  litros_cargados: number;
  consumo_maximo_l: number | null;
  periodo: TramoConsumo | null;
  pasado: TramoConsumo | null;
  pares: { cantidad: number; mediana: number } | null;
  vs_pares_pct: number | null;
  vs_pasado_pct: number | null;
  supera_maximo: boolean | null;
  diagnostico: DiagnosticoConsumo;
  lectura: string;
}

export interface ReporteConsumoEquipos {
  criterio: { tolerancia_pct: number; min_cargas: number; dias_pasado: number; min_pares: number };
  equipos: FilaConsumoEquipo[];
  resumen: Partial<Record<DiagnosticoConsumo, number>>;
}

/** Color por urgencia: lo que CAMBIÓ es rojo porque se está pagando hoy. */
export const ESTILO_DIAGNOSTICO_CONSUMO: Record<
  DiagnosticoConsumo,
  { etiqueta: string; clase: string }
> = {
  subio_y_alto: { etiqueta: "Subió y alto", clase: "bg-red-100 text-red-700" },
  subio: { etiqueta: "Subió", clase: "bg-red-100 text-red-700" },
  alto: { etiqueta: "Alto vs pares", clase: "bg-amber-100 text-amber-700" },
  bajo: { etiqueta: "Bajo: ¿medidor?", clase: "bg-sky-100 text-sky-700" },
  sin_referencia: { etiqueta: "Sin referencia", clase: "bg-slate-100 text-slate-500" },
  normal: { etiqueta: "Normal", clase: "bg-emerald-100 text-emerald-700" },
  sin_datos: { etiqueta: "Sin datos", clase: "bg-slate-100 text-slate-400" },
};

export const pctConSigno = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${v}%`);

/** Un renglón de la bitácora del módulo. `detalle` es JSONB libre y cambia
 *  según la acción, igual que en las alertas. */
export interface EventoBitacora {
  id: string;
  accion: string;
  usuario: string;
  detalle: Record<string, unknown>;
  creado_en: string;
}

/** Las acciones auditadas, en castellano. Las que REDUCEN la vigilancia se
 *  marcan aparte: son las que un auditor busca primero, y perderlas entre
 *  cincuenta "tanque actualizado" es como no tenerlas. */
export const ETIQUETA_ACCION: Record<string, string> = {
  "combustible.tanque_crear": "Tanque creado",
  "combustible.tanque_actualizar": "Tanque editado",
  "combustible.tanque_eliminar": "Tanque desactivado",
  "combustible.tanque_vigilancia_reducida": "⚠ Vigilancia reducida",
  "combustible.config_vigilancia_reducida": "⚠ Vigilancia reducida (configuración)",
  "equipos.capacidad_tanque_ampliada": "⚠ Se amplió el techo de un equipo",
  "combustible.alerta_resuelta": "Alerta dada por revisada",
  "combustible.alerta_autorevisada": "⚠ Alerta cerrada por quien la generó",
  "combustible.tanques_carga_masiva": "Importación de tanques",
  "combustible.registrar_lectura": "Lectura de varilla",
  "combustible.actualizar_nivel": "Nivel actualizado",
  "combustible.anular_lectura": "Lectura anulada",
  "combustible.despacho_crear": "Vale registrado",
  "combustible.despacho_anular": "Vale anulado",
  "combustible.recepcion_crear": "Recepción registrada",
  "combustible.recepcion_anular": "Recepción anulada",
  "combustible.precio_crear": "Precio cargado",
  "combustible.precio_anular": "Precio anulado",
  "combustible.grifo_crear": "Proveedor creado",
  "combustible.grifo_actualizar": "Proveedor editado",
  "combustible.config_actualizar": "Configuración del módulo",
  // Llevarse datos del módulo es una acción de auditoría, no una consulta:
  // si el archivo aparece circulando, la bitácora dice quién lo sacó.
  "combustible.kardex_exportar": "Kardex exportado",
  "combustible.vales_baja": "Vales regularizados",
  "combustible.vales_baja_deshecha": "Regularización deshecha",
  "combustible.calibracion_exportar": "Detalle de calibración exportado",
};

// Las tres formas de aflojar que el sistema conoce. La última vive en el
// módulo de Equipos pero ensancha un control de combustible, así que se
// marca en rojo igual que las otras dos.
export const ACCIONES_QUE_AFLOJAN = new Set([
  "combustible.tanque_vigilancia_reducida",
  "combustible.config_vigilancia_reducida",
  "equipos.capacidad_tanque_ampliada",
  // No afloja un umbral, pero es la misma familia: el control lo cerró la
  // persona controlada. Un auditor lo mira igual que un aflojamiento.
  "combustible.alerta_autorevisada",
]);
