// client/src/components/jornada/OrdenesPorFirmar.tsx
//
// El aviso de «Mi jornada» a quien llenó un checklist con falla: la orden de trabajo que nació de él espera su firma, y sin
// ella el taller no puede completarla. Firmar necesita señal: sin ella el botón se apaga y el aviso lo dice.
import { PenLine, Wrench } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { marcarOrdenPorFirmarVista, ordenPorFirmarEsNueva } from "./novedadOrdenesDeMina";
import {
  EVENTOS_DE_ORDENES,
  leerOrdenesPorFirmar,
  unidadDeLaOrden,
  type OrdenPorFirmar,
} from "./ordenesDeMina";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { useEnVivo } from "../comunes/useEnVivo";
import FirmaDigital from "../firmas/FirmaDigital";

export default function OrdenesPorFirmar() {
  const { usuario } = useAuth();
  const conOrdenes = tieneModulo(usuario, "ordenes_trabajo");
  const puedeFirmar = tieneModulo(usuario, "firmas");
  const [ordenes, setOrdenes] = useState<OrdenPorFirmar[]>([]);
  const [sinSenal, setSinSenal] = useState(false);
  const [firmando, setFirmando] = useState<number | null>(null);
  const [firmada, setFirmada] = useState<string | null>(null);
  const [esNueva, setEsNueva] = useState(ordenPorFirmarEsNueva);

  const recargar = useCallback(async () => {
    if (!conOrdenes) return;
    const leidas = await leerOrdenesPorFirmar();
    setSinSenal(leidas === null);
    if (leidas) setOrdenes(leidas);
  }, [conOrdenes]);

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
  useEnVivo(EVENTOS_DE_ORDENES, recargar);

  if (ordenes.length === 0 && !firmada) return null;
  return (
    <section aria-label="Órdenes de trabajo por firmar" className="space-y-2">
      {firmada && (
        <p
          role="status"
          className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold break-words text-emerald-900"
        >
          Firmaste la orden de {firmada}.
        </p>
      )}
      {ordenes.map((o) => (
        <article
          key={o.id}
          className="rounded-2xl border border-amber-300 bg-white px-4 py-3 text-sm shadow-sm"
        >
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
              <Wrench size={20} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-[15px] break-words text-slate-900">
                Falta tu firma en la orden de {/* La placa no se parte en dos líneas. */}
                <span className="inline-block max-w-full">{unidadDeLaOrden(o)}</span>
                {esNueva && (
                  <span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold text-white uppercase">
                    Nuevo
                  </span>
                )}
              </b>
              <span className="block text-xs break-words text-slate-500">
                Orden #{o.id} · {o.titulo}
              </span>
              <span className="mt-1 block text-xs text-slate-500">
                Confirma la falla que marcaste: sin tu firma el taller no puede completarla.
              </span>
            </span>
          </div>
          {!puedeFirmar ? (
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-amber-900">
              Para firmar necesitas el módulo Firmas. Pídelo al administrador.
            </p>
          ) : (
            <>
              {sinSenal && (
                <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-amber-900">
                  Necesitas señal para firmar. El botón se activa solo al volver.
                </p>
              )}
              <button
                type="button"
                disabled={sinSenal && firmando !== o.id}
                aria-expanded={firmando === o.id}
                aria-label={
                  firmando === o.id ? undefined : `Firmar la orden de ${unidadDeLaOrden(o)}`
                }
                onClick={() => {
                  marcarOrdenPorFirmarVista();
                  setEsNueva(false);
                  setFirmada(null);
                  setFirmando(firmando === o.id ? null : o.id);
                }}
                className={`mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 font-bold disabled:opacity-50 ${
                  firmando === o.id
                    ? "border border-slate-300 text-slate-700"
                    : "bg-[#BADC1E] text-[#0A1014]"
                }`}
              >
                {firmando === o.id ? (
                  "Ocultar la firma"
                ) : (
                  <>
                    <PenLine size={16} aria-hidden />
                    Firmar la orden
                  </>
                )}
              </button>
              {firmando === o.id && (
                <div className="mt-3">
                  <FirmaDigital
                    registroTipo="ot_confirmacion_conductor"
                    registroId={String(o.id)}
                    onFirmado={() => {
                      setFirmando(null);
                      setFirmada(unidadDeLaOrden(o));
                      void recargar();
                    }}
                  />
                </div>
              )}
            </>
          )}
        </article>
      ))}
    </section>
  );
}
