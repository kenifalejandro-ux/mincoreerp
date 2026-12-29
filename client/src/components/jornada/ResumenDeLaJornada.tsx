// client/src/components/jornada/ResumenDeLaJornada.tsx
//
// «Resumen del día» (#774): lo que se llenó hoy, en pantalla (también sin señal), y el PDF único de la jornada.
import { Download, X } from "lucide-react";
import { useState } from "react";

import { CHIP_DE_RESUMEN, type LineaDeResumen } from "./resumenDeJornada";
import { bajarPdf } from "../mantenimiento/mantenimientoApi";

export default function ResumenDeLaJornada({
  fecha,
  lineas,
  sinSenal,
  faltaEnviar,
  onCerrar,
}: {
  fecha: string;
  lineas: LineaDeResumen[];
  sinSenal: boolean;
  faltaEnviar: boolean;
  onCerrar: () => void;
}) {
  const [bajando, setBajando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  const aviso = sinSenal
    ? "El PDF se descarga cuando vuelva la señal."
    : faltaEnviar
      ? "El PDF se descarga cuando se envíe lo guardado en tu teléfono."
      : null;

  const descargar = async () => {
    setBajando(true);
    setProblema(null);
    try {
      await bajarPdf(`/api/erp/jornada/pdf?fecha=${fecha}`, `jornada-${fecha}.pdf`);
    } catch (e) {
      setProblema(e instanceof Error ? e.message : "No se pudo descargar el PDF.");
    } finally {
      setBajando(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Resumen del día"
      className="fixed inset-0 z-50 flex flex-col bg-white text-slate-900"
    >
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <b className="flex-1 text-base">Resumen del día</b>
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar"
          className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200"
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4">
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200">
          {lineas.map((l) => (
            <li key={l.clave} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>{l.titulo}</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-right text-xs font-bold ${CHIP_DE_RESUMEN[l.color]}`}
              >
                {l.texto}
              </span>
            </li>
          ))}
        </ul>
        {problema && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900">
            {problema}
          </p>
        )}
      </div>
      <footer className="mx-auto w-full max-w-xl space-y-2 border-t border-slate-200 p-4">
        {aviso && <p className="text-sm text-slate-600">{aviso}</p>}
        <button
          type="button"
          onClick={descargar}
          disabled={!!aviso || bajando}
          className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#BADC1E] px-4 text-base font-bold text-[#0A1014] disabled:opacity-50"
        >
          <Download size={18} aria-hidden />
          {bajando ? "Descargando…" : "Descargar PDF"}
        </button>
      </footer>
    </div>
  );
}
