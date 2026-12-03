// client/src/components/mantenimiento/PreparacionDeServicios.tsx
//
// «Próximos 7 días · Preparación de los servicios», como la maqueta: qué pasa esta semana y qué le falta a cada
// servicio. «Listo» es un servicio programado con mecánico y con los repuestos de su kit en stock; «Con restricción»,
// el que no. Sin Almacén, o con la regla apagada, los repuestos no se revisan y la pantalla lo dice. Tocar una fila
// abre el equipo.
import { useEffect } from "react";

import {
  diaYMes,
  marcarPreparacionVista,
  preparacionEsNueva,
  type EstadoDePreparacion,
  type FilaDePreparacion,
  type RevisionDeRepuestos,
} from "./calendarioPreventivo";
import { ChipDeNivel } from "./PiezasDePreventivo";
import { antetitulo, caja } from "./planesPreventivo";

const ESTADO: Record<EstadoDePreparacion, { texto: string; clase: string }> = {
  listo: { texto: "Listo", clase: "bg-emerald-100 text-emerald-700" },
  restriccion: { texto: "Con restricción", clase: "bg-amber-100 text-amber-800" },
  atrasado: { texto: "Atrasado · sigue abierto", clase: "bg-red-100 text-red-700" },
  vencido: { texto: "Vencido · sin programar", clase: "bg-red-100 text-red-700" },
  sin_programar: { texto: "Sin programar", clase: "bg-slate-100 text-slate-600" },
};

const NOTA: Record<RevisionDeRepuestos, string> = {
  revisados: "Un servicio «Listo» tiene mecánico asignado y los repuestos de su kit en stock.",
  sin_almacen:
    "Un servicio «Listo» tiene mecánico asignado. Sin Almacén no se revisan los repuestos.",
  regla_apagada:
    "Un servicio «Listo» tiene mecánico asignado. La alerta de repuestos está apagada en Configuración.",
};

export default function PreparacionDeServicios({
  filas,
  revision,
  puedeAbrir,
  onAbrirEquipo,
}: {
  filas: FilaDePreparacion[];
  revision: RevisionDeRepuestos;
  puedeAbrir: (equipoId: number) => boolean;
  onAbrirEquipo: (equipoId: number) => void;
}) {
  // La novedad se da por vista al aparecer: «Nuevo» sale hasta 24 horas después.
  useEffect(() => {
    marcarPreparacionVista();
  }, []);
  const sinRepuestos = filas.filter((f) => f.faltan_repuestos > 0).length;
  return (
    <section aria-label="Próximos 7 días" className={`${caja} min-w-0 p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className={antetitulo}>Próximos 7 días</p>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            Preparación de los servicios
            {preparacionEsNueva() && (
              <span className="rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                Nuevo
              </span>
            )}
          </h2>
        </div>
        <p className="max-w-md text-xs text-slate-500">{NOTA[revision]}</p>
      </div>
      {sinRepuestos > 0 && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800"
        >
          {sinRepuestos === 1
            ? "1 servicio necesita reservar repuestos."
            : `${sinRepuestos} servicios necesitan reservar repuestos.`}
        </p>
      )}
      {filas.length === 0 ? (
        <p className="mt-3 rounded-lg bg-slate-50 p-3 text-center text-sm text-slate-500">
          Nada para los próximos 7 días
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {filas.map((f) => {
            const e = ESTADO[f.estado];
            const contenido = (
              <>
                <time className="w-24 shrink-0 text-left text-xs font-semibold text-slate-600">
                  {diaYMes(f.fecha)}
                  {f.hora ? ` · ${f.hora}` : ""}
                </time>
                <ChipDeNivel nivel={f.nivel} />
                <span className="min-w-0 flex-1 text-left">
                  <b className="block break-all text-sm text-slate-900">
                    {f.placa_codigo} · {f.tipo}
                  </b>
                  <small className="block break-words text-xs text-slate-500">{f.detalle}</small>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${e.clase}`}
                >
                  {e.texto}
                </span>
              </>
            );
            const fila =
              "flex min-h-[44px] w-full flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-2.5 sm:flex-nowrap";
            return (
              <li key={f.clave}>
                {puedeAbrir(f.equipo_id) ? (
                  <button
                    type="button"
                    aria-label={`${f.placa_codigo}, MP${f.nivel}, ${e.texto}. Ver el equipo`}
                    onClick={() => onAbrirEquipo(f.equipo_id)}
                    className={`${fila} hover:bg-slate-50`}
                  >
                    {contenido}
                  </button>
                ) : (
                  <div className={fila}>{contenido}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
