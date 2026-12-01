// client/src/components/mantenimiento/ResumenPreventivo.tsx
//
// Resumen del preventivo, como la maqueta: el cumplimiento contra la meta, una tarjeta por nivel y el próximo
// servicio de cada equipo (tabla en pantallas anchas, tarjetas en las demás). Tocar un equipo abre su panel;
// admin y operador registran servicios. Lo que la maqueta muestra de calendario y órdenes llega en otra entrega.
import { ChevronRight, Clock } from "lucide-react";
import type { MouseEvent } from "react";

import { AvanceDelServicio, ChipDeEstado } from "./PiezasDePreventivo";
import {
  antetitulo,
  caja,
  cantidad,
  FONDO_DE_NIVEL,
  marcarRegistrarServicioVisto,
  NOMBRE_DE_NIVEL,
  numero,
  ordenarPorUrgencia,
  panelDeEquipoEsNuevo,
  registrarServicioEsNuevo,
  TONO_DE_NIVEL,
  textoDeFaltan,
  unidadDe,
  type EquipoConPlan,
  type Nivel,
  type ResumenPreventivo,
} from "./planesPreventivo";

function Cumplimiento({ resumen }: { resumen: ResumenPreventivo }) {
  const { cumplimiento, meta, totales, equipos } = resumen;
  const conDatos = totales.al_dia + totales.proximo + totales.vencido;
  const alquilados = equipos.some((e) => e.propiedad === "alquilada" && e.estado !== "sin_datos");
  const faltan = cumplimiento === null ? null : meta - cumplimiento;
  return (
    <section
      aria-label="Cumplimiento"
      className="grid grid-cols-1 items-center gap-4 rounded-2xl border border-[#1f2d30] bg-[#111c1d] px-5 py-4 text-white lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-7"
    >
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-400">
          Cumplimiento del preventivo
        </p>
        <strong className="block text-[34px] font-extrabold leading-tight">
          {cumplimiento === null ? "—" : `${cumplimiento} %`}
        </strong>
        <small className="block text-xs text-slate-400">
          {cumplimiento === null
            ? "Todavía no hay equipos con plan y servicio registrado"
            : `${conDatos - totales.vencido} de ${cantidad(conDatos, "equipo", "equipos")} al día${
                alquilados ? " · incluye alquilados" : ""
              }`}
          {totales.sin_datos > 0 ? ` · ${numero(totales.sin_datos)} sin datos` : ""}
        </small>
      </div>
      <div className="min-w-0">
        <div aria-hidden className="relative h-3 rounded-full bg-white/15">
          <div
            className="h-full rounded-full bg-[#BADC1E]"
            style={{ width: `${cumplimiento ?? 0}%` }}
          />
          <i
            title={`Meta ${meta} %`}
            className="absolute -bottom-1.5 -top-1.5 w-[3px] -translate-x-1/2 rounded bg-white"
            style={{ left: `${meta}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between gap-3 text-xs">
          <span className="text-slate-400">Meta: {meta} %</span>
          {faltan !== null && (
            <b className="text-[#BADC1E]">
              {faltan <= 0 ? "Meta cumplida" : `Faltan ${faltan} pts`}
            </b>
          )}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#BADC1E]/15 text-[#BADC1E]">
          <Clock size={18} />
        </span>
        <div>
          <b className="block text-sm">
            {cantidad(totales.proximo, "servicio próximo", "servicios próximos")}
          </b>
          <small className="text-[11.5px] text-slate-400">Sin control de repuestos</small>
        </div>
      </div>
    </section>
  );
}

function PorNivel({ resumen }: { resumen: ResumenPreventivo }) {
  const tarjetas = resumen.niveles
    .map((n) => ({ ...n, total: n.al_dia + n.proximo + n.vencido }))
    .filter((n) => n.total > 0);
  if (tarjetas.length === 0) return null;
  return (
    <section aria-label="Por nivel" className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
      {tarjetas.map((n) => {
        const nivel = n.nivel as Nivel;
        return (
          <article key={nivel} className={`${caja} flex flex-col gap-3 p-4`}>
            <div className="flex items-center gap-3">
              <span
                className={`shrink-0 rounded-lg px-3 py-2.5 text-[11px] font-extrabold ${TONO_DE_NIVEL[nivel]}`}
              >
                MP{nivel}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="break-words text-sm font-semibold text-slate-900">
                  {NOMBRE_DE_NIVEL[nivel]}
                </h2>
                <p className="text-[11.5px] text-slate-500">
                  {cantidad(n.total, "equipo le toca", "equipos les tocan")}
                </p>
              </div>
              <p className="shrink-0 text-right leading-none">
                <strong className="text-2xl text-slate-900">{n.al_dia}</strong>
                <span className="text-sm text-slate-500">/{n.total}</span>
                <small className="mt-1 block text-[11px] font-semibold text-slate-500">
                  al día
                </small>
              </p>
            </div>
            <div aria-hidden className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${FONDO_DE_NIVEL[nivel]}`}
                style={{ width: `${(n.al_dia * 100) / n.total}%` }}
              />
            </div>
            <p className="text-xs font-bold">
              {n.vencido > 0 && (
                <span className="text-red-700">{cantidad(n.vencido, "vencido", "vencidos")}</span>
              )}
              {n.vencido > 0 && n.proximo > 0 && " · "}
              {n.proximo > 0 && (
                <span className="text-amber-700">{cantidad(n.proximo, "próximo", "próximos")}</span>
              )}
              {n.vencido === 0 && n.proximo === 0 && (
                <span className="font-normal text-slate-500">Todo al día</span>
              )}
            </p>
          </article>
        );
      })}
    </section>
  );
}

/** Lo que se escribe de un equipo en la tabla y en la tarjeta. */
function datosDeFila(e: EquipoConPlan) {
  const un = unidadDe(e.medidor_del_equipo);
  return {
    iniciales: e.placa_codigo.slice(0, 3).toUpperCase(),
    detalle: `${e.tipo}${e.propiedad === "alquilada" ? " · alquilada" : ""}`,
    lectura: `${numero(e.lectura)} ${un}`,
    en: e.proximo ? `a ${numero(e.proximo.en_lectura)} ${un}` : null,
    faltan: textoDeFaltan(e, e.medida),
  };
}

const iniciales =
  "grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-[10px] font-extrabold text-lime-700";

export default function ResumenPreventivoView({
  resumen,
  puedeRegistrar,
  onRegistrar,
  onAbrir,
  onVerPlanes,
}: {
  resumen: ResumenPreventivo;
  /** Admin y operador; Lectura solo mira. */
  puedeRegistrar: boolean;
  onRegistrar: (equipo: EquipoConPlan) => void;
  /** Abre el panel del equipo; también para Lectura. */
  onAbrir: (equipo: EquipoConPlan) => void;
  onVerPlanes: () => void;
}) {
  const equipos = ordenarPorUrgencia(resumen.equipos);
  // Si el equipo mide distinto que su plan, el servidor siempre lo rechaza: no se ofrece (la fila dice por qué).
  const accion = (e: EquipoConPlan) =>
    puedeRegistrar &&
    e.motivo !== "medidor_distinto" && (
      <button
        type="button"
        onClick={(ev) => {
          // En la fila, el botón no debe abrir además el panel.
          ev.stopPropagation();
          marcarRegistrarServicioVisto();
          onRegistrar(e);
        }}
        aria-label={`Registrar servicio de ${e.placa_codigo}`}
        className="flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-lg px-1 text-[13px] font-bold text-lime-700 hover:underline xl:min-h-9"
      >
        Registrar servicio
        {registrarServicioEsNuevo() && (
          <span className="rounded-full bg-[#BADC1E] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
            Nuevo
          </span>
        )}
        <ChevronRight size={14} />
      </button>
    );
  // El nombre del equipo es el botón que abre su panel (con teclado); con el ratón vale toda la fila.
  const abrir = (e: EquipoConPlan) => ({
    type: "button" as const,
    "aria-label": `Ver el preventivo de ${e.placa_codigo}`,
    onClick: (ev: MouseEvent) => {
      ev.stopPropagation();
      onAbrir(e);
    },
  });
  return (
    <div className="space-y-4">
      <Cumplimiento resumen={resumen} />
      <PorNivel resumen={resumen} />
      <section aria-label="Equipos con plan" className="pt-1">
        <p className={antetitulo}>Todos los equipos</p>
        <h2 className="font-semibold text-slate-900">Próximo servicio de cada equipo</h2>
        <p className="mb-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          Toca un equipo para ver su servicio
          {equipos.length > 0 && panelDeEquipoEsNuevo() && (
            <span className="rounded-full bg-[#BADC1E] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
              Nuevo
            </span>
          )}
        </p>

        {equipos.length === 0 ? (
          <div className={`${caja} p-8 text-center`}>
            <p className="text-sm text-slate-600">
              Todavía no hay equipos con plan. Crea un plan para su tipo en la pestaña Planes.
            </p>
            <button
              type="button"
              onClick={onVerPlanes}
              className="mt-3 min-h-[44px] rounded-lg bg-[#a3e635] px-4 text-sm font-semibold text-black hover:bg-[#bef264]"
            >
              Ver planes
            </button>
          </div>
        ) : (
          <div className={`${caja} overflow-hidden`}>
            <div className="hidden xl:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase tracking-wider text-slate-500">
                    {["Equipo", "Lectura", "Próximo servicio", "Faltan", "Avance", "Estado"].map(
                      (c) => (
                        <th key={c} className="px-3.5 py-3">
                          {c}
                        </th>
                      )
                    )}
                    {puedeRegistrar && <th className="px-3.5 py-3">Acción</th>}
                  </tr>
                </thead>
                <tbody>
                  {equipos.map((e) => {
                    const d = datosDeFila(e);
                    return (
                      <tr
                        key={e.equipo_id}
                        onClick={() => onAbrir(e)}
                        className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50"
                      >
                        <td className="px-3.5 py-2.5">
                          <button {...abrir(e)} className="flex items-center gap-3 text-left">
                            <span className={iniciales}>{d.iniciales}</span>
                            <span className="min-w-0 max-w-[220px]">
                              <b className="block break-all text-slate-900">{e.placa_codigo}</b>
                              <small className="block break-words text-[11px] text-slate-500">
                                {d.detalle}
                              </small>
                            </span>
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 font-bold text-slate-900">
                          {d.lectura}
                        </td>
                        {e.proximo ? (
                          <>
                            <td className="whitespace-nowrap px-3.5 py-2.5">
                              <b className="block text-slate-900">MP{e.proximo.nivel}</b>
                              <small className="text-[11px] text-slate-500">{d.en}</small>
                            </td>
                            <td
                              className={`whitespace-nowrap px-3.5 py-2.5 ${
                                e.estado === "vencido" ? "font-bold text-red-700" : "text-slate-700"
                              }`}
                            >
                              {d.faltan}
                            </td>
                            <td className="w-[130px] px-3.5 py-2.5">
                              <AvanceDelServicio equipo={e} />
                            </td>
                          </>
                        ) : (
                          <td colSpan={3} className="px-3.5 py-2.5 text-slate-500">
                            {d.faltan}
                          </td>
                        )}
                        <td className="px-3.5 py-2.5">
                          <ChipDeEstado estado={e.estado} />
                        </td>
                        {puedeRegistrar && (
                          <td className="px-3.5 py-2.5">
                            {accion(e) || <span className="text-slate-400">—</span>}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-slate-100 xl:hidden">
              {equipos.map((e) => {
                const d = datosDeFila(e);
                return (
                  <li
                    key={e.equipo_id}
                    onClick={() => onAbrir(e)}
                    className="cursor-pointer space-y-2 p-3.5"
                  >
                    <button {...abrir(e)} className="flex w-full items-start gap-3 text-left">
                      <span className={iniciales}>{d.iniciales}</span>
                      <span className="min-w-0 flex-1">
                        <b className="block break-all text-sm text-slate-900">{e.placa_codigo}</b>
                        <small className="block break-words text-[11px] text-slate-500">
                          {d.detalle} · {d.lectura}
                        </small>
                      </span>
                      <ChipDeEstado estado={e.estado} />
                    </button>
                    <p className="text-xs text-slate-700">
                      {e.proximo && (
                        <b className="text-slate-900">
                          MP{e.proximo.nivel} {d.en} ·{" "}
                        </b>
                      )}
                      <span className={e.estado === "vencido" ? "font-bold text-red-700" : ""}>
                        {d.faltan}
                      </span>
                    </p>
                    <AvanceDelServicio equipo={e} />
                    {accion(e)}
                  </li>
                );
              })}
            </ul>
            {resumen.totales.sin_plan > 0 && (
              <p className="border-t border-slate-100 px-3.5 py-2.5 text-xs text-slate-500">
                {cantidad(
                  resumen.totales.sin_plan,
                  "equipo sin plan no aparece",
                  "equipos sin plan no aparecen"
                )}{" "}
                aquí.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
