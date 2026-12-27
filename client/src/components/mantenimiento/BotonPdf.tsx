// client/src/components/mantenimiento/BotonPdf.tsx
//
// Un botón que baja un PDF de resumen (fatiga, checklist) y avisa si no pudo.
import { useState } from "react";

export default function BotonPdf({
  etiqueta,
  onClick,
  enFila = false,
}: {
  etiqueta: string;
  onClick: () => Promise<void>;
  /** Al lado de otros controles: sin el margen de arriba, para que quede a su misma altura. */
  enFila?: boolean;
}) {
  const [bajando, setBajando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);
  return (
    <span className={`inline-flex flex-col gap-1 ${enFila ? "" : "mt-3"}`}>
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
