/** src/server/services/mantenimientoHistorial.worker.ts
 *
 * Historial diario de Mantenimiento (M13, PR2): cada noche guarda la foto del día que acaba de terminar de cada
 * empresa que tiene el módulo `mantenimiento` (la foto en sí es de mantenimiento.historial.ts).
 *
 * ── Cuándo ───────────────────────────────────────────────────────────────
 *
 * Revisa cada 10 minutos. Guarda el día ANTERIOR (en hora de Lima) cuando ya pasó el minuto configurado
 * (por defecto 00:30) y todavía estamos dentro de unas horas de margen. Pasado el margen no guarda: el estado de
 * la unidad y el del preventivo son los de AHORA, y a media tarde ya no se parecen a los del cierre de ayer, así
 * que ese día queda como hueco en vez de inventarlo. Si el servidor estaba caído a las 00:30 pero vuelve antes
 * del margen, la foto sale igual (casi el mismo estado).
 *
 * ── Una sola vez, sin pisarse ────────────────────────────────────────────
 *
 * Puede haber más de una instancia: el lock (uno por empresa) evita trabajar dos veces a la vez sobre la misma, y la fila
 * única (empresa, día, unidad) evita repetir el día. Antes de calcular se pregunta si ya hay foto de ese día: lo
 * normal, las otras 143 revisiones del día, cuesta una consulta por empresa.
 *
 * ── Qué lee cada empresa ─────────────────────────────────────────────────
 *
 * Las fuentes se deciden POR EMPRESA (¿tiene Órdenes de trabajo? ¿Checklists?), no por persona: aquí no hay
 * sesión. Sin Órdenes las horas perdidas van en `null`; sin Checklists, una unidad detenida por un checklist no
 * se cuenta como detenida (el módulo que la detiene no existe en esa empresa). Una empresa que falla no frena a
 * las demás.
 *
 * Mismo esquema de transacción que combustibleResumenAlertas.worker.ts: RLS forzado, `set_config` dentro del
 * client del lock. */
import { pool } from "../config/database";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { capturarError } from "../config/sentry";
import { runSiPrimero, LOCK_IDS } from "../shared/utils/advisoryLock";
import { empresaTieneModulo } from "../shared/utils/modulosEmpresa";
import {
  fotoDelDiaYaGuardada,
  guardarFotoDelDia,
} from "../../modules/mantenimiento/mantenimiento.historial";

/** Cuántos minutos después de la hora configurada todavía se guarda el día anterior. */
export const MINUTOS_DE_MARGEN = 6 * 60;

/** Día (YYYY-MM-DD) y minutos desde la medianoche en Lima. Se calcula con la zona y no restando 5 horas, para no
 *  depender de la zona del servidor. */
export function momentoEnLima(ahora: Date): { fecha: string; minutos: number } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
  return {
    fecha: `${p("year")}-${p("month")}-${p("day")}`,
    minutos: Number(p("hour")) * 60 + Number(p("minute")),
  };
}

/** El día anterior a `fecha` (YYYY-MM-DD). */
export function diaAnterior(fecha: string): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** ¿Ahora toca guardar? Desde el minuto configurado y hasta el margen. */
export function tocaGuardar(
  minutos: number,
  desde = env.mantenimientoHistorialMinutoLima
): boolean {
  return minutos >= desde && minutos < desde + MINUTOS_DE_MARGEN;
}

export async function empresasConMantenimiento(): Promise<string[]> {
  // `tenant_modulos` no tiene RLS (ALLOWLIST_SIN_RLS en rls-coverage.test.ts).
  const r = await pool.query<{ id: string }>(
    `SELECT t.id FROM tenants t
       JOIN tenant_modulos m ON m.tenant_id = t.id
      WHERE t.activo = true AND m.modulo = 'mantenimiento' AND m.estado <> 'deshabilitado'`
  );
  return r.rows.map((f) => f.id);
}

/** Guarda el día anterior de las empresas con Mantenimiento. `ahora` permite simular la hora y `soloEmpresas`
 *  deja a cada archivo de test en sus propias empresas. Devuelve cuántas empresas guardaron foto. */
export async function correrHistorialDiario(
  opciones: { ahora?: Date; soloEmpresas?: string[] } = {}
): Promise<{ empresas: number }> {
  const { fecha, minutos } = momentoEnLima(opciones.ahora ?? new Date());
  if (!tocaGuardar(minutos)) return { empresas: 0 };
  const dia = diaAnterior(fecha);

  let empresas = 0;
  const lista = opciones.soloEmpresas ?? (await empresasConMantenimiento());
  for (const tenantId of lista) {
    try {
      const filas = await runSiPrimero(
        LOCK_IDS.mantenimientoHistorial,
        async (client) => {
          await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
          if (await fotoDelDiaYaGuardada(client, tenantId, dia)) return 0;
          const fuentes = {
            conOrdenes: await empresaTieneModulo(client, tenantId, "ordenes_trabajo"),
            conChecklists: await empresaTieneModulo(client, tenantId, "checklists"),
          };
          return (await guardarFotoDelDia(client, tenantId, dia, fuentes)).guardadas;
        },
        // Un lock por empresa: trabajar una no hace que otra instancia se salte las demás.
        { clave: tenantId }
      );
      // undefined = otra instancia tiene el lock de ESTA empresa; esa la guarda.
      if (!filas) continue;
      empresas += 1;
      logger.info({ tenantId, dia, filas }, "Historial diario de mantenimiento guardado");
    } catch (err) {
      logger.error(
        { err, tenantId, dia },
        "El historial diario de mantenimiento falló para una empresa"
      );
      capturarError(err, { worker: "mantenimientoHistorial", tenantId });
    }
  }
  return { empresas };
}

setInterval(() => {
  correrHistorialDiario().catch((err) => {
    logger.warn({ err }, "Error inesperado en el historial diario de mantenimiento");
    capturarError(err, { worker: "mantenimientoHistorial" });
  });
}, env.mantenimientoHistorialCheckIntervalMs).unref();
