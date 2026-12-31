// client/src/components/jornada/FatigaPorFirmar.tsx
//
// La fatiga de hoy que quedó sin la firma de quien la llenó: sin señal no se puede firmar al enviarla, así que se firma
// después desde «Mi jornada».
import { useState } from "react";

import { firmaDeFatigaEsNueva, marcarFirmaDeFatigaVista } from "./novedadFirmaDeFatiga";
import FirmaDigital from "../firmas/FirmaDigital";

export default function FatigaPorFirmar({
  id,
  hora,
  onFirmada,
}: {
  id: number;
  hora: string;
  onFirmada: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const [esNueva, setEsNueva] = useState(firmaDeFatigaEsNueva);
  const alternar = () => {
    marcarFirmaDeFatigaVista();
    setEsNueva(false);
    setAbierta(!abierta);
  };
  return (
    <section
      aria-label="Fatiga por firmar"
      className="rounded-2xl border border-amber-300 bg-white px-4 py-3 text-sm shadow-sm"
    >
      <b className="block text-slate-900">Falta tu firma en la fatiga</b>
      <span className="text-xs text-slate-500">La llenaste hoy a las {hora}</span>
      <div className="mt-2">
        <button
          type="button"
          aria-expanded={abierta}
          onClick={alternar}
          className="flex min-h-[44px] items-center rounded-xl border border-slate-300 px-3 text-sm font-semibold"
        >
          {abierta ? "Ocultar la firma de la fatiga" : "Firmar la fatiga"}
          {esNueva && (
            <span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
              Nuevo
            </span>
          )}
        </button>
        {abierta && (
          <div className="mt-2">
            <FirmaDigital registroTipo="fatiga" registroId={String(id)} onFirmado={onFirmada} />
          </div>
        )}
      </div>
    </section>
  );
}
