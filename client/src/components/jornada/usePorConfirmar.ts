// client/src/components/jornada/usePorConfirmar.ts
//
// Lo que el líder de mina tiene por confirmar (#778), al día: se lee al abrir, con cada aviso en vivo y al irse o volver
// la señal. Sin señal queda lo último que se leyó, y `sinSenal` apaga los botones: una decisión no se guarda en el teléfono.
import { useCallback, useEffect, useRef, useState } from "react";

import {
  EVENTOS_POR_CONFIRMAR,
  leerPorConfirmar,
  leerSiTieneEquipo,
  NADA_POR_CONFIRMAR,
  type PorConfirmar,
  type QueConfirma,
} from "./porConfirmar";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo } from "../../modules/tieneModulo";
import { puedeAutorizarSalida } from "../checklists/registro";
import { useEnVivo } from "../comunes/useEnVivo";
import { usePuedeEscribir } from "../comunes/usePuedeEscribir";

export function usePorConfirmar() {
  const { usuario } = useAuth();
  const lider = esLider(usuario?.rol);
  const miId = usuario?.id;
  const escribeChecklists = usePuedeEscribir("checklists");
  const escribeIperc = usePuedeEscribir("iperc");
  const salidas = lider && escribeChecklists && puedeAutorizarSalida(usuario);
  const fatigas = lider && tieneModulo(usuario, "fatiga") && tieneModulo(usuario, "firmas");
  const ipercs = lider && escribeIperc && tieneModulo(usuario, "iperc");
  const checklists = lider && tieneModulo(usuario, "checklists") && tieneModulo(usuario, "firmas");
  const ordenes = lider && tieneModulo(usuario, "ordenes_trabajo");
  const activo = salidas || fatigas || ipercs || checklists || ordenes;

  const [lista, setLista] = useState<PorConfirmar | null>(null);
  const [sinSenal, setSinSenal] = useState(false);
  const [sinEquipo, setSinEquipo] = useState(false);
  // Solo vale la última lectura pedida: una respuesta lenta de antes no devuelve algo ya confirmado.
  const ultima = useRef(0);

  const recargar = useCallback(async () => {
    if (!activo) return;
    const esta = ++ultima.current;
    const que: QueConfirma = { salidas, fatigas, ipercs, checklists, ordenes };
    const [leida, conEquipo] = await Promise.all([
      leerPorConfirmar(que, miId),
      leerSiTieneEquipo(),
    ]);
    if (esta !== ultima.current) return;
    setSinSenal(leida === null);
    if (leida) setLista(leida);
    if (conEquipo !== null) setSinEquipo(!conEquipo);
  }, [activo, salidas, fatigas, ipercs, checklists, ordenes, miId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
    const alCambiarLaRed = () => void recargar();
    window.addEventListener("online", alCambiarLaRed);
    window.addEventListener("offline", alCambiarLaRed);
    return () => {
      window.removeEventListener("online", alCambiarLaRed);
      window.removeEventListener("offline", alCambiarLaRed);
    };
  }, [recargar]);
  useEnVivo(EVENTOS_POR_CONFIRMAR, recargar);

  // Sin nada que pueda confirmar (por ejemplo, una empresa sin firmas), la pantalla solo muestra quién no conduce hoy.
  return { activo, lista: activo ? lista : NADA_POR_CONFIRMAR, sinSenal, sinEquipo, recargar };
}
