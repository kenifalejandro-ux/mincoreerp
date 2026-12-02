// client/src/components/mantenimiento/RegistrarServicio.tsx
//
// Anotar un servicio hecho a una unidad: el nivel (y su posición, si se repite en el ciclo), la lectura del
// medidor y cuándo se hizo. Con doble clic no se
// registra dos veces (el identificador se fija al abrir). Se guarda con señal. La lógica está en
// serviciosFormulario.ts.
import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { registrarServicio } from "./mantenimientoApi";
import { ChipDeNivel } from "./PiezasDePreventivo";
import {
  fechaYHora,
  historialEsNuevo,
  numero,
  unidadDe,
  type EquipoConPlan,
  type Nivel,
  type PlanPreventivo,
} from "./planesPreventivo";
import {
  cuerpoDelServicio,
  formularioDeOrden,
  formularioDelServicio,
  problemaDelServicio,
  type FormularioDeServicio,
  type ServicioInicial,
} from "./serviciosFormulario";
import { useFocoDentro } from "./useFocoDentro";

const campo =
  "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#84cc16] sm:min-h-10";
const etiqueta = "flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500";

export default function RegistrarServicio({
  equipo,
  unidad,
  plan,
  inicial,
  onGuardado,
  onRechazado,
  onCerrar,
}: {
  equipo: EquipoConPlan;
  /** Medida del plan, para mostrar «horas» o «km» (el servidor exige que coincida). */
  unidad: "horometro" | "odometro";
  /** El plan del equipo: de su ciclo salen los niveles y las posiciones. */
  plan?: PlanPreventivo;
  /** Viene de una orden de preventivo completada: abre con su nivel, su posición y la hora en que se cerró. */
  inicial?: ServicioInicial;
  onGuardado: () => void;
  /** El servidor no aceptó: lo de atrás se relee (otra persona pudo cambiarlo). */
  onRechazado: () => void;
  onCerrar: () => void;
}) {
  // Con una orden completada abre con su nivel y su posición; si el plan ya no usa ese nivel, abre como siempre.
  const [apertura] = useState(() =>
    inicial
      ? formularioDeOrden(equipo, inicial, plan?.ciclo ?? [], fechaYHora(inicial.hechoEn))
      : { form: formularioDelServicio(equipo), desdeOrden: false }
  );
  const [form, setForm] = useState<FormularioDeServicio>(apertura.form);
  const [error, setError] = useState<string | null>(null);
  // El de cuando se abrió: las listas no se vacían si al releer el plan ya no está.
  const [delPlan] = useState(plan);
  const ciclo = delPlan?.ciclo ?? [];
  const niveles = [...new Set(ciclo)].sort();
  const posiciones = ciclo.flatMap((n, i) => (n === form.nivel ? [i] : []));
  const [guardando, setGuardando] = useState(false);
  const enviando = useRef(false);
  // Fijo al abrir: un reenvío del mismo formulario es el mismo servicio para el servidor.
  const clienteUuid = useRef(crypto.randomUUID());
  const primero = useRef<HTMLSelectElement>(null);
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

  const cambiar = <K extends keyof FormularioDeServicio>(c: K, valor: FormularioDeServicio[K]) =>
    setForm((f) => ({ ...f, [c]: valor }));

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando.current) return;
    const problema = problemaDelServicio(form);
    if (problema) return setError(problema);
    setError(null);
    enviando.current = true;
    setGuardando(true);
    try {
      await registrarServicio(cuerpoDelServicio(equipo.equipo_id, clienteUuid.current, form));
      onGuardado();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar el servicio.");
      // Sin señal no hay nada que releer.
      if (!(err instanceof Error && err.cause instanceof TypeError)) onRechazado();
    } finally {
      enviando.current = false;
      setGuardando(false);
    }
  };

  const un = unidadDe(unidad);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-900/60 p-2 sm:p-4">
      <form
        ref={ventana}
        role="dialog"
        aria-modal="true"
        aria-labelledby="registrar-servicio-titulo"
        onSubmit={enviar}
        noValidate
        className="flex max-h-[94vh] w-full max-w-[520px] flex-col overflow-hidden rounded-[13px] bg-white shadow-xl"
      >
        <header className="flex items-start justify-between border-b border-slate-200 px-4 pb-4 pt-5 sm:px-[22px]">
          <div className="min-w-0">
            <p className="break-words text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
              {equipo.placa_codigo}
            </p>
            <h2
              id="registrar-servicio-titulo"
              className="mt-1 text-[19px] font-semibold text-slate-900"
            >
              Registrar servicio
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
          <div className="grid grid-cols-1 gap-[15px] sm:grid-cols-2">
            <label className={etiqueta}>
              Nivel que se hizo
              <select
                ref={primero}
                value={form.nivel}
                onChange={(e) =>
                  setForm((f) => ({ ...f, nivel: Number(e.target.value) as Nivel, paso: null }))
                }
                className={campo}
              >
                {niveles.map((n) => (
                  <option key={n} value={n}>
                    MP{n}
                  </option>
                ))}
              </select>
            </label>
            <label className={etiqueta}>
              Lectura del medidor ({un})
              <input
                value={form.lectura}
                onChange={(e) => cambiar("lectura", e.target.value)}
                inputMode="decimal"
                className={campo}
              />
            </label>
            {delPlan && posiciones.length > 1 && (
              <label className={`${etiqueta} sm:col-span-2`}>
                <span className="flex items-center gap-2">
                  Posición en el ciclo
                  {historialEsNuevo() && (
                    <span className="rounded-full bg-[#BADC1E] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                      Nuevo
                    </span>
                  )}
                </span>
                <select
                  value={form.paso ?? ""}
                  onChange={(e) =>
                    cambiar("paso", e.target.value === "" ? null : Number(e.target.value))
                  }
                  className={campo}
                >
                  <option value="">La que toca</option>
                  {posiciones.map((i) => (
                    <option key={i} value={i}>
                      {i + 1} de {ciclo.length} (
                      {unidadDe(delPlan.medida) === "h" ? "a las" : "a los"}{" "}
                      {numero(delPlan.intervalo * (i + 1))} {unidadDe(delPlan.medida)} del ciclo)
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={`${etiqueta} sm:col-span-2`}>
              Cuándo se hizo
              <input
                type="datetime-local"
                value={form.hechoEn}
                onChange={(e) => cambiar("hechoEn", e.target.value)}
                className={campo}
              />
            </label>
            <label className={`${etiqueta} sm:col-span-2`}>
              Observación (opcional)
              <input
                value={form.observacion}
                onChange={(e) => cambiar("observacion", e.target.value)}
                maxLength={300}
                placeholder="Ej. Se cambió el filtro de aire con el de repuesto"
                className={campo}
              />
            </label>
          </div>
          {apertura.desdeOrden && inicial && (
            <p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
              Viene de la orden de trabajo que se cerró el {fechaYHora(inicial.hechoEn)}. Se
              registra con la hora de ahora: cámbiala en «Cuándo se hizo» si fue antes. Revisa la
              lectura del medidor y confirma.
            </p>
          )}
          <p className="flex items-center gap-2 text-xs text-slate-500">
            Se registra como <ChipDeNivel nivel={form.nivel} /> y la lectura queda en el historial
            del equipo.
          </p>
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
              {guardando ? "Registrando…" : "Registrar servicio"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
