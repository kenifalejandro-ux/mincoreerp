// client/src/components/mantenimiento/ProgramarServicio.tsx
//
// «Programar MP»: elegir el equipo, el día, la hora, el lugar, la duración y (si se quiere) el mecánico. Crea una
// orden de trabajo preventiva con las tareas del plan. Con doble clic no se programa dos veces (el identificador se
// fija al abrir). Se guarda con señal. La lógica está en programacionFormulario.ts.
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { sumarDias, type PorProgramar, type ServicioProgramado } from "./calendarioPreventivo";
import { listarMecanicos, programarServicio } from "./mantenimientoApi";
import { cargaDelMecanico, type MecanicoConCarga } from "./ordenesMantenimiento";
import { ChipDeNivel } from "./PiezasDePreventivo";
import { ETIQUETA_DE_ESTADO } from "./planesPreventivo";
import {
  cuerpoDeProgramacion,
  formularioDeProgramacion,
  MAX_DIAS_ADELANTE,
  problemaDeProgramacion,
  type FormularioDeProgramacion,
} from "./programacionFormulario";
import { useFocoDentro } from "./useFocoDentro";
import { SelectorBuscable } from "../comunes/SelectorBuscable";

const campo =
  "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#84cc16] sm:min-h-10";
const etiqueta = "flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500";

export default function ProgramarServicio({
  opciones,
  inicial,
  hoy,
  onGuardado,
  onRechazado,
  onCerrar,
}: {
  /** Los equipos que se pueden programar: los que el calendario trae «por programar», tal como estaban al abrir. */
  opciones: PorProgramar[];
  /** El equipo o el día que se tocó para abrir. */
  inicial: { equipoId?: number; fecha?: string };
  hoy: string;
  /** Lo que devolvió el servidor, para avisar qué se programó (null si no trajo los datos). */
  onGuardado: (hecho: ServicioProgramado | null) => void;
  /** El servidor no aceptó: el calendario se relee (otra persona pudo programarlo). */
  onRechazado: () => void;
  onCerrar: () => void;
}) {
  const [form, setForm] = useState<FormularioDeProgramacion>(() =>
    formularioDeProgramacion(inicial, opciones, hoy)
  );
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [mecanicos, setMecanicos] = useState<MecanicoConCarga[] | null>(null);
  const [errorDeMecanicos, setErrorDeMecanicos] = useState(false);
  const [intento, setIntento] = useState(0);
  const enviando = useRef(false);
  // Fijo al abrir: un reenvío del mismo formulario es el mismo servicio para el servidor.
  const clienteUuid = useRef(crypto.randomUUID());
  const primero = useRef<HTMLInputElement>(null);
  const ventana = useFocoDentro<HTMLFormElement>();
  const alCerrar = useRef(onCerrar);
  useEffect(() => {
    alCerrar.current = onCerrar;
  });

  // Al abrir el foco entra al formulario (al campo que falta); al cerrar vuelve a quien lo abrió.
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

  // El mecánico es opcional: si la lista no llega, se puede programar sin él.
  useEffect(() => {
    let vigente = true;
    listarMecanicos()
      .then((lista) => {
        if (vigente) {
          setMecanicos(lista);
          setErrorDeMecanicos(false);
        }
      })
      .catch(() => {
        if (vigente) setErrorDeMecanicos(true);
      });
    return () => {
      vigente = false;
    };
  }, [intento]);

  const cambiar = <K extends keyof FormularioDeProgramacion>(
    c: K,
    valor: FormularioDeProgramacion[K]
  ) => setForm((f) => ({ ...f, [c]: valor }));

  const equipos = useMemo(
    () =>
      opciones.map((o) => ({
        valor: String(o.equipo_id),
        etiqueta: `${o.placa_codigo} · MP${o.nivel} · ${ETIQUETA_DE_ESTADO[o.estado].toLowerCase()}`,
      })),
    [opciones]
  );
  const gente = useMemo(
    () => [
      { valor: "", etiqueta: "Sin asignar (se asigna después)" },
      ...[...(mecanicos ?? [])]
        .sort((a, b) => a.ordenes.length - b.ordenes.length || a.nombre.localeCompare(b.nombre))
        .map((m) => ({
          valor: m.id,
          etiqueta: `${m.nombre} · ${cargaDelMecanico(m.ordenes.length)}`,
        })),
    ],
    [mecanicos]
  );
  const elegido = opciones.find((o) => String(o.equipo_id) === form.equipoId);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando.current) return;
    const problema = problemaDeProgramacion(form, hoy);
    if (problema) return setError(problema);
    setError(null);
    enviando.current = true;
    setGuardando(true);
    try {
      const hecho = await programarServicio(cuerpoDeProgramacion(clienteUuid.current, form));
      onGuardado(hecho);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo programar el servicio.");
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
        aria-labelledby="programar-servicio-titulo"
        onSubmit={enviar}
        noValidate
        className="flex max-h-[94vh] w-full max-w-[520px] flex-col overflow-hidden rounded-[13px] bg-white shadow-xl"
      >
        <header className="flex items-start justify-between border-b border-slate-200 px-4 pb-4 pt-5 sm:px-[22px]">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
              Preventivo
            </p>
            <h2
              id="programar-servicio-titulo"
              className="mt-1 text-[19px] font-semibold text-slate-900"
            >
              Programar MP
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
            <div className={`${etiqueta} sm:col-span-2`}>
              <label htmlFor="programar-equipo">Equipo</label>
              <SelectorBuscable
                id="programar-equipo"
                opciones={equipos}
                valor={form.equipoId}
                onElegir={(v) => cambiar("equipoId", v)}
                placeholder="Elige un equipo"
                etiquetaBuscador="Buscar equipo"
              />
              {opciones.length === 0 && (
                <small className="font-normal text-slate-500">
                  No hay equipos por programar: todos tienen su servicio programado o sin cálculo.
                </small>
              )}
            </div>
            <label className={etiqueta}>
              Fecha
              <input
                ref={primero}
                type="date"
                value={form.fecha}
                min={hoy}
                max={sumarDias(hoy, MAX_DIAS_ADELANTE)}
                onChange={(e) => cambiar("fecha", e.target.value)}
                className={campo}
              />
            </label>
            <label className={etiqueta}>
              Hora
              <input
                type="time"
                value={form.hora}
                onChange={(e) => cambiar("hora", e.target.value)}
                className={campo}
              />
            </label>
            <label className={etiqueta}>
              Lugar
              <input
                value={form.lugar}
                onChange={(e) => cambiar("lugar", e.target.value)}
                list="programar-lugares"
                maxLength={100}
                className={campo}
              />
              <datalist id="programar-lugares">
                <option value="Taller" />
                <option value="Cantera" />
                <option value="Planta" />
              </datalist>
            </label>
            <label className={etiqueta}>
              Duración (horas)
              <input
                value={form.duracion}
                onChange={(e) => cambiar("duracion", e.target.value)}
                inputMode="numeric"
                className={campo}
              />
            </label>
            <div className={`${etiqueta} sm:col-span-2`}>
              <label htmlFor="programar-mecanico">Mecánico (opcional)</label>
              <SelectorBuscable
                id="programar-mecanico"
                opciones={gente}
                valor={form.mecanico}
                onElegir={(v) => cambiar("mecanico", v)}
                placeholder="Sin asignar"
                etiquetaBuscador="Buscar mecánico"
              />
              {errorDeMecanicos && (
                <small role="status" className="font-normal text-amber-700">
                  No se pudo cargar la lista de mecánicos. Puedes programar sin mecánico y asignarlo
                  después.{" "}
                  <button
                    type="button"
                    onClick={() => setIntento((n) => n + 1)}
                    className="font-semibold underline"
                  >
                    Reintentar
                  </button>
                </small>
              )}
              {mecanicos?.length === 0 && (
                <small className="font-normal text-slate-500">
                  Todavía no hay personas con perfil Mecánico.
                </small>
              )}
            </div>
          </div>
          <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {elegido ? (
              <>
                Se programa el <ChipDeNivel nivel={elegido.nivel} /> que le toca y se crea una orden
                de trabajo con las tareas del plan.
              </>
            ) : (
              "Se crea una orden de trabajo con las tareas del plan."
            )}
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
              {guardando ? "Programando…" : "Programar"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
