// client/src/components/mantenimiento/BotonPdf.tsx
//
// Un botón que baja un PDF de resumen (fatiga, checklist) y avisa si no pudo.
import { useState } from "react";

export default function BotonPdf({
  etiqueta,
  onClick,
}: {
  etiqueta: string;
  onClick: () => Promise<void>;
}) {
  const [bajando, setBajando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  return (
    <span className="mt-3 inline-flex flex-col gap-1">
      <button
        type="button"
        disabled={bajando}
        onClick={() => {
          setBajando(true);
          setProblema(null);
          onClick()
            .catch((e: unknown) => setProblema(e instanceof Error ? e.message : "Error"))
            .finally(() => setBajando(false));
        }}
        className="min-h-[44px] sm:min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        {bajando ? "Preparando…" : etiqueta}
      </button>
      {problema && (
        <span role="alert" className="text-xs text-red-700">
          No se pudo descargar. {problema}
        </span>
      )}
    </span>
  );
}
