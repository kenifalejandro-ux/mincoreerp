// client/src/components/iperc/useReglasDeSalida.ts
//
// Las reglas de salida de la empresa (#817), al día: se leen al abrir y cuando el administrador las cambia. Sin señal
// queda la última copia del teléfono; sin copia, lo de fábrica. Al enviar, el resultado que vale es el del servidor.
import { useCallback, useEffect, useState } from "react";

import { bajarReglas, copiaDeReglas } from "./copiaDeIperc";
import type { ReglasDeSalida } from "./salida";
import { useAuth } from "../../context/AuthContext";
import { useEnVivo } from "../comunes/useEnVivo";

export const EVENTOS_DE_REGLAS = ["iperc.reglas_salida_cambiadas"] as const;

/** `reglas` es null mientras no se hayan podido leer nunca en este teléfono. */
export function useReglasDeSalida() {
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? "";
  const [reglas, setReglas] = useState<ReglasDeSalida | null>(() => copiaDeReglas(usuarioId));

  const recargar = useCallback(async () => {
    // Sin señal queda lo que había.
    const leidas = await bajarReglas(usuarioId);
    if (leidas) setReglas(leidas);
  }, [usuarioId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
  }, [recargar]);
  useEnVivo(EVENTOS_DE_REGLAS, recargar);
  return { reglas, recargar };
}
