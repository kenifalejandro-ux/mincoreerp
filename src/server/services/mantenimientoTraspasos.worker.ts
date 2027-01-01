/** src/server/services/mantenimientoTraspasos.worker.ts
 *
 * Regreso de unidades a su líder (#740, PR 2): un traspaso «hasta el 30/12» devuelve la unidad al líder que la tenía
 * al día siguiente, hora de Lima (la lógica en sí es de mantenimiento.traspasos.ts).
 *
 * ── Cuándo ───────────────────────────────────────────────────────────────
 *
 * Revisa cada 10 minutos y devuelve lo que YA venció (hoy en Lima es posterior a `hasta`). No depende de una hora
 * exacta: si el servidor estuvo caído a la medianoche, la próxima revisión lo recupera. Y es seguro repetirlo: cada
 * traspaso se resuelve una sola vez (`regreso_estado`), y el lock por empresa evita que dos instancias trabajen la
 * misma a la vez.
 *
 * Mismo esquema de transacción que mantenimientoHistorial.worker.ts: RLS forzado, `set_config` dentro del client
 * del lock. Una empresa que falla no frena a las demás.
 */
import { env } from "../config/env";
import { logger } from "../config/logger";
import { capturarError } from "../config/sentry";
import { runSiPrimero, LOCK_IDS } from "../shared/utils/advisoryLock";
import { devolverUnidadesVencidas } from "../../modules/mantenimiento/mantenimiento.traspasos";
import { empresasConMantenimiento } from "./mantenimientoHistorial.worker";
import { publicarEventoTenant } from "./realtimeEvents.service";

/** Devuelve las unidades vencidas de las empresas con Mantenimiento. `soloEmpresas` deja a cada archivo de test en
 *  sus propias empresas. Devuelve cuántas unidades volvieron, se cancelaron o no se pudieron devolver. */
export async function correrRegresoDeUnidades(
  opciones: { soloEmpresas?: string[] } = {}
): Promise<{ devueltas: number; canceladas: number; noDevueltas: number }> {
  const total = { devueltas: 0, canceladas: 0, noDevueltas: 0 };
  const lista = opciones.soloEmpresas ?? (await empresasConMantenimiento());
  for (const tenantId of lista) {
    try {
      const r = await runSiPrimero(
        LOCK_IDS.mantenimientoTraspasos,
        async (client) => {
          await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
          return devolverUnidadesVencidas(client, tenantId);
        },
        // Un lock por empresa: trabajar una no hace que otra instancia se salte las demás.
        { clave: tenantId }
      );
      // undefined = otra instancia tiene el lock de ESTA empresa; esa la resuelve.
      if (!r) continue;
      total.devueltas += r.devueltas;
      total.canceladas += r.canceladas;
      total.noDevueltas += r.noDevueltas;
      if (r.devueltas || r.canceladas || r.noDevueltas) {
        logger.info({ tenantId, ...r }, "Regreso programado de unidades a su líder");
        // Los dos líderes con el celular abierto ven el cambio sin recargar.
        if (r.devueltas) await publicarEventoTenant(tenantId, "jornada.equipo_cambiado", {});
      }
    } catch (err) {
      logger.error({ err, tenantId }, "El regreso programado de unidades falló para una empresa");
      capturarError(err, { worker: "mantenimientoTraspasos", tenantId });
    }
  }
  return total;
}

setInterval(() => {
  correrRegresoDeUnidades().catch((err) => {
    logger.warn({ err }, "Error inesperado en el regreso programado de unidades");
    capturarError(err, { worker: "mantenimientoTraspasos" });
  });
}, env.mantenimientoTraspasosCheckIntervalMs).unref();
