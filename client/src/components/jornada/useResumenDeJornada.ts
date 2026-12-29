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
  leerJornadaAbierta,
  lineasDelResumen,
  NADA_POR_ENVIAR,
  porEnviarDeHoy,
  type JornadaAbierta,
} from "./resumenDeJornada";
import { useTurnos } from "./useTurnos";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { listarPendientes, suscribirseACola } from "../../offline/offlineQueue";
import { useEnVivo } from "../comunes/useEnVivo";

export function useResumenDeJornada() {
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? "";
  const turnos = useTurnos();
  const [abierta, setAbierta] = useState<JornadaAbierta | null>(() => leerCopia(usuarioId));
  const [porEnviar, setPorEnviar] = useState(NADA_POR_ENVIAR);
  const [sinSenal, setSinSenal] = useState(false);
  // La del turno noche es la del día en que empezó (#813): la fecha la dice el servidor.
  const fecha = abierta?.fecha ?? diaEnLima(new Date());
  const jornada = abierta?.jornada ?? null;

  const recargar = useCallback(async () => {
    const [leida, cola] = await Promise.all([
      leerJornadaAbierta(),
      listarPendientes().catch(() => []),
    ]);
    setPorEnviar(porEnviarDeHoy(cola, new Date(), turnos));
    setSinSenal(leida === null);
    if (!leida) return;
    setAbierta(leida);
    guardarCopia(usuarioId, leida);
  }, [usuarioId, turnos]);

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
