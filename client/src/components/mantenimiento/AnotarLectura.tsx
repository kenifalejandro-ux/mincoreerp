// client/src/components/mantenimiento/AnotarLectura.tsx
//
// Anotar lo que marca hoy el medidor de un equipo. Con doble clic no se anota dos veces (el identificador se fija
// al abrir). El servidor no deja que la lectura retroceda. Se guarda con señal.
import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { anotarLectura } from "./mantenimientoApi";
import { numero, unidadDe, type EquipoConPlan } from "./planesPreventivo";
import { cuerpoDeLectura, formularioDeLectura, problemaDeLectura } from "./serviciosFormulario";
import { useFocoDentro } from "./useFocoDentro";

const campo =
  "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#84cc16] sm:min-h-10";
const etiqueta = "flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500";

export default function AnotarLectura({
  equipo,
  onGuardado,
  onRechazado,
  onCerrar,
}: {
  equipo: EquipoConPlan;
  onGuardado: () => void;
  /** El servidor no aceptó: lo de atrás se relee (otra persona pudo cambiarlo). */
  onRechazado: () => void;
  onCerrar: () => void;
}) {
  const [form, setForm] = useState(() => formularioDeLectura());
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const enviando = useRef(false);
  // Fijo al abrir: un reenvío del mismo formulario es la misma lectura para el servidor.
  const clienteUuid = useRef(crypto.randomUUID());
  const primero = useRef<HTMLInputElement>(null);
  const ventana = useFocoDentro<HTMLFormElement>();
  const alCerrar = useRef(onCerrar);
  useEffect(() => {
    alCerrar.current = onCerrar;
  });

  // Al abrir el foco entra al formulario; al cerrar vuelve al botón que lo abrió.
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    primero.current?.focus();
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
    const problema = problemaDeLectura(form.lectura, form.leidoEn, "Indica cuándo se leyó.");
    if (problema) return setError(problema);
    setError(null);
    enviando.current = true;
    setGuardando(true);
    try {
      await anotarLectura(equipo.equipo_id, cuerpoDeLectura(clienteUuid.current, form));
      onGuardado();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo anotar la lectura.");
      // Sin señal no hay nada que releer.
      if (!(err instanceof Error && err.cause instanceof TypeError)) onRechazado();
    } finally {
      enviando.current = false;
      setGuardando(false);
    }
  };

  const un = unidadDe(equipo.medidor_del_equipo);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-900/60 p-2 sm:p-4">
      <form
        ref={ventana}
        role="dialog"
        aria-modal="true"
        aria-labelledby="anotar-lectura-titulo"
        onSubmit={enviar}
        noValidate
        className="flex max-h-[94vh] w-full max-w-[460px] flex-col overflow-hidden rounded-[13px] bg-white shadow-xl"
      >
        <header className="flex items-start justify-between border-b border-slate-200 px-4 pb-4 pt-5 sm:px-[22px]">
          <div className="min-w-0">
            <p className="break-words text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
              {equipo.placa_codigo}
            </p>
            <h2
              id="anotar-lectura-titulo"
              className="mt-1 text-[19px] font-semibold text-slate-900"
            >
              Anotar lectura
            </h2>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X size={20} />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-[22px]">
          <label className={etiqueta}>
            Lectura del medidor ({un})
            <input
              ref={primero}
              value={form.lectura}
              onChange={(e) => setForm((f) => ({ ...f, lectura: e.target.value }))}
              inputMode="decimal"
              placeholder={`Ahora marca ${numero(equipo.lectura)}`}
              className={campo}
            />
          </label>
          <label className={etiqueta}>
            Cuándo se leyó
            <input
              type="datetime-local"
              value={form.leidoEn}
              onChange={(e) => setForm((f) => ({ ...f, leidoEn: e.target.value }))}
              className={campo}
            />
          </label>
        </div>
        <footer className="space-y-2 border-t border-slate-200 px-4 py-3.5 sm:px-[22px]">
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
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
              className="min-h-[44px] rounded-lg bg-[#a3e635] px-4 text-sm font-semibold text-black hover:bg-[#bef264] disabled:opacity-60 sm:min-h-10"
            >
              {guardando ? "Anotando…" : "Anotar lectura"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
