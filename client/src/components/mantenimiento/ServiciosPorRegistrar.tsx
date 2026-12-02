// client/src/components/mantenimiento/ServiciosPorRegistrar.tsx
//
// «Por registrar»: las órdenes de preventivo que ya se completaron y cuyo servicio nadie anotó. Hasta que se registra,
// el equipo sigue contando como vencido o próximo. «Registrar servicio» abre el formulario ya con el nivel, la posición
// del ciclo y la hora en que se cerró la orden; la persona solo confirma la lectura del medidor.
import { CheckCheck, ChevronRight } from "lucide-react";

import { diaDeLima, diaYMes, type PorRegistrar } from "./calendarioPreventivo";
import { ChipDeNivel } from "./PiezasDePreventivo";
import { antetitulo, caja } from "./planesPreventivo";

export default function ServiciosPorRegistrar({
  pendientes,
  puedeRegistrar,
  puedeAbrir,
  onRegistrar,
  onVer,
}: {
  pendientes: PorRegistrar[];
  /** admin u operador con el módulo en «operar». */
  puedeRegistrar: boolean;
  /** El equipo tiene plan y su panel se puede abrir. */
  puedeAbrir: (equipoId: number) => boolean;
  onRegistrar: (r: PorRegistrar) => void;
  onVer: (equipoId: number) => void;
}) {
  if (pendientes.length === 0) return null;
  return (
    <section aria-label="Por registrar" className={`${caja} min-w-0 p-4`}>
      <p className={antetitulo}>Orden completada</p>
      <h2 className="text-base font-semibold text-slate-900">Por registrar</h2>
      <p className="mt-1 text-xs text-slate-500">
        Se hizo el trabajo, pero falta anotar el servicio para que el contador del equipo se
        reinicie.
      </p>
      <ul className="mt-3 space-y-2">
        {pendientes.map((r) => {
          const abre = puedeAbrir(r.equipo_id);
          const accion = puedeRegistrar && abre ? "Registrar servicio" : abre ? "Ver" : null;
          return (
            <li
              key={r.equipo_id}
              className="flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 p-2.5"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700">
                <CheckCheck size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <b className="flex flex-wrap items-center gap-1.5 break-all text-sm text-slate-900">
                  {r.placa_codigo} <ChipDeNivel nivel={r.nivel} />
                </b>
                <span className="block text-xs text-slate-600">
                  orden cerrada el {diaYMes(diaDeLima(r.cerrada_en))}
                </span>
              </div>
              {accion && (
                <button
                  type="button"
                  aria-label={`${accion === "Ver" ? "Ver el equipo" : "Registrar el servicio de"} ${r.placa_codigo}`}
                  onClick={() => (accion === "Ver" ? onVer(r.equipo_id) : onRegistrar(r))}
                  className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 md:min-h-9"
                >
                  {accion}
                  <ChevronRight size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
