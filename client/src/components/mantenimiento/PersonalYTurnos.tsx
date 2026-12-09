// client/src/components/mantenimiento/PersonalYTurnos.tsx
//
// El panel «Personal y turnos» de Configuración: a cada persona se le elige su turno. Por defecto se ve el personal
// del flujo de mina (conductores y líderes); «Ver todo el personal» abre la lista completa. Cada cambio se guarda
// al momento; si falla, la persona vuelve a su turno anterior. Solo el administrador (el servidor lo exige).
import { useCallback, useEffect, useState } from "react";

import {
  asignarTurno,
  listarPersonal,
  listarTurnos,
  type PersonaConTurno,
  type TurnoMantenimiento,
} from "./mantenimientoApi";
import { etiquetaDelPerfil } from "./perfilMantenimiento";
import { personalAMostrar, personasOcultas, sinTurno } from "./personalYTurnos";

export default function PersonalYTurnos({
  recargar,
  onAsignado,
}: {
  recargar: number;
  /** Avisa que se le asignó o quitó un turno a alguien, para que el panel de turnos cuente de nuevo. */
  onAsignado?: () => void;
}) {
  const [personal, setPersonal] = useState<PersonaConTurno[] | null>(null);
  const [turnos, setTurnos] = useState<TurnoMantenimiento[]>([]);
  const [verTodo, setVerTodo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<ReadonlySet<string>>(new Set());

  const cargar = useCallback(
    () =>
      Promise.all([listarPersonal(), listarTurnos()])
        .then(([p, t]) => {
          setPersonal(p);
          setTurnos(t);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo cargar.")),
    []
  );

  // `recargar` sube cuando cambia la lista de turnos (se agregó o se quitó uno).
  useEffect(() => {
    void recargar;
    cargar();
  }, [cargar, recargar]);

  const elegir = async (persona: PersonaConTurno, valor: string) => {
    if (guardando.has(persona.id)) return;
    const turnoId = valor === "" ? null : Number(valor);
    const antes = persona.turno_id;
    setError(null);
    setGuardando((g) => new Set(g).add(persona.id));
    setPersonal((l) => l && l.map((p) => (p.id === persona.id ? { ...p, turno_id: turnoId } : p)));
    try {
      await asignarTurno(persona.id, turnoId);
      // Los turnos cuentan sus personas: se vuelven a leer para que el número quede al día.
      listarTurnos()
        .then(setTurnos)
        .catch(() => undefined);
      onAsignado?.();
    } catch (e) {
      setPersonal((l) => l && l.map((p) => (p.id === persona.id ? { ...p, turno_id: antes } : p)));
      setError(e instanceof Error ? e.message : "No se pudo guardar el turno.");
    } finally {
      setGuardando((g) => {
        const resto = new Set(g);
        resto.delete(persona.id);
        return resto;
      });
    }
  };

  const visibles = personal ? personalAMostrar(personal, verTodo) : [];
  const ocultas = personal ? personasOcultas(personal) : 0;
  const faltan = sinTurno(visibles);

  return (
    <section
      aria-label="Personal y turnos"
      className="bg-white border border-slate-200 rounded-xl shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 px-5 py-4 border-b border-slate-200">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
            Quién trabaja en cada turno
          </p>
          <h2 className="text-lg font-semibold text-slate-900">Personal y turnos</h2>
        </div>
        {personal !== null && visibles.length > 0 && (
          <span className="px-2 py-1 rounded-md bg-slate-100 text-xs font-semibold text-slate-500">
            {faltan === 0
              ? "Todos tienen turno"
              : faltan === 1
                ? "1 persona sin turno"
                : `${faltan} personas sin turno`}
          </span>
        )}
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
        {personal === null && !error && <p className="text-sm text-slate-500">Cargando…</p>}
        {personal !== null && visibles.length === 0 && (
          <p className="text-sm text-slate-500">
            {verTodo
              ? "No hay personal registrado."
              : "Todavía no hay conductores ni líderes de mina."}
          </p>
        )}
        {visibles.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {visibles.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-800 truncate">
                    {p.nombre}
                  </span>
                  <small className="text-xs text-slate-500">{etiquetaDelPerfil(p.rol)}</small>
                </span>
                <label className="flex items-center gap-2">
                  <span className="sr-only">Turno de {p.nombre}</span>
                  <select
                    value={p.turno_id ?? ""}
                    onChange={(e) => void elegir(p, e.target.value)}
                    disabled={guardando.has(p.id) || turnos.length === 0}
                    className="h-10 min-w-[160px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 disabled:opacity-60"
                  >
                    <option value="">Sin turno</option>
                    {turnos.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nombre}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        )}
        {personal !== null && turnos.length === 0 && visibles.length > 0 && (
          <small className="block text-xs text-slate-500">
            Primero crea los turnos de la empresa en el panel de arriba.
          </small>
        )}
        {personal !== null && (ocultas > 0 || verTodo) && (
          <label className="flex items-center gap-2 min-h-[44px] text-sm text-slate-700">
            <input
              type="checkbox"
              checked={verTodo}
              onChange={(e) => setVerTodo(e.target.checked)}
              className="h-5 w-5 accent-lime-500"
            />
            Ver todo el personal
            {!verTodo && <small className="text-xs text-slate-500">({ocultas} más)</small>}
          </label>
        )}
      </div>
    </section>
  );
}
