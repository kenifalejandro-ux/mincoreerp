// client/src/components/comunes/useEnVivo.ts
//
// Una lista que se actualiza sola: lo que otra persona registra, aprueba, rechaza o borra se ve sin recargar la página.
// El camino rápido es el canal en vivo del servidor (`publicarEventoTenant`), sobre la conexión compartida de
// streamDeAlertas.ts. No puede depender solo de que esa conexión haya sobrevivido (mismo criterio que la campanita): también
// se vuelve a leer al regresar a la pestaña y cada minuto mientras está a la vista.
import { useEffect, useRef } from "react";

import { suscribirseAEventos } from "../combustible/streamDeAlertas";

const REPASO_MS = 60_000;

/** `eventos` tiene que ser una constante fuera del componente. `recargar` no debe vaciar lo que ya se ve si falla. */
export function useEnVivo(eventos: readonly string[], recargar: () => Promise<unknown>) {
  const ultima = useRef(recargar);
  useEffect(() => {
    ultima.current = recargar;
  });
  useEffect(() => {
    // Sin red se queda lo último que se leyó.
    const leer = () => void ultima.current().catch(() => undefined);
    const siSeVe = () => {
      if (document.visibilityState === "visible") leer();
    };
    const darDeBaja = suscribirseAEventos(eventos, leer);
    document.addEventListener("visibilitychange", siSeVe);
    const repaso = window.setInterval(siSeVe, REPASO_MS);
    return () => {
      darDeBaja();
      document.removeEventListener("visibilitychange", siSeVe);
      window.clearInterval(repaso);
    };
  }, [eventos]);
}
