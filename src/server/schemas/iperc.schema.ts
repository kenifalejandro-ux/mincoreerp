import { z } from "zod";
import {
  CLASIFICACIONES,
  GRUPOS_SIEMPRE,
  faltanPorVerificar,
  verificacionValida,
  otrosValidos,
  MAX_TEXTO_OTROS,
} from "../../modules/iperc/formatoSic013";
import { PROBABILIDADES, type Severidad } from "../../modules/iperc/matrizRiesgo";
import { PERFILES_DE_TAREA } from "../shared/utils/perfilesAsignados";
import { CLAVES_EDITABLES, SALIDAS } from "../../modules/iperc/salida";

// La evaluación del formato de la mina (matriz 5×5): lo que marca la persona, inicial y residual. El ranking y la banda
// los calcula el servidor con la tabla de consulta; nunca se aceptan del cliente.
const probabilidadSchema = z.enum(PROBABILIDADES);
const severidadSchema = z
  .number()
  .int()
  .min(1)
  .max(5)
  .transform((n) => n as Severidad);
const evaluacionSchema = {
  prob_inicial: probabilidadSchema,
  sev_inicial: severidadSchema,
  prob_residual: probabilidadSchema,
  sev_residual: severidadSchema,
};

// ── Línea Base ─────────────────────────────────────────────────────────
/** «Asignado a» (#832). En el orden de la lista y sin repetidos: guardar lo mismo no cuenta como un cambio. */
const perfilesSchema = z
  .array(z.enum(PERFILES_DE_TAREA))
  .transform((p) => PERFILES_DE_TAREA.filter((id) => p.includes(id)));

export const crearLineaBaseSchema = z.object({
  proceso_actividad: z.string().trim().min(1, "Proceso/actividad requerido").max(200),
  area_frente: z.string().trim().max(200).optional(),
  // Vacío o sin mandar = la hacen todos.
  perfiles: perfilesSchema.default([]),
  items: z
    .array(
      z.object({
        etapa_actividad: z.string().trim().min(1).max(300),
        peligro: z.string().trim().min(1).max(300),
        riesgo: z.string().trim().min(1).max(300),
        ...evaluacionSchema,
        medidas_control: z.string().trim().min(1).max(2000),
      })
    )
    .min(1, "La línea base necesita al menos un ítem"),
});

// Re-evaluar una línea base (la evaluación vieja 4×4 no se convierte sola): TODOS sus ítems, cada uno con su 5×5.
export const reevaluarLineaBaseSchema = z.object({
  items: z
    .array(z.object({ id: z.number().int().positive(), ...evaluacionSchema }))
    .min(1, "Falta evaluar los ítems"),
});

export type ReevaluarLineaBaseInput = z.infer<typeof reevaluarLineaBaseSchema>;

export type CrearLineaBaseInput = z.infer<typeof crearLineaBaseSchema>;

// ── Continuo / Específico (comparten estructura, ver tipo) ──────────────
// Cada ítem: o referencia un ítem ya aprobado de la línea base, o trae
// todos los campos manuales completos — no una mezcla a medias.
const itemIpercSchema = z
  .object({
    linea_base_item_id: z.number().int().positive().optional(),
    etapa_actividad: z.string().trim().min(1).max(300).optional(),
    peligro: z.string().trim().min(1).max(300).optional(),
    riesgo: z.string().trim().min(1).max(300).optional(),
    prob_inicial: probabilidadSchema.optional(),
    sev_inicial: severidadSchema.optional(),
    prob_residual: probabilidadSchema.optional(),
    sev_residual: severidadSchema.optional(),
    medidas_control: z.string().trim().min(1).max(2000).optional(),
    // «Comprendo y cumpliré» (celular, #771): la persona lo marca en cada peligro.
    comprendido: z.boolean().optional(),
  })
  .refine(
    (item) =>
      item.linea_base_item_id !== undefined ||
      (!!item.etapa_actividad &&
        !!item.peligro &&
        !!item.riesgo &&
        item.prob_inicial !== undefined &&
        item.sev_inicial !== undefined &&
        item.prob_residual !== undefined &&
        item.sev_residual !== undefined &&
        !!item.medidas_control),
    { message: "Cada ítem necesita linea_base_item_id o todos los campos manuales completos" }
  );

export const crearIpercSchema = z
  .object({
    // Lo genera el dispositivo con crypto.randomUUID() al apretar
    // "Registrar IPERC", online u offline (ver client/src/offline/).
    // Opcional a propósito: sin él, la creación se comporta exactamente
    // como siempre. Con él, un reintento del mismo envío no duplica (ver
    // idempotentInsert.ts).
    cliente_uuid: z.string().uuid().optional(),
    tipo: z.enum(["continuo", "especifico"]).default("continuo"),
    // De dónde sale: el de escritorio de siempre o el que llena la persona en su celular (#771).
    origen: z.enum(["oficina", "celular"]).default("oficina"),
    // Cuándo abrió el llenado el dispositivo; una hora inválida se descarta y vale la del servidor.
    iniciado_en: z.string().datetime({ offset: true }).optional().catch(undefined),
    area_frente: z.string().trim().min(1, "Área/frente requerido").max(200),
    // La cabecera y las verificaciones del formato de la mina (PR 2b). Opcionales para el IPERC de la oficina; el del
    // celular las trae completas (ver el último refine).
    lugar: z.string().trim().max(200).optional(),
    clasificacion: z.enum(CLASIFICACIONES).optional(),
    pets: z.string().trim().max(200).optional(),
    requiere_petar: z.boolean().optional(),
    orden_trabajo: z.string().trim().max(100).optional(),
    equipos_usados: z.string().trim().max(300).optional(),
    herramientas_usadas: z.string().trim().max(300).optional(),
    materiales_usados: z.string().trim().max(300).optional(),
    verificacion: z.record(z.string(), z.record(z.string(), z.boolean())).optional(),
    // Lo que se escribió en las líneas «Otros:» (grupo → texto); ver formatoSic013.ts.
    verificacion_otros: z.record(z.string(), z.string().trim().max(MAX_TEXTO_OTROS)).optional(),
    turno: z.string().trim().max(20).optional(),
    equipo_id: z.number().int().positive().optional(),
    linea_base_id: z.number().int().positive().optional(),
    // El `perfiles_en` de la tarea que tenía el teléfono (#832); null = nunca había cambiado.
    perfiles_vistos_en: z.string().datetime({ offset: true }).nullable().optional(),
    tarea_especifica: z.string().trim().max(300).optional(),
    items: z.array(itemIpercSchema).min(1, "El IPERC necesita al menos una línea"),
  })
  .refine((data) => data.tipo !== "especifico" || !!data.tarea_especifica, {
    message: "tarea_especifica es requerida cuando tipo es 'especifico'",
    path: ["tarea_especifica"],
  })
  // El del celular sale de una línea base, con cada peligro comprendido: sin huecos y sin texto libre.
  .refine(
    (data) =>
      data.origen !== "celular" ||
      (data.linea_base_id !== undefined &&
        data.items.every((i) => i.linea_base_item_id !== undefined && i.comprendido === true)),
    {
      message: "El IPERC del celular parte de una línea base y necesita cada peligro comprendido",
      path: ["items"],
    }
  )

  // Solo conceptos del catálogo del formato, cada uno con Sí o No.
  .refine((data) => data.verificacion === undefined || verificacionValida(data.verificacion), {
    message: "La verificación trae un grupo o concepto que no es del formato",
    path: ["verificacion"],
  })
  // Los «Otros:» solo donde el papel los tiene, y un Sí/No a «Otros» exige haber escrito cuál.
  .refine((data) => otrosValidos(data.verificacion_otros, data.verificacion), {
    message: "Las líneas «Otros» no corresponden al formato: escribe cuál es o quita la respuesta",
    path: ["verificacion_otros"],
  })
  // El del celular lleva la cabecera y TODAS las verificaciones respondidas: sin huecos.
  .refine(
    (data) =>
      data.origen !== "celular" ||
      (!!data.lugar?.trim() &&
        data.clasificacion !== undefined &&
        data.requiere_petar !== undefined &&
        faltanPorVerificar(data.verificacion, data.requiere_petar, data.verificacion_otros) === 0),
    {
      message:
        "El IPERC del celular necesita el lugar, la clasificación, si requiere PETAR y todas las verificaciones respondidas",
      path: ["verificacion"],
    }
  );

export type CrearIpercInput = z.infer<typeof crearIpercSchema>;

export const cambiarEstadoIpercSchema = z
  .object({
    estado: z.enum(["aprobado", "rechazado"]),
    // Lo que escribe quien APRUEBA (opcional): se imprimen en «Observación o recomendación» y «Medida correctiva» del
    // formato. Un rechazo no las guarda.
    observacion: z.string().trim().max(500).optional(),
    medida_correctiva: z.string().trim().max(500).optional(),
    // Lo que escribe quien RECHAZA (obligatorio, #803): lo lee quien llenó el IPERC para corregirlo.
    motivo: z.string().trim().max(500).optional(),
  })
  .refine((d) => d.estado !== "rechazado" || (d.motivo ?? "").length >= 3, {
    message: "Escribe el motivo del rechazo (al menos 3 letras): lo lee quien llenó el IPERC.",
    path: ["motivo"],
  });

/** La línea base se aprueba o rechaza sin motivo: es un catálogo, no el IPERC de una persona. */
export const cambiarEstadoLineaBaseSchema = z.object({
  estado: z.enum(["aprobado", "rechazado"]),
});

export type CambiarEstadoLineaBaseInput = z.infer<typeof cambiarEstadoLineaBaseSchema>;

export type CambiarEstadoIpercInput = z.infer<typeof cambiarEstadoIpercSchema>;

// Los compañeros que deben firmar el IPERC (renglones 2 a 20 del formato; el 1 es quien lo llenó).
export const MAX_FIRMANTES = 19;
export const elegirFirmantesSchema = z.object({
  usuario_ids: z.array(z.string().uuid()).max(MAX_FIRMANTES, `Máximo ${MAX_FIRMANTES} firmantes`),
});

export type ElegirFirmantesInput = z.infer<typeof elegirFirmantesSchema>;

/** Las reglas de salida de la empresa (#817): la lista entera de lo que cambia respecto de lo de fábrica. */
export const reglasDeSalidaSchema = z.object({
  reglas: z
    .record(z.string(), z.enum(SALIDAS))
    .refine(
      (r) => Object.keys(r).every((clave) => CLAVES_EDITABLES.has(clave)),
      "Hay un ítem que no existe o que no se puede cambiar"
    ),
});
export type ReglasDeSalidaInput = z.infer<typeof reglasDeSalidaSchema>;

/** «Usar lo de la última vez» (#836), por tarea. */
export const usarUltimaSchema = z.object({ usar: z.boolean() });
export type UsarUltimaInput = z.infer<typeof usarUltimaSchema>;

/** Corregir el nombre y el área de una tarea (#832); sin área = la tarea queda sin ella. */
export const corregirTareaSchema = crearLineaBaseSchema.pick({
  proceso_actividad: true,
  area_frente: true,
});
export type CorregirTareaInput = z.infer<typeof corregirTareaSchema>;

/** «Asignado a» (#832), por tarea. */
export const quienLaHaceSchema = z.object({ perfiles: perfilesSchema });
export type QuienLaHaceInput = z.infer<typeof quienLaHaceSchema>;

/** Los ítems de un bloque del formato que no se le muestran a quien llena: existen y queda al menos uno a la vista. */
const ocultosDelGrupo = (grupoId: "riesgos_criticos" | "epp") => {
  const ids = GRUPOS_SIEMPRE.find((g) => g.id === grupoId)!.conceptos.map((c) => c.id);
  return (
    z
      .array(z.string())
      .refine((o) => o.every((id) => ids.includes(id)), "Hay un ítem que no existe en el formato")
      .refine((o) => ids.some((id) => !o.includes(id)), "Deja al menos uno marcado en cada bloque")
      // En el orden del formato y sin repetidos: guardar dos veces lo mismo no cuenta como un cambio.
      .transform((o) => ids.filter((id) => o.includes(id)))
  );
};

/** «Qué se muestra» (#837), por tarea: solo en riesgos críticos y EPP; lo demás del formato se llena siempre completo. */
export const queSeMuestraSchema = z.object({
  ocultos: z.strictObject({
    riesgos_criticos: ocultosDelGrupo("riesgos_criticos"),
    epp: ocultosDelGrupo("epp"),
  }),
});
export type QueSeMuestraInput = z.infer<typeof queSeMuestraSchema>;
