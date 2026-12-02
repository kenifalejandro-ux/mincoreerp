// client/src/components/mantenimiento/useHoyEnLima.ts
//
// El día de hoy en Lima, que se corrige solo: si la pantalla queda abierta pasada la medianoche, o la persona vuelve
// a ella después de mucho rato, «hoy» pasa al día nuevo y el calendario se vuelve a armar. Se revisa cada medio
// minuto y al volver a la pestaña o a la ventana.
import { useEffect, useState } from "react";

import { hoyEnLima } from "./calendarioPreventivo";

const CADA_CUANTO_MS = 30_000;

export function useHoyEnLima() {
  const [hoy, setHoy] = useState(hoyEnLima);
  useEffect(() => {
    const revisar = () =>
      setHoy((actual) => {
        const ahora = hoyEnLima();
        return ahora === actual ? actual : ahora;
      });
    const reloj = window.setInterval(revisar, CADA_CUANTO_MS);
    const alVolver = () => document.visibilityState === "visible" && revisar();
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", revisar);
    return () => {
      window.clearInterval(reloj);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", revisar);
    };
  }, []);
  return hoy;
}
