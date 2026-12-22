// client/src/components/mantenimiento/TraspasoDeUnidades.tsx
//
// El cuadro que pide el MOTIVO antes de pasar unidades de un líder a otro (#740). El motivo es libre: se sugieren
// los de siempre (descanso, vacaciones, cambio de turno, rotación de personal) y los que la empresa ya usó.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { diaDeRegreso, hoyEnLima, motivosSugeridos } from "./repartoDeUnidades";

export default function TraspasoDeUnidades({
  titulo,
  detalle,
  motivosUsados,
  puedeConfirmar = true,
  textoDeConfirmar,
  onConfirmar,
  onCerrar,
  children,
}: {
  titulo: string;
  detalle: string;
  motivosUsados: readonly string[];
  puedeConfirmar?: boolean;
  textoDeConfirmar: string;
  /** `hasta` = último día con el líder temporal; nulo = traspaso definitivo. */
  onConfirmar: (motivo: string, hasta: string | null) => Promise<void>;
  onCerrar: () => void;
  /** Campos extra encima del motivo (por ejemplo, de qué líder a cuál). */
  children?: ReactNode;
}) {
  const [motivo, setMotivo] = useState("");
  const [temporal, setTemporal] = useState(false);
  const [hasta, setHasta] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const sugeridos = motivosSugeridos(motivosUsados);

  useEffect(() => {
    if (!children) campo.current?.focus();
    const alTeclear = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onCerrar, children]);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    if (!motivo.trim()) return setError("Indica el motivo del cambio.");
    if (temporal && !hasta) return setError("Indica hasta qué día se queda con este líder.");
    if (temporal && hasta < hoyEnLima())
      return setError("La fecha de regreso no puede ser anterior a hoy.");
    setError(null);
    setGuardando(true);
    try {
      await onConfirmar(motivo.trim(), temporal ? hasta : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo pasar las unidades.");
      setGuardando(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center bg-slate-900/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="traspaso-titulo"
        onSubmit={enviar}
        className="w-full max-w-[480px] overflow-hidden rounded-[13px] bg-white shadow-xl"
      >
        <header className="border-b border-slate-200 px-[22px] pt-5 pb-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
            Unidades y líderes
          </p>
          <h2 id="traspaso-titulo" className="mt-1 text-[19px] font-semibold text-slate-900">
            {titulo}
          </h2>
        </header>
        <div className="p-[22px] space-y-3">
          <p className="text-sm text-slate-600">{detalle}</p>
          {children}
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500">
            Motivo del cambio
            <input
              ref={campo}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={120}
              list="traspaso-motivos"
              autoComplete="off"
              placeholder="Ej. Descanso, vacaciones, cambio de turno..."
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#84cc16]"
            />
            <datalist id="traspaso-motivos">
              {sugeridos.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <div className="flex flex-wrap gap-1.5" aria-label="Motivos sugeridos">
            {sugeridos.slice(0, 6).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMotivo(m)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                {m}
              </button>
            ))}
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={temporal}
                onChange={(e) => setTemporal(e.target.checked)}
              />
              Es temporal: vuelven solas al líder anterior
            </label>
            {temporal && (
              <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500">
                Hasta el (último día con este líder)
                <input
                  type="date"
                  value={hasta}
                  min={hoyEnLima()}
                  onChange={(e) => setHasta(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#84cc16]"
                />
                {hasta && (
                  <span className="text-xs font-medium text-slate-600">
                    Vuelven el {diaDeRegreso(hasta)} de madrugada. Si antes las mueves a mano, ya no
                    vuelven solas.
                  </span>
                )}
              </label>
            )}
          </div>
          {error && (
            <p
              role="alert"
              className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
            >
              {error}
            </p>
          )}
        </div>
        <footer className="flex justify-end gap-2 border-t border-slate-200 px-[22px] py-3.5">
          <button
            type="button"
            onClick={onCerrar}
            className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando || !puedeConfirmar}
            className="h-10 px-4 rounded-lg bg-[#BADC1E] text-[#0A1014] text-sm font-semibold hover:brightness-95 disabled:opacity-60"
          >
            {guardando ? "Guardando…" : textoDeConfirmar}
          </button>
        </footer>
      </form>
    </div>
  );
}
