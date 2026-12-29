// client/src/components/jornada/useTurnos.ts
//
// Los turnos que puso la empresa (#813), al día: se leen al abrir y cuando el administrador los cambia. Sin señal
// queda la última copia del teléfono; sin copia, ninguno (la jornada dura 16 horas).
import { useCallback, useEffect, useState } from "react";

import type { Turno } from "./jornadaTurnos";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import { useEnVivo } from "../comunes/useEnVivo";

export const EVENTOS_DE_TURNOS = ["jornada.turnos_cambiados"] as const;

const clave = (usuarioId: string) => `mincore.turnos.${usuarioId}`;

function copia(usuarioId: string): Turno[] {
  try {
    const leido = JSON.parse(localStorage.getItem(clave(usuarioId)) ?? "[]");
    return Array.isArray(leido) ? leido : [];
  } catch {
    return [];
  }
}

export function useTurnos(): Turno[] {
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? "";
  const [turnos, setTurnos] = useState<Turno[]>(() => copia(usuarioId));

  const recargar = useCallback(async () => {
    try {
      const res = await apiFetch("/api/erp/jornada/turnos");
      if (!res.ok) return;
      const cuerpo = await res.json();
      if (!Array.isArray(cuerpo.data)) return;
      setTurnos(cuerpo.data);
      localStorage.setItem(clave(usuarioId), JSON.stringify(cuerpo.data));
    } catch {
      // Sin señal o sin espacio: queda lo que había.
    }
  }, [usuarioId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
  }, [recargar]);
  useEnVivo(EVENTOS_DE_TURNOS, recargar);
  return turnos;
}
