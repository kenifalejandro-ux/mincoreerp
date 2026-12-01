// client/src/components/mantenimiento/useListaDelPanel.ts
//
// Una lista del panel de un equipo (servicios, lecturas): se pide con señal, se vuelve a pedir cada vez que el
// panel se relee y dice si lo que se ve todavía es lo anterior.
import { useEffect, useRef, useState } from "react";

import type { EquipoConPlan } from "./planesPreventivo";

export function useListaDelPanel<T>(
  /** Cada vez que el panel se relee llega otro objeto. */
  equipo: EquipoConPlan,
  actualizando: boolean,
  /** Estable entre dibujados (una función del módulo). */
  pedir: (equipoId: number) => Promise<T[]>
) {
  const [leido, setLeido] = useState<{
    /** De qué lectura del panel son las filas; vacío mientras se reintenta. */
    de?: EquipoConPlan;
    filas?: T[];
    fallo?: boolean;
  } | null>(null);
  const [intento, setIntento] = useState(0);
  const seccion = useRef<HTMLElement>(null);

  useEffect(() => {
    // La respuesta de un pedido ya reemplazado no pisa a la nueva.
    let vigente = true;
    pedir(equipo.equipo_id).then(
      (filas) => vigente && setLeido({ de: equipo, filas }),
      () => vigente && setLeido((antes) => ({ de: equipo, filas: antes?.filas, fallo: true }))
    );
    return () => {
      vigente = false;
    };
  }, [equipo, intento, pedir]);

  return {
    seccion,
    filas: leido?.filas,
    fallo: leido?.fallo ?? false,
    releyendo: actualizando || (!leido?.fallo && leido?.de !== equipo),
    reintentar: () => {
      // El botón desaparece: el foco se queda en la sección.
      seccion.current?.focus();
      setLeido((l) => l && { filas: l.filas });
      setIntento((n) => n + 1);
    },
  };
}
