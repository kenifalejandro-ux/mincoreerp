/** src/server/schemas/mantenimiento.schema.ts
 *
 * Validación del ecosistema «Gestión de mantenimiento»: el alta y la edición de equipos, quitarlos y las áreas.
 */
import { z } from "zod";

const texto = (max: number) => z.string().trim().max(max);
/** Un texto opcional: vacío es lo mismo que no mandarlo (se guarda NULL). */
const opcional = (max: number) =>
  texto(max)
    .optional()
    .transform((v) => (v ? v : null));

const camposDelEquipo = {
  placa_codigo: texto(40).min(1, "Escribe la placa o el código"),
  tipo: texto(60).min(1, "Escribe el tipo de equipo"),
  marca: opcional(60),
  modelo: opcional(60),
  medidor: z.enum(["horometro", "odometro"]).default("horometro"),
  lectura: z.number().min(0, "La lectura no puede ser negativa").max(9_999_999.9).default(0),
  propiedad: z.enum(["propia", "alquilada"]).default("propia"),
  area_id: z.number().int().positive().nullable().optional(),
};

export const crearEquipoMantenimientoSchema = z.object({
  /** Lo manda la pantalla al abrir el formulario: un reintento no crea otro equipo. */
  cliente_uuid: z.string().uuid().optional(),
  ...camposDelEquipo,
});
export type CrearEquipoMantenimientoInput = z.infer<typeof crearEquipoMantenimientoSchema>;

// La lectura NO se edita aquí: se registra con las reglas de las lecturas (no retroceder, corregir es anular).
const { lectura: _lectura, ...camposEditables } = camposDelEquipo;
export const actualizarEquipoMantenimientoSchema = z.object(camposEditables);
export type ActualizarEquipoMantenimientoInput = z.infer<
  typeof actualizarEquipoMantenimientoSchema
>;

export const quitarEquipoMantenimientoSchema = z.object({
  motivo: texto(300).min(3, "Escribe el motivo (al menos 3 letras)"),
});
export type QuitarEquipoMantenimientoInput = z.infer<typeof quitarEquipoMantenimientoSchema>;

export const crearAreaMantenimientoSchema = z.object({
  nombre: texto(80).min(1, "Escribe el nombre del área"),
});
export type CrearAreaMantenimientoInput = z.infer<typeof crearAreaMantenimientoSchema>;

/** Último día con el líder temporal (YYYY-MM-DD); sin ella el traspaso es definitivo. */
const fechaDeRegreso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha de regreso no es válida")
  .refine((f) => {
    const d = new Date(`${f}T00:00:00Z`);
    // Ida y vuelta: «2030-02-31» se acomoda solo a marzo y ese cambio la delata.
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
  }, "La fecha de regreso no es válida")
  .nullish();

/** Pasar unidades a un líder (#740); `a_leader_id` nulo las deja sin líder. El motivo es libre. */
export const traspasarUnidadesSchema = z.object({
  unidades: z.array(z.number().int().positive()).min(1).max(500),
  a_leader_id: z.string().uuid().nullable(),
  motivo: texto(120).min(1, "Indica el motivo del cambio"),
  hasta: fechaDeRegreso,
});
export type TraspasarUnidadesInput = z.infer<typeof traspasarUnidadesSchema>;

/** Pasar todo el equipo de un líder a otro (#740). */
export const traspasarTodoSchema = z.object({
  de_leader_id: z.string().uuid(),
  a_leader_id: z.string().uuid(),
  motivo: texto(120).min(1, "Indica el motivo del cambio"),
  hasta: fechaDeRegreso,
});
export type TraspasarTodoInput = z.infer<typeof traspasarTodoSchema>;

/** Editar un área (#741): su nombre, o si está activa; al menos uno de los dos. */
export const actualizarAreaMantenimientoSchema = z
  .object({
    nombre: texto(80).min(1, "Escribe el nombre del área").optional(),
    activa: z.boolean().optional(),
  })
  .refine((d) => d.nombre !== undefined || d.activa !== undefined, {
    message: "Indica el nombre nuevo o si el área está activa",
  });
export type ActualizarAreaMantenimientoInput = z.infer<typeof actualizarAreaMantenimientoSchema>;

/** Tope de equipos por archivo de Excel. Espejo del que usa el cliente (MAX_FILAS_IMPORTACION). */
export const MAX_FILAS_IMPORTACION_EQUIPOS = 1000;

/** Una fila del Excel. El área viaja por su NOMBRE (no por id): si no existe, se crea. */
const filaDeImportacion = z.object({
  placa_codigo: camposDelEquipo.placa_codigo,
  tipo: camposDelEquipo.tipo,
  marca: camposDelEquipo.marca,
  modelo: camposDelEquipo.modelo,
  medidor: camposDelEquipo.medidor,
  lectura: camposDelEquipo.lectura,
  propiedad: camposDelEquipo.propiedad,
  area: opcional(80),
});

export const importarEquiposMantenimientoSchema = z
  .array(filaDeImportacion)
  .min(1, "El archivo no trae equipos")
  .max(
    MAX_FILAS_IMPORTACION_EQUIPOS,
    `El archivo supera el máximo de ${MAX_FILAS_IMPORTACION_EQUIPOS} equipos`
  );
export type ImportarEquiposMantenimientoInput = z.infer<typeof importarEquiposMantenimientoSchema>;

/** Tope de unidades que se completan en una sola vez desde «Desde Operaciones». */
export const MAX_UNIDADES_A_COMPLETAR = 500;

/** Completar unidades que registró otro módulo (Flota): se les da el área y la propiedad con que
 *  Mantenimiento las lleva. Lo demás (placa, tipo, marca, lectura) ya está en el maestro y no se copia. */
export const completarEquiposMantenimientoSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1, "Elige al menos una unidad")
    .max(MAX_UNIDADES_A_COMPLETAR, `Máximo ${MAX_UNIDADES_A_COMPLETAR} unidades por vez`),
  propiedad: camposDelEquipo.propiedad,
  area_id: camposDelEquipo.area_id,
});
export type CompletarEquiposMantenimientoInput = z.infer<
  typeof completarEquiposMantenimientoSchema
>;

const meta = (maximo: number) =>
  z
    .number()
    .int("La meta es un número entero")
    .min(1, "La meta tiene que ser de al menos 1")
    .max(maximo, `La meta no puede pasar de ${maximo}`);

/** Un monto en soles, opcional: null lo borra. Se redondea a céntimos ANTES de validar. */
const enSoles = (maximo: number) =>
  z
    .number()
    .transform((n) => Math.round(n * 100) / 100)
    .pipe(
      z
        .number()
        .min(0, "El monto no puede ser negativo")
        .max(maximo, `El monto no puede pasar de ${maximo.toLocaleString("en-US")}`)
    )
    .nullable();

const areaDeCifra = z.enum(["mecanica", "ssoma"]);
const areasPorCifraCentroSchema = z.strictObject({
  estado_unidades: areaDeCifra,
  ordenes_abiertas: areaDeCifra,
  ordenes_sin_mecanico: areaDeCifra,
  ordenes_por_conformar: areaDeCifra,
  ordenes_del_mes: areaDeCifra,
  carga_por_mecanico: areaDeCifra,
  disponibilidad: areaDeCifra,
  mttr: areaDeCifra,
  mtbf: areaDeCifra,
  horas_perdidas: areaDeCifra,
  unidades_con_mas_fallas: areaDeCifra,
  correctivo_vs_preventivo: areaDeCifra,
  cumplimiento_mp: areaDeCifra,
  checklists_hechos_hoy: areaDeCifra,
  checklists_sin_hoy: areaDeCifra,
  unidad_no_apta_estado: areaDeCifra,
  unidad_no_apta_motivo: areaDeCifra,
  salidas_por_autorizar: areaDeCifra,
  ordenes_de_checklist: areaDeCifra,
  checklists_sin_visto_bueno: areaDeCifra,
  fatiga_no_conducen: areaDeCifra,
  fatiga_sin_revision: areaDeCifra,
});

/** Reglas y metas. Se manda solo lo que cambia: lo que no viene se queda como estaba. Un campo desconocido es
 *  un error (un nombre mal escrito no puede pasar por «guardado»). */
export const guardarConfigMantenimientoSchema = z
  .strictObject({
    ot_de_hallazgo: z.boolean(),
    bloquea_sin_iperc: z.boolean(),
    alerta_repuestos: z.boolean(),
    exige_conformidad: z.boolean(),
    exige_liberacion: z.boolean(),
    meta_disponibilidad: meta(100),
    meta_preventivo: meta(100),
    meta_mttr_horas: meta(10_000),
    meta_mtbf_horas: meta(100_000),
    tarifa_hora: enSoles(99_999_999.99),
    presupuesto_mensual: enSoles(999_999_999_999.99),
    centro_areas_por_cifra: areasPorCifraCentroSchema,
    lider_centro_resumido: z.boolean(),
    recepcion_ot_falla: z.enum(["sin_pasos", "lider", "jefe"]),
    retencion_anios: z.number().int().min(5).max(50),
  })
  .partial()
  .refine((c) => Object.keys(c).length > 0, "No hay ningún cambio que guardar");
export type GuardarConfigMantenimientoInput = z.infer<typeof guardarConfigMantenimientoSchema>;

// ── Turnos del personal y alcance del líder (0219) ─────────────────────

export const crearTurnoMantenimientoSchema = z.object({
  nombre: texto(40).min(1, "Escribe el nombre del turno"),
});
export type CrearTurnoMantenimientoInput = z.infer<typeof crearTurnoMantenimientoSchema>;

const horaDeTurno = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora con formato HH:MM")
  .nullable();

/** Hora de entrada y de salida de un turno (#813), en hora de Lima. Las dos en `null` le quitan el horario. */
export const horarioDeTurnoSchema = z
  .object({ inicio: horaDeTurno, fin: horaDeTurno })
  .refine(
    (h) => (h.inicio === null) === (h.fin === null),
    "Pon la hora de entrada y la de salida, o deja las dos vacías"
  )
  .refine(
    (h) => h.inicio === null || h.inicio !== h.fin,
    "La hora de salida debe ser distinta de la de entrada"
  );
export type HorarioDeTurnoInput = z.infer<typeof horarioDeTurnoSchema>;

/** `turno_id: null` deja a la persona sin turno. */
export const asignarTurnoSchema = z.object({
  turno_id: z.number().int().positive().nullable(),
});
export type AsignarTurnoInput = z.infer<typeof asignarTurnoSchema>;

/** Tope de reglas por líder: sobra para cualquier empresa y corta una lista descomunal. */
export const MAX_REGLAS_ALCANCE = 200;

/**
 * Las reglas de alcance de un líder, que REEMPLAZAN a las anteriores. Cada una apunta a UNA cosa según su tipo:
 * una persona (uuid), un turno, una unidad o un área (ids numéricos).
 */
export const guardarAlcanceLiderSchema = z.object({
  reglas: z
    .array(
      z
        .object({
          tipo: z.enum(["persona", "turno", "unidad", "area"]),
          id: z.union([z.string().uuid(), z.number().int().positive()]),
        })
        .superRefine((regla, ctx) => {
          const esPersona = regla.tipo === "persona";
          if (esPersona !== (typeof regla.id === "string")) {
            ctx.addIssue({
              code: "custom",
              path: ["id"],
              message: esPersona
                ? "La persona se indica con su identificador"
                : "Este tipo de regla se indica con un número",
            });
          }
        })
    )
    .max(MAX_REGLAS_ALCANCE, `Máximo ${MAX_REGLAS_ALCANCE} reglas por líder`),
});
export type GuardarAlcanceLiderInput = z.infer<typeof guardarAlcanceLiderSchema>;
