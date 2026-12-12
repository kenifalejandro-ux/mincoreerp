// client/src/components/mantenimiento/IndicadoresMantenimiento.tsx
//
// «Indicadores» del ecosistema (M11): cuatro tarjetas (Disponibilidad, MTTR, MTBF y Cumplimiento del
// preventivo) contra las metas de Configuración, con su variación y las últimas 7 semanas, y filtros de
// periodo, tipo, área y propiedad. Solo dibuja: los cálculos son del servidor.
//
// Autonomía: sin el módulo de Órdenes de trabajo el servidor manda las tarjetas en null; entonces se avisa y
// solo queda el cumplimiento del preventivo, que es de este mismo módulo.
import { useCallback, useEffect, useRef, useState } from "react";

import BloquesDeIndicadores from "./BloquesDeIndicadores";
import {
  altoDeBarra,
  etiquetaDeSemana,
  FILTROS_INICIALES,
  indicadoresEsNuevo,
  marcarIndicadoresVisto,
  notaDeHistorial,
  PERIODOS,
  textoDeValor,
  variacionDe,
  type BarraSemanal,
  type FiltrosDeIndicadores,
  type Indicadores,
  type PuntoSemanal,
  type ValorConMeta,
} from "./indicadoresMantenimiento";
import {
  indicadoresMantenimiento,
  listarAreas,
  listarEquipos,
  type AreaMantenimiento,
} from "./mantenimientoApi";
import { Panel } from "./PanelesDelCentro";

const control =
  "min-h-[44px] sm:min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#BADC1E]";

/** Las siete semanas de una tarjeta; `campo` saca el valor de cada semana de las barras de las órdenes. */
const puntosDe = (barras: BarraSemanal[], campo: "disponibilidad" | "mttr" | "mtbf") =>
  barras.map((b): PuntoSemanal => ({ desde: b.desde, valor: b[campo] }));

function Barras({ serie, titulo }: { serie: PuntoSemanal[]; titulo: string }) {
  const maximo = Math.max(0, ...serie.map((b) => b.valor ?? 0));
  return (
    <ol aria-label={titulo} className="mt-4 flex h-16 items-end gap-1.5">
      {serie.map((b) => {
        const valor = b.valor;
        return (
          <li
            key={b.desde}
            title={`Semana del ${etiquetaDeSemana(b.desde)}: ${
              valor === null ? "sin datos" : valor.toLocaleString("es-PE")
            }`}
            className="flex h-full flex-1 items-end"
          >
            <span
              className={`block w-full rounded-t ${valor === null ? "bg-slate-100" : "bg-[#84cc16]"}`}
              style={{ height: `${valor === null ? 4 : altoDeBarra(valor, maximo)}%` }}
            />
            <span className="sr-only">
              Semana del {etiquetaDeSemana(b.desde)}: {valor === null ? "sin datos" : valor}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Tarjeta({
  nombre,
  unidad,
  dato,
  mayorEsMejor,
  anterior,
  nota,
  barras,
  contra = "periodo anterior",
}: {
  nombre: string;
  unidad: "%" | "h";
  dato: ValorConMeta;
  mayorEsMejor: boolean;
  anterior?: number | null;
  nota?: string;
  barras?: ReactNodeLike;
  /** Con qué se compara la variación: «periodo anterior» o, p. ej., «hace 30 días». */
  contra?: string;
}) {
  const v = anterior === undefined ? null : variacionDe(dato.valor, anterior, mayorEsMejor, unidad);
  const meta = `${mayorEsMejor ? "Meta ≥" : "Meta ≤"} ${dato.meta.toLocaleString("es-PE")} ${unidad}`;
  return (
    <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-700">{nombre}</h3>
        {dato.cumple !== null && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
              dato.cumple ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
            }`}
          >
            {dato.cumple ? "✓ Cumple" : "✗ No cumple"}
          </span>
        )}
      </div>
      <p className="mt-2 text-3xl font-bold text-slate-900">{textoDeValor(dato.valor, unidad)}</p>
      <p className="mt-1 text-xs text-slate-500">
        {meta}
        {v && (
          <>
            {" · "}
            <span
              className={
                v.mejora === null
                  ? "text-slate-500"
                  : v.mejora
                    ? "font-semibold text-emerald-700"
                    : "font-semibold text-red-700"
              }
            >
              {v.texto} vs. {contra}
            </span>
          </>
        )}
      </p>
      {nota && <p className="mt-1 text-[11px] text-slate-400">{nota}</p>}
      {barras}
    </article>
  );
}

type ReactNodeLike = React.ReactNode;

export default function IndicadoresMantenimiento({
  vistaLider = false,
  vistaSsoma = false,
}: {
  vistaLider?: boolean;
  vistaSsoma?: boolean;
}) {
  const vistaRestringida = vistaLider || vistaSsoma;
  const [filtros, setFiltros] = useState<FiltrosDeIndicadores>(FILTROS_INICIALES);
  const [datos, setDatos] = useState<Indicadores | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [tipos, setTipos] = useState<string[]>([]);
  const [areas, setAreas] = useState<AreaMantenimiento[]>([]);
  // Solo vale la última lectura pedida: una respuesta lenta de antes no pisa a la nueva.
  const ultima = useRef(0);

  const cargar = useCallback((f: FiltrosDeIndicadores) => {
    const esta = ++ultima.current;
    setFallo(null);
    indicadoresMantenimiento(f)
      .then((d) => {
        if (esta === ultima.current) setDatos(d);
      })
      .catch((e: unknown) => {
        if (esta === ultima.current) setFallo(e instanceof Error ? e.message : "Error");
      });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar(filtros);
  }, [cargar, filtros]);

  // Las listas de los filtros: si no se pueden leer, el filtro queda con «Todos» y no estorba.
  useEffect(() => {
    if (vistaRestringida) return;
    listarEquipos()
      .then((l) => setTipos(l.tipos))
      .catch(() => undefined);
    listarAreas()
      .then(setAreas)
      .catch(() => undefined);
  }, [vistaRestringida]);

  const cambiar = (parcial: Partial<FiltrosDeIndicadores>) => {
    marcarIndicadoresVisto();
    setFiltros((f) => ({ ...f, ...parcial }));
  };
  const t = datos?.tarjetas ?? null;

  return (
    <div className="grid gap-5 min-w-0">
      <Panel
        kicker="Seguimiento"
        titulo="Indicadores"
        extra={
          indicadoresEsNuevo() && (
            <span className="px-2 py-0.5 rounded-full bg-[#BADC1E] text-[#0A1014] text-[10px] font-extrabold">
              Nuevo
            </span>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <div role="group" aria-label="Periodo" className="flex gap-1.5">
            {PERIODOS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={filtros.dias === d}
                onClick={() => cambiar({ dias: d })}
                className={`min-h-[44px] sm:min-h-10 rounded-lg border px-3 text-sm font-semibold ${
                  filtros.dias === d
                    ? "border-[#0A1014] bg-[#0A1014] text-[#BADC1E]"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {d} días
              </button>
            ))}
          </div>
          {!vistaRestringida && (
            <>
              <select
                aria-label="Tipo de unidad"
                className={control}
                value={filtros.tipo}
                onChange={(e) => cambiar({ tipo: e.target.value })}
              >
                <option value="">Todos los tipos</option>
                {tipos.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
              <select
                aria-label="Área"
                className={control}
                value={filtros.area}
                onChange={(e) => cambiar({ area: e.target.value })}
              >
                <option value="">Todas las áreas</option>
                {areas.map((a) => (
                  <option key={a.id} value={String(a.id)}>
                    {a.nombre}
                  </option>
                ))}
                <option value="sin_area">Sin área</option>
              </select>
              <select
                aria-label="Propiedad"
                className={control}
                value={filtros.propiedad}
                onChange={(e) =>
                  cambiar({ propiedad: e.target.value as FiltrosDeIndicadores["propiedad"] })
                }
              >
                <option value="">Propias y alquiladas</option>
                <option value="propia">Propias</option>
                <option value="alquilada">Alquiladas</option>
              </select>
            </>
          )}
          {datos?.unidades !== null && datos?.unidades !== undefined && (
            <span className="text-xs text-slate-500">
              {datos.unidades === 1 ? "1 unidad" : `${datos.unidades} unidades`}
            </span>
          )}
        </div>
      </Panel>

      {fallo ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
        >
          No se pudieron leer los indicadores: {fallo}
          <button
            type="button"
            onClick={() => cargar(filtros)}
            className="mt-2 block min-h-[44px] sm:min-h-9 rounded-lg border border-slate-300 bg-white px-4 font-semibold text-slate-700 hover:bg-slate-50"
          >
            Reintentar
          </button>
        </div>
      ) : datos === null ? (
        <p className="py-10 text-center text-sm text-slate-500">Cargando…</p>
      ) : (
        <>
          {(!t || (!t.disponibilidad && !t.mttr && !t.mtbf)) && (
            <p
              role="status"
              className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600"
            >
              No hay indicadores de órdenes disponibles para tu perfil o esta empresa no tiene el
              módulo de Órdenes de trabajo.
            </p>
          )}
          {vistaRestringida && (
            <h2 className="text-sm font-semibold text-slate-600">
              {vistaSsoma ? "Indicadores SSOMA" : "Indicadores de tu equipo"}
            </h2>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {t?.disponibilidad && (
              <Tarjeta
                nombre="Disponibilidad"
                unidad="%"
                dato={t.disponibilidad}
                mayorEsMejor
                anterior={t.disponibilidad.anterior}
                nota="Aproximada: sale de las horas perdidas en órdenes correctivas."
                barras={
                  datos.barras && (
                    <Barras
                      serie={puntosDe(datos.barras, "disponibilidad")}
                      titulo="Disponibilidad, últimas 7 semanas"
                    />
                  )
                }
              />
            )}
            {t?.mttr && (
              <Tarjeta
                nombre="MTTR (tiempo de reparación)"
                unidad="h"
                dato={t.mttr}
                mayorEsMejor={false}
                anterior={t.mttr.anterior}
                nota={`${t.mttr.reparaciones} reparaciones cerradas en el periodo.`}
                barras={
                  datos.barras && (
                    <Barras
                      serie={puntosDe(datos.barras, "mttr")}
                      titulo="MTTR, últimas 7 semanas"
                    />
                  )
                }
              />
            )}
            {t?.mtbf && datos.supuestos && (
              <Tarjeta
                nombre="MTBF (entre fallas)"
                unidad="h"
                dato={t.mtbf}
                mayorEsMejor
                anterior={t.mtbf.anterior}
                nota={`${t.mtbf.fallas} fallas; supone ${datos.supuestos.horas_de_uso_por_dia} h de uso por unidad y día.`}
                barras={
                  datos.barras && (
                    <Barras
                      serie={puntosDe(datos.barras, "mtbf")}
                      titulo="MTBF, últimas 7 semanas"
                    />
                  )
                }
              />
            )}
            {datos.cumplimiento_preventivo && datos.cumplimiento_historial && (
              <Tarjeta
                nombre="Cumplimiento del preventivo"
                unidad="%"
                dato={datos.cumplimiento_preventivo}
                mayorEsMejor
                anterior={datos.cumplimiento_historial.anterior}
                contra={`hace ${datos.periodo.dias} días`}
                nota={notaDeHistorial(datos.cumplimiento_historial.dias_de_historial)}
                barras={
                  datos.cumplimiento_historial.dias_de_historial > 0 && (
                    <Barras
                      serie={datos.cumplimiento_historial.semanas}
                      titulo="Cumplimiento del preventivo, últimas 7 semanas"
                    />
                  )
                }
              />
            )}
          </div>
          <BloquesDeIndicadores datos={datos} />
        </>
      )}
    </div>
  );
}
