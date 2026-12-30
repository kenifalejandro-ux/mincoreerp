// client/src/components/iperc/useUltimos.ts
//
// Lo que la persona registró la última vez en cada tarea (#836), guardado en el teléfono para usarlo también sin señal.
import { useCallback, useEffect, useState } from "react";

import {
  EVENTOS_DE_IPERC,
  EVENTOS_DE_LINEA_BASE,
  juntarUltimos,
  leerUltimos,
  type UltimoRegistro,
} from "./ipercCelular";
import { useAuth } from "../../context/AuthContext";
import { useEnVivo } from "../comunes/useEnVivo";

const EVENTOS = [...EVENTOS_DE_IPERC, ...EVENTOS_DE_LINEA_BASE] as const;
const clave = (usuarioId: string) => `mincore.ipercUltimos.${usuarioId}`;

function copia(usuarioId: string): UltimoRegistro[] {
  try {
    const leido = JSON.parse(localStorage.getItem(clave(usuarioId)) ?? "[]");
    return Array.isArray(leido) ? leido : [];
  } catch {
    return [];
  }
}

function guardar(usuarioId: string, lista: UltimoRegistro[]) {
  try {
    localStorage.setItem(clave(usuarioId), JSON.stringify(lista));
  } catch {
    // Sin espacio en el teléfono: se llena todo, como siempre.
  }
}

/** Solo el conductor de mina reutiliza: para los demás no se pide nada. */
export function useUltimos() {
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? "";
  const activo = usuario?.rol === "conductor_mina";
  const [ultimos, setUltimos] = useState<UltimoRegistro[]>(() => copia(usuarioId));

  const recargar = useCallback(async () => {
    if (!activo) return;
    const delServidor = await leerUltimos();
    if (!delServidor) return;
    const juntos = juntarUltimos(delServidor, copia(usuarioId));
    guardar(usuarioId, juntos);
    setUltimos(juntos);
  }, [activo, usuarioId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
  }, [recargar]);
  useEnVivo(EVENTOS, recargar);

  /** Al enviar: queda como «la última» de esa tarea, también si todavía está en la cola. */
  const recordar = useCallback(
    (u: UltimoRegistro) => {
      const lista = [...copia(usuarioId).filter((x) => x.lineaBaseId !== u.lineaBaseId), u];
      guardar(usuarioId, lista);
      setUltimos(lista);
    },
    [usuarioId]
  );

  return { ultimos, recordar };
}
