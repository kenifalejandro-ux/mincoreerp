// client/src/components/mantenimiento/TurnosDeMantenimiento.tsx
//
// El panel «Turnos» de Configuración: los turnos en que trabaja el personal de la empresa (A, B, Noche…). Cada
// turno es una fila con cuántas personas tiene y su hora de entrada y de salida (opcional, #813: con ella el turno
// noche no se corta a medianoche). Solo se puede quitar el que está vacío. Los define el administrador; los demás miran.
import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  crearTurno,
  guardarHorarioDeTurno,
  listarTurnos,
  quitarTurno,
  type TurnoMantenimiento,
} from "./mantenimientoApi";
import { marcarTurnosVistos, turnosEsNuevo } from "./novedadTurnos";
import { useEnVivo } from "../comunes/useEnVivo";
import { EVENTOS_DE_TURNOS } from "../jornada/useTurnos";

const CAMPO_DE_HORA =
  "h-9 min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800 outline-none focus:border-[#84cc16]";

function HorarioDeTurno({
  turno,
  ocupado,
  onGuardar,
}: {
  turno: TurnoMantenimiento;
  ocupado: boolean;
  onGuardar: (inicio: string | null, fin: string | null) => void;
}) {
  const [inicio, setInicio] = useState(turno.inicio ?? "");
  const [fin, setFin] = useState(turno.fin ?? "");
  const cambiado = inicio !== (turno.inicio ?? "") || fin !== (turno.fin ?? "");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onGuardar(inicio || null, fin || null);
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <label className="text-xs font-medium text-slate-500">
        Entrada
        <input
          type="time"
          value={inicio}
          onChange={(e) => setInicio(e.target.value)}
          aria-label={`Entrada de ${turno.nombre}`}
          className={`block w-[8.5rem] ${CAMPO_DE_HORA}`}
        />
      </label>
      <label className="text-xs font-medium text-slate-500">
        Salida
        <input
          type="time"
          value={fin}
          onChange={(e) => setFin(e.target.value)}
          aria-label={`Salida de ${turno.nombre}`}
          className={`block w-[8.5rem] ${CAMPO_DE_HORA}`}
        />
      </label>
      {cambiado && (
        <button
          type="submit"
          disabled={ocupado}
          aria-label={`Guardar el horario de ${turno.nombre}`}
          className="h-9 px-4 rounded-lg bg-[#BADC1E] text-[#0A1014] text-sm font-semibold hover:brightness-95 disabled:opacity-60"
        >
          Guardar horario
        </button>
      )}
      {inicio && fin && fin < inicio && (
        <small className="basis-full text-xs text-slate-500">Termina al día siguiente.</small>
      )}
    </form>
  );
}

export default function TurnosDeMantenimiento({
  puedeEscribir,
  onCambio,
  recargar = 0,
}: {
  puedeEscribir: boolean;
  /** Avisa que la lista de turnos cambió, para que el panel de personal la vuelva a leer. */
  onCambio?: () => void;
  /** Sube cuando se le asigna o quita un turno a alguien: los turnos cuentan sus personas y se vuelven a leer. */
  recargar?: number;
}) {
  const [turnos, setTurnos] = useState<TurnoMantenimiento[] | null>(null);
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [esNuevo] = useState(turnosEsNuevo);

  const cargar = useCallback(
    () =>
      listarTurnos()
        .then(setTurnos)
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo cargar.")),
    []
  );

  useEffect(() => {
    void recargar;
    cargar();
  }, [cargar, recargar]);

  // Otro administrador cambió un horario o quitó un turno: se ve sin recargar.
  useEnVivo(EVENTOS_DE_TURNOS, cargar);

  useEffect(() => {
    marcarTurnosVistos();
  }, []);

  const agregar = async (e: FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    if (!nombre.trim()) return setError("Escribe el nombre del turno.");
    setError(null);
    setGuardando(true);
    try {
      await crearTurno(nombre.trim());
      setNombre("");
      await cargar();
      onCambio?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo agregar el turno.");
    } finally {
      setGuardando(false);
    }
  };

  const guardarHorario = async (
    turno: TurnoMantenimiento,
    inicio: string | null,
    fin: string | null
  ) => {
    if (guardando) return;
    setError(null);
    setGuardando(true);
    try {
      await guardarHorarioDeTurno(turno.id, inicio, fin);
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el horario.");
    } finally {
      setGuardando(false);
    }
  };

  const quitar = async (turno: TurnoMantenimiento) => {
    if (guardando) return;
    setError(null);
    setGuardando(true);
    try {
      await quitarTurno(turno.id);
      await cargar();
      onCambio?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo quitar el turno.");
      await cargar();
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section aria-label="Turnos" className="bg-white border border-slate-200 rounded-xl shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2 px-5 py-4 border-b border-slate-200">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
            Cuándo trabaja el personal
          </p>
          <h2 className="text-lg font-semibold text-slate-900">
            Turnos
            {esNuevo && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-[#BADC1E] text-[#0A1014] text-[9px] font-extrabold normal-case align-middle">
                Nuevo
              </span>
            )}
          </h2>
        </div>
        <span className="px-2 py-1 rounded-md bg-slate-100 text-xs font-semibold text-slate-500">
          Se asignan a cada persona
        </span>
      </div>

      <div className="p-5 space-y-4">
        {error && (
          <p
            role="alert"
            className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
          >
            {error}
          </p>
        )}
        {turnos === null && !error && <p className="text-sm text-slate-500">Cargando…</p>}
        {turnos !== null && turnos.length === 0 && (
          <p className="text-sm text-slate-500">
            Todavía no hay turnos.{puedeEscribir ? " Agrega el primero." : ""}
          </p>
        )}
        {turnos !== null && turnos.length > 0 && (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {turnos.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3 py-3"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  {t.nombre}
                  <small className="text-xs font-medium text-slate-500">
                    {t.personas === 1 ? "1 persona" : `${t.personas} personas`}
                  </small>
                  {puedeEscribir && t.personas === 0 && (
                    <button
                      type="button"
                      onClick={() => quitar(t)}
                      disabled={guardando}
                      aria-label={`Quitar el turno ${t.nombre}`}
                      title="Quitar el turno"
                      className="p-0.5 rounded text-slate-400 hover:text-red-600 disabled:opacity-40"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                {puedeEscribir ? (
                  <HorarioDeTurno
                    // Si el horario guardado cambia, la fila vuelve a empezar con el nuevo.
                    key={`${t.inicio}-${t.fin}`}
                    turno={t}
                    ocupado={guardando}
                    onGuardar={(inicio, fin) => guardarHorario(t, inicio, fin)}
                  />
                ) : (
                  <span className="text-sm text-slate-500">
                    {t.inicio ? `${t.inicio} a ${t.fin}` : "Sin horario"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {puedeEscribir && (
          <form onSubmit={agregar} className="flex flex-wrap gap-2">
            <label className="flex items-center gap-2 h-10 w-full max-w-[320px] rounded-lg border border-slate-300 bg-white px-3 focus-within:border-[#84cc16]">
              <span className="sr-only">Nombre del turno</span>
              <Plus size={16} className="text-slate-400 shrink-0" />
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                maxLength={40}
                autoComplete="off"
                placeholder="Nuevo turno (ej. Turno A)"
                className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={guardando}
              className="h-10 px-5 rounded-lg bg-[#BADC1E] text-[#0A1014] text-sm font-semibold hover:brightness-95 disabled:opacity-60"
            >
              Agregar
            </button>
          </form>
        )}
        <small className="block text-xs text-slate-500">
          Con la hora de entrada y de salida, el turno noche no se corta a medianoche. Sin horario,
          la jornada dura 16 horas desde el primer registro.
        </small>
        <small className="block text-xs text-slate-500">
          Un turno con personas no se puede quitar: primero se cambian de turno.
        </small>
      </div>
    </section>
  );
}
