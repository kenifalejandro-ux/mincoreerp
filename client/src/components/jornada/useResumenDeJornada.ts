// client/src/components/jornada/useResumenDeJornada.ts
//
// El resumen de MI jornada de hoy, al día: se lee al abrir, con cada aviso en vivo y cuando cambia la cola del
// teléfono. Sin señal queda la última copia guardada.
import { useCallback, useEffect, useState } from "react";

import { conLoDelTelefono, leerEnElTelefono, leerNotas } from "./enElTelefono";
import { diaEnLima } from "./jornadaAcceso";
import {
  EVENTOS_DE_JORNADA,
  guardarCopia,
  jornadaCerrada,
  leerCopia,
  leerJornadaAbierta,
  lineasDelResumen,
  porEnviarDeHoy,
  type JornadaAbierta,
} from "./resumenDeJornada";
import { useTurnos } from "./useTurnos";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { listarPendientes, suscribirseACola, type EntradaCola } from "../../offline/offlineQueue";
import { useEnVivo } from "../comunes/useEnVivo";

export function useResumenDeJornada() {
  const { usuario } = useAuth();
  const usuarioId = usuario?.id ?? "";
  const turnos = useTurnos();
  const [abierta, setAbierta] = useState<JornadaAbierta | null>(() => leerCopia(usuarioId));
  const [cola, setCola] = useState<EntradaCola[]>([]);
  const [sinSenal, setSinSenal] = useState(false);
  // La del turno noche es la del día en que empezó (#813): la fecha la dice el servidor.
  const fecha = abierta?.fecha ?? diaEnLima(new Date());
  const jornada = abierta?.jornada ?? null;

  const recargar = useCallback(async () => {
    // Lo recién guardado en el teléfono se ve ya, sin esperar al servidor. Lo que salió de la cola se quita después
    // de leerlo de vuelta: así no parece «Pendiente» entre que se envía y que se lee.
    const desde = Date.now();
    const pendientes = await listarPendientes().catch(() => []);
    const siguen = new Set(pendientes.map((e) => e.clienteUuid));
    setCola((antes) => [...antes.filter((e) => !siguen.has(e.clienteUuid)), ...pendientes]);
    const leida = await leerJornadaAbierta();
    setSinSenal(leida === null);
    if (!leida) return;
    setCola((antes) => antes.filter((e) => siguen.has(e.clienteUuid) || e.creadoEn >= desde));
    setAbierta(leida);
    guardarCopia(usuarioId, leida);
  }, [usuarioId]);

  // La cola avisa al suscribirse (primera lectura) y cada vez que algo entra o sale de ella.
  useEffect(() => suscribirseACola(() => void recargar()), [recargar]);
  useEnVivo(EVENTOS_DE_JORNADA, recargar);

  const porEnviar = porEnviarDeHoy(cola, new Date(), turnos);
  const telefono = leerEnElTelefono(cola, leerNotas(usuarioId));
  const lineas = lineasDelResumen({
    jornada,
    porEnviar,
    telefono,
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
    /** Mi fatiga y mis checklists: lo último que se leyó más lo que sigue en el teléfono. */
    registros: conLoDelTelefono(jornada, telefono),
    /** Los IPERC llenados sin señal que faltan enviar. */
    ipercsPorEnviar: telefono.ipercs,
    turnos,
    recargar,
  };
}
