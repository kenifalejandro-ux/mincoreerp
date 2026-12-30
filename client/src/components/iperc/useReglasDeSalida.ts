// client/src/components/iperc/useReglasDeSalida.ts
//
// Las reglas de salida de la empresa (#817), al día: se leen al abrir y cuando el administrador las cambia. Sin señal
// queda la última copia del teléfono; sin copia, lo de fábrica. Al enviar, el resultado que vale es el del servidor.
import { useCallback, useEffect, useState } from "react";

import type { ReglasDeSalida } from "./salida";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import { useEnVivo } from "../comunes/useEnVivo";

export const EVENTOS_DE_REGLAS = ["iperc.reglas_salida_cambiadas"] as const;

const clave = (usuarioId: string) => `mincore.reglasSalida.${usuarioId}`;

function copia(usuarioId: string): ReglasDeSalida | null {
  try {
    const leido = JSON.parse(localStorage.getItem(clave(usuarioId)) ?? "null");
    return leido && typeof leido === "object" ? leido : null;
  } catch {
    return null;
  }
}

/** `reglas` es null mientras no se hayan podido leer nunca en este teléfono. */
export function useReglasDeSalida() {
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? "";
  const [reglas, setReglas] = useState<ReglasDeSalida | null>(() => copia(usuarioId));

  const recargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/erp/iperc/reglas-salida");
      if (!res.ok) return;
      const cuerpo = await res.json();
      if (!cuerpo.reglas) return;
      setReglas(cuerpo.reglas);
      localStorage.setItem(clave(usuarioId), JSON.stringify(cuerpo.reglas));
    } catch {
      // Sin señal o sin espacio: queda lo que había.
    }
  }, [usuarioId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
  }, [recargar]);
  useEnVivo(EVENTOS_DE_REGLAS, recargar);
  return { reglas, recargar };
}
