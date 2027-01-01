/** src/server/shared/utils/llenadoSinSenal.ts
 *
 * La hora de lo que se llenó sin señal. El celular lo guarda en su cola y, al enviarlo, dice HACE CUÁNTO se llenó (no su
 * hora): un teléfono con el reloj adelantado o atrasado no cambia la hora del registro.
 *
 * Nunca rechaza nada: un dato raro se ignora y vale la hora de llegada, como antes. Un 4xx haría que la cola descarte el
 * registro, y lo que se llenó en la mina no se pierde por una hora.
 */
import type { Request } from "express";

/** La misma que pone client/src/offline/offlineSync.ts. */
export const CABECERA_LLENADO_HACE = "x-llenado-hace-ms";

/** Más atrás que esto no se acepta: el reloj del teléfono cambió entremedio o el dato no es de fiar. */
export const DIAS_SIN_SENAL = 7;
const MAXIMO_MS = DIAS_SIN_SENAL * 24 * 60 * 60_000;

/** Cuándo se llenó, si vino de la cola sin señal; null = se envió en el momento. */
export function llenadoSinSenal(req: Request, ahora = Date.now()): Date | null {
  const valor = req.get(CABECERA_LLENADO_HACE);
  if (!valor || !/^\d{1,12}$/.test(valor)) return null;
  const hace = Number(valor);
  return hace > 0 && hace <= MAXIMO_MS ? new Date(ahora - hace) : null;
}

/** Condición SQL: el registro `t` LLEGÓ en los últimos `intervalo` (lo que espera una firma o una respuesta). Por la llegada
 *  y no por el llenado: lo que llegó tarde tiene el mismo plazo que lo demás. La primera parte no cambia el resultado: deja
 *  que la base salte las particiones viejas. */
export const llegoHaceMenosDe = (t: string, intervalo: `${number} days` | `${number} hours`) => `
  (${t}.creado_en >= now() - interval '${intervalo}' - interval '${DIAS_SIN_SENAL} days'
   AND COALESCE(${t}.recibido_en, ${t}.creado_en) >= now() - interval '${intervalo}')`;
