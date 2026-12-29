// client/src/components/jornada/CierreDeJornada.tsx
//
// Los dos últimos pasos de «Mi jornada»: el IPERC y el resumen del día (#774). Son filas de la misma lista, como en
// la maqueta del celular.
import { Check, ChevronRight } from "lucide-react";

import { resumenEsNuevo } from "./novedadResumen";
import { CHIP_DE_RESUMEN, irAlIperc, type LineaDeResumen } from "./resumenDeJornada";

function Numero({ n, hecho }: { n: number; hecho: boolean }) {
  return (
    <span
      className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${
        hecho ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"
      }`}
    >
      {hecho ? <Check size={16} aria-hidden /> : n}
    </span>
  );
}

const FILA =
  "grid min-h-[68px] w-full grid-cols-[32px_1fr_auto_18px] items-center gap-3 border-t border-slate-200 px-4 py-3 text-left disabled:opacity-60";

export default function CierreDeJornada({
  desde,
  lineas,
  cerrada,
  onVerResumen,
}: {
  /** El número del primero de estos pasos. */
  desde: number;
  lineas: LineaDeResumen[];
  cerrada: boolean;
  onVerResumen: () => void;
}) {
  const iperc = lineas.find((l) => l.clave === "iperc");
  return (
    <>
      {iperc && (
        <button type="button" onClick={irAlIperc} aria-label="IPERC" className={FILA}>
          <Numero n={desde} hecho={iperc.color === "g"} />
          <span className="min-w-0">
            <b className="block text-[15px] text-slate-900">IPERC</b>
            <span className="block text-xs text-slate-500">De la tarea de hoy</span>
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${CHIP_DE_RESUMEN[iperc.color]}`}
          >
            {iperc.texto}
          </span>
          <ChevronRight size={18} className="text-slate-400" aria-hidden />
        </button>
      )}
      <button
        type="button"
        onClick={onVerResumen}
        disabled={!cerrada}
        aria-label="Resumen del día"
        className={FILA}
      >
        <Numero n={desde + (iperc ? 1 : 0)} hecho={false} />
        <span className="min-w-0">
          <b className="block text-[15px] text-slate-900">
            Resumen del día
            {resumenEsNuevo() && (
              <span className="ml-1.5 rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                Nuevo
              </span>
            )}
          </b>
          <span className="block text-xs text-slate-500">
            {cerrada ? "Listo para descargar" : "Al terminar lo anterior"}
          </span>
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${CHIP_DE_RESUMEN[cerrada ? "g" : "m"]}`}
        >
          {cerrada ? "Listo" : "Al terminar"}
        </span>
        <ChevronRight size={18} className="text-slate-400" aria-hidden />
      </button>
    </>
  );
}
