// client/src/components/mantenimiento/ListaPorProgramar.tsx
//
// «Por programar», como la maqueta: los equipos que ya vencieron o están por vencer y todavía no tienen servicio
// programado, el más urgente primero. Con Órdenes de trabajo cada fila ofrece «Programar»; sin ellas, ver el equipo
// (desde su panel se registra el servicio cuando se hace).
import { Check, ChevronRight, Clock } from "lucide-react";

import {
  textoDeRepuestosFaltantes,
  textoDeVencimiento,
  type PorProgramar,
} from "./calendarioPreventivo";
import { ChipDeNivel } from "./PiezasDePreventivo";
import { antetitulo, caja } from "./planesPreventivo";

export default function ListaPorProgramar({
  pendientes,
  puedeProgramar,
  puedeAbrir,
  onProgramar,
  onVer,
}: {
  /** Lo que el calendario trae «por programar»; aquí se muestra solo lo vencido o próximo. */
  pendientes: PorProgramar[];
  /** Con Órdenes de trabajo y permiso de escribir. */
  puedeProgramar: boolean;
  puedeAbrir: (equipoId: number) => boolean;
  onProgramar: (equipoId: number) => void;
  onVer: (equipoId: number) => void;
}) {
  const lista = pendientes.filter((x) => x.estado !== "al_dia");
  return (
    <section aria-label="Por programar" className={`${caja} min-w-0 p-4`}>
      <p className={antetitulo}>Sugeridos</p>
      <h2 className="text-base font-semibold text-slate-900">Por programar</h2>
      {lista.length === 0 ? (
        <p className="mt-3 flex items-center gap-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700">
            <Check size={16} />
          </span>
          <span>
            <b className="block text-slate-900">Nada pendiente</b>
            Todo lo próximo ya está programado
          </span>
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {lista.map((x) => {
            const vencido = x.estado === "vencido";
            const accion = puedeProgramar ? "Programar" : puedeAbrir(x.equipo_id) ? "Ver" : null;
            return (
              <li
                key={x.equipo_id}
                className="flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 p-2.5"
              >
                <span
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
                    vencido ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                  }`}
                >
                  <Clock size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="flex flex-wrap items-center gap-1.5 break-all text-sm text-slate-900">
                    {x.placa_codigo} <ChipDeNivel nivel={x.nivel} />
                  </b>
                  <span className="block text-xs text-slate-600">{textoDeVencimiento(x)}</span>
                  {(x.faltan_repuestos ?? []).length > 0 && (
                    <span className="mt-0.5 block break-words text-xs font-semibold text-amber-700">
                      Faltan repuestos: {textoDeRepuestosFaltantes(x.faltan_repuestos)}
                    </span>
                  )}
                </div>
                {accion && (
                  <button
                    type="button"
                    aria-label={`${accion === "Ver" ? "Ver el equipo" : "Programar el servicio de"} ${x.placa_codigo}`}
                    onClick={() => (puedeProgramar ? onProgramar(x.equipo_id) : onVer(x.equipo_id))}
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
      )}
    </section>
  );
}
