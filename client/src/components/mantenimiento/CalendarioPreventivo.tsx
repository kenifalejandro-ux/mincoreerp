// client/src/components/mantenimiento/CalendarioPreventivo.tsx
//
// El calendario del preventivo, como la maqueta: cinco semanas desde la de hoy, con lo programado (azul), lo que
// vence aproximadamente sin programar (ámbar punteado) y lo vencido (rojo). En el celular es una agenda en lista.
// Tocar un servicio abre el panel del equipo. Solo se lee, con señal; programar llega en otra entrega.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  diasDelCalendario,
  eventosPorDia,
  hoyEnLima,
  nombreDelDia,
  rangoDelCalendario,
  rotuloDelDia,
  SALTO_DE_SEMANAS,
  SEMANAS,
  textoDelRango,
  type CalendarioPreventivo,
  type EventoDelCalendario,
  type TipoDeEvento,
} from "./calendarioPreventivo";
import { calendarioPreventivo } from "./mantenimientoApi";
import { antetitulo, caja } from "./planesPreventivo";

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
/** Cuántas etiquetas caben en una celda antes del «+N más». */
const POR_CELDA = 3;
const SEMANAS_DE_FILAS = Array.from({ length: SEMANAS }, (_, i) => i);

const ESTILO: Record<TipoDeEvento, string> = {
  programado: "border-blue-200 bg-blue-100 text-blue-800",
  atrasado: "border-red-300 bg-red-100 text-red-800 font-semibold",
  vencido: "border-red-200 bg-red-50 text-red-700",
  estimado: "border-dashed border-amber-400 bg-amber-50 text-amber-800",
};
const PUNTO: Record<TipoDeEvento, string> = {
  programado: "bg-blue-600",
  atrasado: "bg-red-600",
  vencido: "bg-red-500",
  estimado: "bg-amber-500",
};

function Etiqueta({
  evento,
  abre,
}: {
  evento: EventoDelCalendario;
  abre: ((equipoId: number) => void) | null;
}) {
  const clases = `flex min-h-[44px] w-full items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight md:min-h-[24px] ${ESTILO[evento.tipo]}`;
  const contenido = (
    <>
      <i aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${PUNTO[evento.tipo]}`} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{evento.texto}</span>
    </>
  );
  return abre ? (
    <button
      type="button"
      title={evento.detalle}
      aria-label={`${evento.texto}. ${evento.detalle}`}
      onClick={() => abre(evento.equipo_id)}
      className={`${clases} hover:brightness-95`}
    >
      {contenido}
    </button>
  ) : (
    <span title={evento.detalle} className={clases}>
      {contenido}
    </span>
  );
}

interface Props {
  /** Cambia cuando el resumen se vuelve a leer: el calendario se vuelve a leer con él. */
  version: unknown;
  /** Los equipos cuyo panel se puede abrir (los que tienen plan). */
  puedeAbrir: (equipoId: number) => boolean;
  onAbrirEquipo: (equipoId: number) => void;
}

export default function CalendarioPreventivoView({ version, puedeAbrir, onAbrirEquipo }: Props) {
  // El día de hoy se fija al abrir: cambiarlo a medianoche movería la cuadrícula bajo los pies de quien la mira.
  const [hoy] = useState(hoyEnLima);
  const [desplazamiento, setDesplazamiento] = useState(0);
  const [datos, setDatos] = useState<CalendarioPreventivo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  // El día con todas sus etiquetas a la vista.
  const [expandido, setExpandido] = useState<string | null>(null);

  const dias = useMemo(() => diasDelCalendario(hoy, desplazamiento), [hoy, desplazamiento]);
  const { desde, hasta } = rangoDelCalendario(dias);

  // Solo vale la última lectura pedida: si se cambia de semanas rápido, la vieja no pisa a la nueva.
  const ultima = useRef(0);
  const [reintento, setReintento] = useState(0);
  useEffect(() => {
    const esta = ++ultima.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCargando(true);
    setError(null);
    calendarioPreventivo(desde, hasta)
      .then((c) => {
        if (esta === ultima.current) setDatos(c);
      })
      .catch((e: unknown) => {
        if (esta === ultima.current) setError(e instanceof Error ? e.message : "Error");
      })
      .finally(() => {
        if (esta === ultima.current) setCargando(false);
      });
  }, [desde, hasta, version, reintento]);

  // Lo que se tiene es de otro rango mientras llega el nuevo: no se dibuja encima de fechas que no son.
  const vigente = datos && datos.desde === desde && datos.hasta === hasta ? datos : null;
  const { porDia, sinFecha } = useMemo(
    () => (vigente ? eventosPorDia(vigente, dias) : { porDia: new Map(), sinFecha: 0 }),
    [vigente, dias]
  );
  const abre = (id: number) => (puedeAbrir(id) ? onAbrirEquipo : null);
  const hayAlgo = porDia.size > 0;

  return (
    <div className="space-y-4">
      <section aria-label="Calendario del preventivo" className={`${caja} p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Semanas anteriores"
              onClick={() => setDesplazamiento((d) => d - SALTO_DE_SEMANAS)}
              className="grid h-11 w-11 place-items-center rounded-lg border border-slate-200 hover:bg-slate-50 md:h-9 md:w-9"
            >
              <ChevronLeft size={16} />
            </button>
            <h2 className="min-w-[10.5rem] text-center text-base font-semibold text-slate-900">
              {textoDelRango(desde, hasta)}
            </h2>
            <button
              type="button"
              aria-label="Semanas siguientes"
              onClick={() => setDesplazamiento((d) => d + SALTO_DE_SEMANAS)}
              className="grid h-11 w-11 place-items-center rounded-lg border border-slate-200 hover:bg-slate-50 md:h-9 md:w-9"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <button
            type="button"
            disabled={desplazamiento === 0}
            onClick={() => setDesplazamiento(0)}
            className="min-h-[44px] rounded-lg border border-slate-200 px-4 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40 md:min-h-9"
          >
            Hoy
          </button>
        </div>

        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          {vigente?.puede_programar && (
            <li className="flex items-center gap-1.5">
              <i aria-hidden className={`h-2 w-2 rounded-full ${PUNTO.programado}`} />
              Programado
            </li>
          )}
          <li className="flex items-center gap-1.5">
            <i aria-hidden className={`h-2 w-2 rounded-full ${PUNTO.estimado}`} />
            Vence aprox. (sin programar)
          </li>
          <li className="flex items-center gap-1.5">
            <i aria-hidden className={`h-2 w-2 rounded-full ${PUNTO.vencido}`} />
            Vencido
          </li>
        </ul>

        {error && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-700"
          >
            <span>No se pudo cargar el calendario. {error}</span>
            <button
              type="button"
              onClick={() => setReintento((n) => n + 1)}
              className="min-h-[44px] rounded-lg border border-red-300 bg-white px-4 font-semibold md:min-h-9"
            >
              Reintentar
            </button>
          </div>
        )}
        {cargando && !vigente && !error && <p className="mt-3 text-sm text-slate-500">Cargando…</p>}

        {/* Pantallas anchas: la cuadrícula de cinco semanas. */}
        <div
          role="grid"
          aria-label="Cinco semanas"
          aria-busy={cargando}
          className="mt-3 hidden space-y-1 md:block"
        >
          {/* Una cuadrícula ARIA se compone de filas: la de los días y una por semana. */}
          <div role="row" className="grid grid-cols-7 gap-1">
            {DIAS.map((d) => (
              <div key={d} role="columnheader" className={`${antetitulo} px-1 text-center`}>
                {d}
              </div>
            ))}
          </div>
          {SEMANAS_DE_FILAS.map((semana) => (
            <div key={semana} role="row" className="grid grid-cols-7 gap-1">
              {dias.slice(semana * 7, semana * 7 + 7).map((dia, j) => {
                const i = semana * 7 + j;
                const lista: EventoDelCalendario[] = porDia.get(dia) ?? [];
                const esHoy = dia === hoy;
                const pasado = dia < hoy;
                const todos = expandido === dia;
                const mostrar = todos ? lista : lista.slice(0, POR_CELDA);
                return (
                  <div
                    key={dia}
                    role="gridcell"
                    aria-label={dia}
                    className={`min-h-[104px] min-w-0 rounded-lg border p-1 ${
                      esHoy
                        ? "border-[#BADC1E] bg-[#f7fbe4]"
                        : pasado
                          ? "border-slate-100 bg-slate-50 text-slate-400"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <span className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                      {rotuloDelDia(dia, i === 0)}
                      {esHoy && (
                        <em className="rounded bg-[#0A1014] px-1 text-[9px] font-extrabold not-italic text-[#BADC1E]">
                          Hoy
                        </em>
                      )}
                    </span>
                    <div className="space-y-1">
                      {mostrar.map((e) => (
                        <Etiqueta key={e.clave} evento={e} abre={abre(e.equipo_id)} />
                      ))}
                      {lista.length > POR_CELDA && (
                        <button
                          type="button"
                          aria-expanded={todos}
                          onClick={() => setExpandido(todos ? null : dia)}
                          className="flex min-h-[24px] items-center px-1 text-[11px] font-semibold text-slate-600 underline"
                        >
                          {todos ? "Ver menos" : `+${lista.length - POR_CELDA} más`}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Celular: una agenda con los días que tienen algo. */}
        <div className="mt-3 space-y-2 md:hidden" aria-label="Agenda">
          {vigente && !hayAlgo && !error && (
            <p className="rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-500">
              Nada en estas semanas
            </p>
          )}
          {dias
            .filter((d) => porDia.has(d))
            .map((dia) => (
              <div
                key={dia}
                className={`flex gap-3 rounded-xl border p-2 ${
                  dia === hoy ? "border-[#BADC1E] bg-[#f7fbe4]" : "border-slate-200"
                }`}
              >
                <div className="w-12 shrink-0 text-center">
                  <b className="block text-lg leading-tight text-slate-900">
                    {Number(dia.slice(8))}
                  </b>
                  <span className="text-[11px] capitalize text-slate-500">{nombreDelDia(dia)}</span>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  {(porDia.get(dia) as EventoDelCalendario[]).map((e) => (
                    <Etiqueta key={e.clave} evento={e} abre={abre(e.equipo_id)} />
                  ))}
                </div>
              </div>
            ))}
        </div>

        {vigente && hayAlgo === false && !error && (
          <p className="mt-3 hidden rounded-lg bg-slate-50 p-3 text-center text-sm text-slate-500 md:block">
            Nada en estas semanas
          </p>
        )}
        {sinFecha > 0 && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            {sinFecha === 1
              ? "1 servicio programado se quedó sin fecha"
              : `${sinFecha} servicios programados se quedaron sin fecha`}{" "}
            (alguien se la quitó a su orden de trabajo). No se dibuja en el calendario.
          </p>
        )}
      </section>

      {vigente && !vigente.puede_programar && (
        <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
          Esta empresa no tiene Órdenes de trabajo, así que los servicios no se programan aquí: se
          registran desde el Resumen cuando se hacen.
        </p>
      )}
      <p className="text-xs text-slate-500">
        La fecha estimada supone 10 horas de uso por día (150 km por día en los equipos que miden en
        kilómetros).
      </p>
    </div>
  );
}
