// client/src/components/mantenimiento/HistorialDeServicios.tsx
//
// Los servicios registrados de un equipo, al final de su panel: qué se hizo, con qué lectura, cuándo y quién lo
// anotó. Los anulados quedan con su motivo. Admin y operador anulan desde aquí. Se lee con señal.
import { useEffect, useRef, useState } from "react";

import { serviciosDeEquipo } from "./mantenimientoApi";
import { ChipDeNivel } from "./PiezasDePreventivo";
import {
  antetitulo,
  caja,
  fechaYHora,
  historialEsNuevo,
  numero,
  unidadDe,
  type EquipoConPlan,
  type ServicioRegistrado,
} from "./planesPreventivo";

const marca = "rounded-full px-2 py-0.5 text-[10px] font-extrabold";

export default function HistorialDeServicios({
  equipo,
  actualizando,
  desactualizado,
  onAnular,
}: {
  /** Cada vez que el panel se relee llega otro objeto: el historial se vuelve a pedir. */
  equipo: EquipoConPlan;
  /** El panel se está releyendo, o no pudo: no se anula sobre datos atrasados. */
  actualizando: boolean;
  desactualizado: boolean;
  /** Solo para quien puede escribir. */
  onAnular?: (servicio: ServicioRegistrado) => void;
}) {
  const [leido, setLeido] = useState<{
    /** De qué lectura del panel son las filas; vacío mientras se reintenta. */
    de?: EquipoConPlan;
    filas?: ServicioRegistrado[];
    fallo?: boolean;
  } | null>(null);
  const [intento, setIntento] = useState(0);
  const seccion = useRef<HTMLElement>(null);

  useEffect(() => {
    // La respuesta de una lectura ya reemplazada no pisa a la nueva.
    let vigente = true;
    serviciosDeEquipo(equipo.equipo_id).then(
      (r) => vigente && setLeido({ de: equipo, filas: r.servicios }),
      () => vigente && setLeido((antes) => ({ de: equipo, filas: antes?.filas, fallo: true }))
    );
    return () => {
      vigente = false;
    };
  }, [equipo, intento]);

  const filas = leido?.filas;
  // Lo que se ve todavía es lo anterior: lo dice y no deja anular.
  const releyendo = actualizando || (!leido?.fallo && leido?.de !== equipo);
  const puedeAnular = onAnular && !releyendo && !desactualizado && !leido?.fallo;

  return (
    <section
      ref={seccion}
      tabIndex={-1}
      aria-label="Servicios registrados"
      className={`${caja} p-5 outline-none`}
    >
      <p className={antetitulo}>Historial</p>
      <h3 className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
        Servicios registrados
        {historialEsNuevo() && (
          <span className={`${marca} bg-[#BADC1E] text-[#0A1014]`}>Nuevo</span>
        )}
      </h3>

      {leido?.fallo && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          <span>No se pudo cargar el historial.</span>
          <button
            type="button"
            onClick={() => {
              // El botón desaparece: el foco se queda en la sección.
              seccion.current?.focus();
              setLeido((l) => l && { filas: l.filas });
              setIntento((n) => n + 1);
            }}
            className="min-h-[44px] rounded-lg border border-red-300 bg-white px-4 font-semibold sm:min-h-9"
          >
            Reintentar
          </button>
        </div>
      )}
      {!filas && !leido?.fallo && <p className="mt-3 text-sm text-slate-500">Cargando…</p>}
      {filas && releyendo && (
        <p role="status" className="mt-3 text-sm font-semibold text-slate-600">
          Actualizando…
        </p>
      )}
      {filas?.length === 0 && (
        <p className="mt-3 text-sm text-slate-500">Todavía no hay servicios registrados.</p>
      )}
      {filas && filas.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100">
          {filas.map((s) => {
            const lectura = `${numero(s.lectura)} ${unidadDe(s.medida)}`;
            const anulado = s.anulado_en !== null;
            return (
              <li key={s.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <ChipDeNivel nivel={s.nivel} />
                    <b className={anulado ? "text-slate-500 line-through" : "text-slate-900"}>
                      a {lectura}
                    </b>
                    <span className="text-slate-600">{fechaYHora(s.hecho_en)}</span>
                    {anulado && (
                      <span className={`${marca} bg-slate-200 text-slate-700`}>Anulado</span>
                    )}
                    {!anulado && s.lectura_anulada && (
                      <span className={`${marca} bg-amber-100 text-amber-800`}>
                        Lectura anulada
                      </span>
                    )}
                  </p>
                  <p className="break-words text-[11px] text-slate-500">
                    Registrado por {s.registrado_por ?? "un usuario que ya no está"}
                  </p>
                  {s.observacion && (
                    <p className="break-words text-xs text-slate-700">{s.observacion}</p>
                  )}
                  {anulado && (
                    <p className="break-words text-xs text-slate-600">
                      Anulado el {fechaYHora(s.anulado_en!)}
                      {s.anulado_por_nombre ? ` por ${s.anulado_por_nombre}` : ""}:{" "}
                      {s.motivo_anulacion}
                    </p>
                  )}
                  {!anulado && s.lectura_anulada && (
                    <p className="text-xs text-amber-800">
                      Su lectura fue anulada: no cuenta para calcular el próximo servicio.
                    </p>
                  )}
                </div>
                {puedeAnular && !anulado && (
                  <button
                    type="button"
                    onClick={() => onAnular(s)}
                    aria-label={`Anular el MP${s.nivel} a ${lectura}`}
                    className="min-h-[44px] shrink-0 self-start rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 sm:min-h-9"
                  >
                    Anular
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
