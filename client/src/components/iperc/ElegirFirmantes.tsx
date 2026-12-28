// client/src/components/iperc/ElegirFirmantes.tsx
//
// «¿Quién firma?» (#771, PR 3b): quien llenó el IPERC elige de la lista a los compañeros que deben firmarlo. Cada uno lo ve
// en «Por firmar» de su celular y firma con su propia cuenta; aquí se ve quién ya firmó. Quien ya firmó no se puede quitar.
import { Check, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  guardarFirmantes,
  leerCompaneros,
  leerFirmantesDe,
  MAX_FIRMANTES,
  rotuloDeRol,
  type Companero,
  type FirmanteDelIperc,
} from "./ipercCelular";

interface Props {
  iperc: { id: number; area_frente: string };
  onCerrar: () => void;
}

export default function ElegirFirmantes({ iperc, onCerrar }: Props) {
  const [companeros, setCompaneros] = useState<Companero[] | null>(null);
  const [actuales, setActuales] = useState<FirmanteDelIperc[]>([]);
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [buscar, setBuscar] = useState("");
  const [cargaFallo, setCargaFallo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    void Promise.all([leerCompaneros(), leerFirmantesDe(iperc.id)]).then(([c, f]) => {
      if (!vigente) return;
      if (c === null || f === null) {
        setCargaFallo(true);
        return;
      }
      setCompaneros(c);
      setActuales(f);
      setElegidos(new Set(f.map((x) => x.usuario_id)));
    });
    return () => {
      vigente = false;
    };
  }, [iperc.id]);

  const yaFirmaron = useMemo(
    () => new Set(actuales.filter((f) => f.firmada_en).map((f) => f.usuario_id)),
    [actuales]
  );

  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (companeros ?? []).filter((c) => q === "" || c.nombre.toLowerCase().includes(q));
  }, [companeros, buscar]);

  const alternar = (id: string) => {
    if (yaFirmaron.has(id)) return;
    setElegidos((previo) => {
      const sig = new Set(previo);
      if (sig.has(id)) sig.delete(id);
      else if (sig.size < MAX_FIRMANTES) sig.add(id);
      return sig;
    });
  };

  const guardar = async () => {
    if (guardando) return;
    setGuardando(true);
    setProblema(null);
    const r = await guardarFirmantes(iperc.id, [...elegidos]);
    setGuardando(false);
    if (r.ok) onCerrar();
    else setProblema(r.mensaje);
  };

  return (
    <div
      role="dialog"
      aria-label="¿Quién firma el IPERC?"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-md flex-col gap-3 rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold">¿Quién firma?</h3>
            <p className="text-sm text-slate-600">
              IPERC #{iperc.id} · {iperc.area_frente}
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onCerrar}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300"
          >
            <X size={18} aria-hidden />
          </button>
        </div>

        <p className="text-sm text-slate-700">
          Elige a tus compañeros de la tarea. Cada uno lo verá en «Por firmar» de su celular y
          firmará con su cuenta.
        </p>

        {cargaFallo ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            No se pudo leer la lista (¿sin señal?). Inténtalo de nuevo con señal.
          </p>
        ) : companeros === null ? (
          <p className="text-sm text-slate-500">Cargando…</p>
        ) : (
          <>
            <input
              type="search"
              aria-label="Buscar compañero"
              placeholder="Buscar por nombre"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm outline-none focus:ring-2 focus:ring-slate-900"
            />
            <p className="text-xs font-semibold text-slate-500">
              {elegidos.size} de {MAX_FIRMANTES} elegidos
            </p>
            <ul className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto rounded-2xl border border-slate-200">
              {visibles.length === 0 && (
                <li className="px-4 py-3 text-sm text-slate-500">No hay a quién elegir.</li>
              )}
              {visibles.map((c) => {
                const marcado = elegidos.has(c.id);
                const firmo = yaFirmaron.has(c.id);
                const lleno = !marcado && elegidos.size >= MAX_FIRMANTES;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={marcado}
                      aria-label={c.nombre}
                      disabled={firmo || lleno}
                      onClick={() => alternar(c.id)}
                      className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-sm disabled:opacity-60"
                    >
                      <span
                        aria-hidden
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                          marcado
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {marcado && <Check size={14} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block truncate text-slate-900">{c.nombre}</b>
                        <span className="text-xs text-slate-500">{rotuloDeRol(c.rol)}</span>
                      </span>
                      {firmo && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                          Ya firmó
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {problema && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {problema}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={guardando || companeros === null}
            onClick={() => void guardar()}
            className="min-h-11 rounded-xl bg-[#BADC1E] px-5 text-sm font-bold text-[#0A1014] disabled:opacity-50"
          >
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
