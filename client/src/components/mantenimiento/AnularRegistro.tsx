// client/src/components/mantenimiento/AnularRegistro.tsx
//
// Anular un registro con su motivo (obligatorio). Nada se borra: queda en el historial. Se hace con señal.
import { useEffect, useRef, useState, type FormEvent } from "react";

import { MOTIVO_MAXIMO, problemaDelMotivo } from "./formularioEquipo";
import { useFocoDentro } from "./useFocoDentro";

export default function AnularRegistro({
  de,
  titulo,
  explicacion,
  anular,
  onAnulado,
  onRechazado,
  onCerrar,
}: {
  /** De quién es (la placa). */
  de: string;
  /** También es el texto del botón («Anular servicio», «Anular lectura»). */
  titulo: string;
  explicacion: string;
  anular: (motivo: string) => Promise<unknown>;
  onAnulado: () => void;
  /** El servidor no aceptó: lo de atrás se relee (otra persona pudo cambiarlo). */
  onRechazado: () => void;
  onCerrar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enviando = useRef(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const ventana = useFocoDentro<HTMLFormElement>();
  const alCerrar = useRef(onCerrar);
  useEffect(() => {
    alCerrar.current = onCerrar;
  });

  // Al abrir el foco entra al motivo; al cerrar vuelve al botón que lo abrió.
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    campo.current?.focus();
    const alTeclear = (e: KeyboardEvent) => e.key === "Escape" && alCerrar.current();
    window.addEventListener("keydown", alTeclear);
    return () => {
      window.removeEventListener("keydown", alTeclear);
      anterior?.focus?.();
    };
  }, []);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando.current) return;
    const problema = problemaDelMotivo(motivo);
    if (problema) return setError(problema);
    setError(null);
    enviando.current = true;
    setGuardando(true);
    try {
      await anular(motivo.trim());
      onAnulado();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo anular.");
      // Sin señal no hay nada que releer.
      if (!(err instanceof Error && err.cause instanceof TypeError)) onRechazado();
    } finally {
      enviando.current = false;
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-900/60 p-2 sm:p-4">
      <form
        ref={ventana}
        role="dialog"
        aria-modal="true"
        aria-labelledby="anular-registro-titulo"
        onSubmit={enviar}
        noValidate
        className="flex max-h-[94vh] w-full max-w-[460px] flex-col overflow-hidden rounded-[13px] bg-white shadow-xl"
      >
        <header className="border-b border-slate-200 px-4 pb-4 pt-5 sm:px-[22px]">
          <p className="break-words text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
            {de}
          </p>
          <h2 id="anular-registro-titulo" className="mt-1 text-[19px] font-semibold text-slate-900">
            {titulo}
          </h2>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-[22px]">
          <p className="break-words text-sm text-slate-600">{explicacion}</p>
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500">
            Motivo
            <textarea
              ref={campo}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={MOTIVO_MAXIMO}
              rows={3}
              placeholder="Ej. Se anotó en el equipo equivocado"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#84cc16]"
            />
          </label>
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}
        </div>
        <footer className="flex justify-end gap-2 border-t border-slate-200 px-4 py-3.5 sm:px-[22px]">
          <button
            type="button"
            onClick={onCerrar}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-10"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando}
            className="min-h-[44px] rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 sm:min-h-10"
          >
            {guardando ? "Anulando…" : titulo}
          </button>
        </footer>
      </form>
    </div>
  );
}
