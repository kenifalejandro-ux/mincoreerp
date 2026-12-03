// client/src/components/mantenimiento/CalendarioPreventivo.tsx
//
// El calendario del preventivo, como la maqueta: cinco semanas desde la de hoy, con lo programado (azul), lo que
// vence aproximadamente sin programar (ámbar punteado) y lo vencido (rojo). En el celular es una agenda en lista.
// Tocar un servicio abre el panel del equipo; con Órdenes de trabajo se programa un servicio nuevo desde un día libre, desde «Por
// programar» o con «Programar MP». Se lee y se guarda con señal.
import { CalendarPlus, Check, ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  desplazamientoParaVer,
  diasDelCalendario,
  eventosPorDia,
  filasDePreparacion,
  revisionDeRepuestos,
  marcarProgramarVisto,
  nombreDelDia,
  programarEsNuevo,
  rangoDelCalendario,
  rotuloDelDia,
  SALTO_DE_SEMANAS,
  SEMANAS,
  textoDeProgramado,
  textoDelRango,
  type CalendarioPreventivo,
  type EventoDelCalendario,
  type PorProgramar,
  type PorRegistrar,
  type ServicioProgramado,
  type TipoDeEvento,
} from "./calendarioPreventivo";
import ListaPorProgramar from "./ListaPorProgramar";
import { calendarioPreventivo } from "./mantenimientoApi";
import { antetitulo, caja } from "./planesPreventivo";
import PreparacionDeServicios from "./PreparacionDeServicios";
import ProgramarServicio from "./ProgramarServicio";
import ServiciosPorRegistrar from "./ServiciosPorRegistrar";
import { useHoyEnLima } from "./useHoyEnLima";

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
  /** La persona puede escribir (admin u operador con el módulo en «operar»). */
  puede: boolean;
  /** Registrar el servicio de una orden de preventivo ya completada (abre el formulario con lo que ella decía). */
  onRegistrar: (r: PorRegistrar) => void;
  /** Se está releyendo el resumen: se espera a que llegue para pedir el calendario una sola vez, con lo nuevo. */
  esperar: boolean;
}

/** Lo que abre la ventana de programar: qué se tocó y los equipos que se podían programar en ese momento. */
interface Programando {
  inicial: { equipoId?: number; fecha?: string };
  opciones: PorProgramar[];
}

export default function CalendarioPreventivoView({
  version,
  puedeAbrir,
  onAbrirEquipo,
  puede,
  onRegistrar,
  esperar,
}: Props) {
  // «Hoy» se corrige solo al cambiar el día (o al volver a la pantalla después de mucho rato).
  const hoy = useHoyEnLima();
  const [desplazamiento, setDesplazamiento] = useState(0);
  const [datos, setDatos] = useState<CalendarioPreventivo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  // El día con todas sus etiquetas a la vista.
  const [expandido, setExpandido] = useState<string | null>(null);
  const [programando, setProgramando] = useState<Programando | null>(null);
  // Lo último que se programó, para avisarlo aunque su día no se vea en estas cinco semanas.
  const [programado, setProgramado] = useState<ServicioProgramado | null>(null);
  const [hayAviso, setHayAviso] = useState(false);
  // Tras programar, la fila o el «+» que abrió la ventana puede desaparecer al releer: el foco no debe caer al cuerpo.
  const recuperarFoco = useRef<{ datos: CalendarioPreventivo | null } | null>(null);
  const botonProgramar = useRef<HTMLButtonElement>(null);
  const tituloDelRango = useRef<HTMLHeadingElement>(null);

  const dias = useMemo(() => diasDelCalendario(hoy, desplazamiento), [hoy, desplazamiento]);
  const { desde, hasta } = rangoDelCalendario(dias);

  // Solo vale la última lectura pedida: si se cambia de semanas rápido, la vieja no pisa a la nueva.
  const ultima = useRef(0);
  const [reintento, setReintento] = useState(0);
  useEffect(() => {
    if (esperar) return;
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
    // `hoy` también: lo vencido y las fechas estimadas las calcula el servidor contando desde hoy, y al cambiar el día
    // el rango puede quedar igual (de martes a miércoles) y esos datos serían de ayer.
  }, [desde, hasta, version, reintento, esperar, hoy]);

  // Lo que se tiene es de otro rango mientras llega el nuevo: no se dibuja encima de fechas que no son.
  const vigente = datos && datos.desde === desde && datos.hasta === hasta ? datos : null;
  const { porDia, sinFecha } = useMemo(
    () => (vigente ? eventosPorDia(vigente, dias) : { porDia: new Map(), sinFecha: 0 }),
    [vigente, dias]
  );
  const abre = (id: number) => (puedeAbrir(id) ? onAbrirEquipo : null);
  // Programar crea una orden de trabajo: hace falta el módulo y permiso de escribir.
  const puedeProgramar = puede && vigente?.puede_programar === true;
  const abrirProgramar = (inicial: Programando["inicial"]) => {
    if (!vigente) return;
    marcarProgramarVisto();
    setHayAviso(false);
    const esperan = new Set(vigente.por_registrar.map((r) => r.equipo_id));
    setProgramando({
      inicial,
      opciones: vigente.por_programar.filter((x) => !esperan.has(x.equipo_id)),
    });
  };
  // Si lo que abrió la ventana ya no está (la lista se releyó), el foco no cae a la página de atrás.
  useEffect(() => {
    if (programando === null && document.activeElement === document.body) {
      (botonProgramar.current ?? tituloDelRango.current)?.focus();
    }
  }, [programando]);
  // Registrar desde «Por registrar» también hace desaparecer la fila que abrió el formulario al releer.
  const registrar = (r: PorRegistrar) => {
    recuperarFoco.current = { datos };
    onRegistrar(r);
  };
  useEffect(() => {
    const espera = recuperarFoco.current;
    if (!espera || programando !== null || cargando) return;
    // Solo cuando ya llegó la lectura nueva (la fila que abrió la ventana se quita con ella); si falló, no se espera más.
    if (datos === espera.datos && !error) return;
    recuperarFoco.current = null;
    if (document.activeElement === document.body) {
      (botonProgramar.current ?? tituloDelRango.current)?.focus();
    }
  }, [datos, cargando, programando, error]);
  const hayAlgo = porDia.size > 0;
  // Lo que ya se completó y espera su servicio sale de «Por programar»: ahí sería lo mismo dicho dos veces.
  const porRegistrar = vigente?.por_registrar ?? [];
  const esperan = new Set(porRegistrar.map((r) => r.equipo_id));
  const sinRegistro = (vigente?.por_programar ?? []).filter((x) => !esperan.has(x.equipo_id));
  // «Próximos 7 días» parte de hoy: con otras semanas a la vista el calendario no trae lo de esta semana.
  const preparacion = vigente && desplazamiento === 0 ? filasDePreparacion(vigente, hoy) : null;

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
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
              <h2
                ref={tituloDelRango}
                tabIndex={-1}
                className="min-w-[10.5rem] text-center text-base font-semibold text-slate-900 outline-none"
              >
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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={desplazamiento === 0}
                onClick={() => setDesplazamiento(0)}
                className="min-h-[44px] rounded-lg border border-slate-200 px-4 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40 md:min-h-9"
              >
                Hoy
              </button>
              {puedeProgramar && (
                <button
                  type="button"
                  ref={botonProgramar}
                  onClick={() => abrirProgramar({})}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#a3e635] px-4 text-sm font-semibold text-black hover:bg-[#bef264] md:min-h-9"
                >
                  <CalendarPlus size={16} /> Programar MP
                  {programarEsNuevo() && (
                    <span className="rounded-full bg-[#0A1014] px-2 py-0.5 text-[10px] font-extrabold text-[#BADC1E]">
                      Nuevo
                    </span>
                  )}
                </button>
              )}
            </div>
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

          {hayAviso && (
            <div
              role="status"
              className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800"
            >
              <Check size={16} className="shrink-0" />
              <span className="min-w-0 flex-1 break-words">{textoDeProgramado(programado)}</span>
              {programado?.fecha && programado.fecha >= hoy && !dias.includes(programado.fecha) && (
                <button
                  type="button"
                  onClick={() => setDesplazamiento(desplazamientoParaVer(hoy, programado.fecha!))}
                  className="min-h-[44px] rounded-lg border border-emerald-300 bg-white px-3 font-semibold md:min-h-9"
                >
                  Ir a ese día
                </button>
              )}
              <button
                type="button"
                aria-label="Cerrar el aviso"
                onClick={() => setHayAviso(false)}
                className="grid h-11 w-11 place-items-center rounded-lg hover:bg-emerald-100 md:h-9 md:w-9"
              >
                <X size={16} />
              </button>
            </div>
          )}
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
          {(cargando || esperar) && !vigente && !error && (
            <p className="mt-3 text-sm text-slate-500">Cargando…</p>
          )}

          {/* Pantallas anchas: la cuadrícula de cinco semanas. */}
          <div
            role="grid"
            aria-label="Cinco semanas"
            aria-busy={cargando || esperar}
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
                      // Tocar el fondo de un día libre programa ese día; con teclado, el «+» de la celda.
                      onClick={
                        puedeProgramar && !pasado
                          ? (e) => {
                              if (!(e.target as HTMLElement).closest("button")) {
                                abrirProgramar({ fecha: dia });
                              }
                            }
                          : undefined
                      }
                      className={`min-h-[104px] min-w-0 rounded-lg border p-1 ${
                        puedeProgramar && !pasado ? "cursor-pointer" : ""
                      } ${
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
                        {puedeProgramar && !pasado && (
                          <button
                            type="button"
                            aria-label={`Programar un servicio el ${dia}`}
                            onClick={() => abrirProgramar({ fecha: dia })}
                            className="grid h-6 w-6 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Plus size={14} />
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
                    <span className="text-[11px] capitalize text-slate-500">
                      {nombreDelDia(dia)}
                    </span>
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
        {vigente && (
          <div className="min-w-0 space-y-4">
            <ServiciosPorRegistrar
              pendientes={porRegistrar}
              puedeRegistrar={puede}
              puedeAbrir={puedeAbrir}
              onRegistrar={registrar}
              onVer={onAbrirEquipo}
            />
            <ListaPorProgramar
              pendientes={sinRegistro}
              puedeProgramar={puedeProgramar}
              puedeAbrir={puedeAbrir}
              onProgramar={(id) => abrirProgramar({ equipoId: id })}
              onVer={onAbrirEquipo}
            />
          </div>
        )}
      </div>

      {preparacion && (
        <PreparacionDeServicios
          filas={preparacion}
          revision={revisionDeRepuestos(vigente!)}
          puedeAbrir={puedeAbrir}
          onAbrirEquipo={onAbrirEquipo}
        />
      )}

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
      {programando && (
        <ProgramarServicio
          opciones={programando.opciones}
          inicial={programando.inicial}
          hoy={hoy}
          onGuardado={(hecho) => {
            setProgramado(hecho);
            setHayAviso(true);
            recuperarFoco.current = { datos };
            // La respuesta tardía de una ventana ya cerrada no cierra la que se abrió después.
            setProgramando((abierta) => (abierta === programando ? null : abierta));
            setReintento((n) => n + 1);
          }}
          onRechazado={() => setReintento((n) => n + 1)}
          onCerrar={() => setProgramando(null)}
        />
      )}
    </div>
  );
}
