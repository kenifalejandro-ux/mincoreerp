// client/src/components/jornada/useResumenDeJornada.ts
//
// El resumen de MI jornada de hoy, al día: se lee al abrir, con cada aviso en vivo y cuando cambia la cola del
// teléfono. Sin señal queda la última copia guardada.
import { useCallback, useEffect, useState } from "react";

import { diaEnLima } from "./jornadaAcceso";
import {
  EVENTOS_DE_JORNADA,
  guardarCopia,
  jornadaCerrada,
  leerCopia,
  leerJornadas,
  lineasDelResumen,
  NADA_POR_ENVIAR,
  porEnviarDeHoy,
  type JornadaDelDia,
} from "./resumenDeJornada";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { listarPendientes, suscribirseACola } from "../../offline/offlineQueue";
import { useEnVivo } from "../comunes/useEnVivo";

export function useResumenDeJornada() {
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? "";
  const fecha = diaEnLima(new Date());
  const [jornada, setJornada] = useState<JornadaDelDia | null>(() => leerCopia(usuarioId, fecha));
  const [porEnviar, setPorEnviar] = useState(NADA_POR_ENVIAR);
  const [sinSenal, setSinSenal] = useState(false);

  const recargar = useCallback(async () => {
    const [leidas, cola] = await Promise.all([
      leerJornadas(fecha),
      listarPendientes().catch(() => []),
    ]);
    setPorEnviar(porEnviarDeHoy(cola));
    setSinSenal(leidas === null);
    if (!leidas) return;
    const mia = leidas.find((j) => j.usuario_id === usuarioId) ?? null;
    setJornada(mia);
    guardarCopia(usuarioId, fecha, mia);
  }, [fecha, usuarioId]);

  // La cola avisa al suscribirse (primera lectura) y cada vez que algo entra o sale de ella.
  useEffect(() => suscribirseACola(() => void recargar()), [recargar]);
  useEnVivo(EVENTOS_DE_JORNADA, recargar);

  const lineas = lineasDelResumen({
    jornada,
    porEnviar,
    propio: true,
    con: {
      fatiga: tieneModulo(usuario, "fatiga"),
      checklists: tieneModulo(usuario, "checklists"),
      iperc: tieneModulo(usuario, "iperc"),
    },
  });
  return {
    fecha,
    lineas,
    cerrada: jornadaCerrada(lineas),
    /** El PDF lo arma el servidor: necesita señal y que no quede nada por enviar. */
    faltaEnviar: porEnviar.fatiga || porEnviar.checklist || porEnviar.iperc,
    sinSenal,
    recargar,
  };
}
