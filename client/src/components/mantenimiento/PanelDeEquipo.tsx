// client/src/components/mantenimiento/PanelDeEquipo.tsx
//
// El panel «Servicio de preventivo» de un equipo, como la maqueta: qué le pasa, su lectura, el próximo servicio,
// dónde va en el ciclo del plan, qué se hace en ese servicio y, al final, su historial y sus lecturas. Admin y
// operador registran, anotan lecturas y anulan. El kit del catálogo se compara con el stock de Almacén si la empresa lo tiene.
import { Check, Clock, Info } from "lucide-react";
import { useEffect, useRef } from "react";

import HistorialDeServicios from "./HistorialDeServicios";
import KitConStock from "./KitConStock";
import { kitDelServicio } from "./kitDelPlan";
import LecturasDelEquipo from "./LecturasDelEquipo";
import { AvanceDelServicio, ChipDeEstado } from "./PiezasDePreventivo";
import {
  antetitulo,
  avisoDelEquipo,
  caja,
  marcarRegistrarServicioVisto,
  nivelQueIncluye,
  numero,
  registrarServicioEsNuevo,
  unidadDe,
  type EquipoConPlan,
  type EstadoPreventivo,
  type LecturaDelEquipo,
  type PlanPreventivo,
  type ServicioRegistrado,
} from "./planesPreventivo";
import PanelDeDetalle from "../proveedores/PanelDeDetalle";

const AVISO: Record<EstadoPreventivo, { fondo: string; icono: string }> = {
  vencido: { fondo: "border-red-200 bg-red-50", icono: "bg-red-600" },
  proximo: { fondo: "border-amber-200 bg-amber-50", icono: "bg-amber-600" },
  al_dia: { fondo: "border-emerald-200 bg-emerald-50", icono: "bg-emerald-600" },
  sin_datos: { fondo: "border-slate-200 bg-white", icono: "bg-slate-500" },
};

const tarjeta = `${caja} flex min-w-0 flex-col gap-1.5 p-3.5 sm:px-[18px] sm:py-4`;
const cifra = "break-words text-base font-bold text-slate-900 sm:text-[19px]";

export default function PanelDeEquipo({
  equipo,
  plan,
  conAlmacen,
  actualizando,
  conFormulario,
  desactualizado,
  onReintentar,
  onRegistrar,
  onAnular,
  onAnotarLectura,
  onAnularLectura,
  onCerrar,
}: {
  equipo: EquipoConPlan;
  plan: PlanPreventivo;
  /** La empresa tiene Almacén: el kit se compara con el stock. */
  conAlmacen: boolean;
  /** Se está volviendo a leer: lo que se ve todavía es lo anterior. */
  actualizando: boolean;
  /** Hay un formulario abierto encima: el foco es suyo. */
  conFormulario: boolean;
  /** La última lectura del servidor falló. */
  desactualizado: boolean;
  onReintentar: () => void;
  /** Solo para quien puede escribir. */
  onRegistrar?: () => void;
  onAnular?: (servicio: ServicioRegistrado) => void;
  onAnotarLectura?: () => void;
  onAnularLectura?: (lectura: LecturaDelEquipo) => void;
  onCerrar: () => void;
}) {
  const { proximo, ultimo, estado } = equipo;
  const aviso = avisoDelEquipo(equipo);
  const Icono = estado === "al_dia" ? Check : estado === "sin_datos" ? Info : Clock;
  const lectura = `${numero(equipo.lectura)} ${unidadDe(equipo.medidor_del_equipo)}`;
  // Como en la maqueta: al día no hay nada que registrar desde el aviso (queda el botón de la lista). Con otro
  // medidor, el servidor siempre lo rechazaría. Sobre datos atrasados tampoco se ofrece.
  const ofreceRegistrar =
    onRegistrar &&
    !actualizando &&
    !desactualizado &&
    estado !== "al_dia" &&
    equipo.motivo !== "medidor_distinto";
  const detalle = proximo ? plan.niveles[`${proximo.nivel}`] : undefined;
  const kit = proximo ? kitDelServicio(plan, proximo.nivel) : [];
  const incluye = proximo ? nivelQueIncluye(plan, proximo.nivel) : null;
  // Si el control que tenía el foco desaparece (al guardar o reintentar), vuelve al panel y no a la página de atrás.
  const contenido = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (conFormulario || document.activeElement !== document.body) return;
    contenido.current?.closest<HTMLElement>('[role="dialog"]')?.focus();
  });

  return (
    <PanelDeDetalle
      etiqueta="Servicio de preventivo"
      titulo="Servicio de preventivo"
      onCerrar={onCerrar}
    >
      <div ref={contenido} className="space-y-4">
        <header className="flex items-start gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[#0A1014] text-[#BADC1E]">
            <Clock size={22} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 break-all text-2xl font-semibold text-slate-900">
                {equipo.placa_codigo}
                {proximo ? ` · MP${proximo.nivel}` : ""}
              </h2>
              <ChipDeEstado estado={estado} />
            </div>
            <p className="mt-1 break-words text-sm text-slate-600">
              {equipo.tipo} · plan cada {numero(plan.intervalo)}{" "}
              {plan.medida === "horometro" ? "horas" : "km"}
              {equipo.propiedad === "alquilada" ? " · alquilada" : ""}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
              <Clock size={14} /> {lectura}
            </p>
          </div>
        </header>

        {desactualizado && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-700"
          >
            <span>No se pudo actualizar: lo que ves puede estar atrasado.</span>
            <button
              type="button"
              onClick={onReintentar}
              className="min-h-[44px] rounded-lg border border-red-300 bg-white px-4 font-semibold sm:min-h-9"
            >
              Reintentar
            </button>
          </div>
        )}

        <section
          aria-label="Aviso"
          className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${AVISO[estado].fondo}`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3.5">
            <span
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white ${AVISO[estado].icono}`}
            >
              <Icono size={22} />
            </span>
            <div className="min-w-0">
              <b className="block break-words text-[15px] text-slate-900">{aviso.titulo}</b>
              <span className="block break-words text-[13px] text-slate-600">{aviso.detalle}</span>
            </div>
          </div>
          {actualizando && (
            <p role="status" className="shrink-0 text-sm font-semibold text-slate-600">
              Actualizando…
            </p>
          )}
          {ofreceRegistrar && (
            <button
              type="button"
              onClick={() => {
                marcarRegistrarServicioVisto();
                onRegistrar();
              }}
              className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#a3e635] px-4 text-sm font-semibold text-black hover:bg-[#bef264] sm:min-h-10"
            >
              Registrar servicio
              {registrarServicioEsNuevo() && (
                <span className="rounded-full bg-[#0A1014] px-2 py-0.5 text-[10px] font-extrabold text-[#BADC1E]">
                  Nuevo
                </span>
              )}
            </button>
          )}
        </section>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 lg:gap-3.5">
          <section aria-label="Lectura actual" className={tarjeta}>
            <p className={antetitulo}>Lectura actual</p>
            <b className={cifra}>{lectura}</b>
            <small className="text-[11px] text-slate-500">
              {ultimo ? `Último MP: ${numero(ultimo.lectura)}` : "Sin un servicio que cuente"}
            </small>
          </section>
          <section aria-label="Próximo servicio" className={tarjeta}>
            <p className={antetitulo}>Próximo servicio</p>
            <b className={cifra}>
              {proximo
                ? `MP${proximo.nivel} a ${numero(proximo.en_lectura)} ${unidadDe(plan.medida)}`
                : "—"}
            </b>
            <AvanceDelServicio equipo={equipo} />
          </section>
          <section aria-label="Ciclo del plan" className={tarjeta}>
            <p className={antetitulo}>Ciclo del plan</p>
            <ol className="mt-1 flex flex-wrap items-center gap-2">
              {plan.ciclo.map((n, i) => {
                // Solo la posición que toca: un nivel puede repetirse en el ciclo.
                const toca = proximo?.paso === i;
                return (
                  <li key={i} className="flex items-center gap-2">
                    <span
                      aria-current={toca ? "step" : undefined}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                        toca
                          ? "border-[#a3e635] bg-[#a3e635] text-black"
                          : "border-slate-200 bg-slate-50 text-slate-500"
                      }`}
                    >
                      MP{n}
                    </span>
                    {i < plan.ciclo.length - 1 && (
                      <span aria-hidden className="text-slate-400">
                        →
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        {proximo && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_270px] xl:grid-cols-[minmax(0,1fr)_310px]">
            <section aria-label="Tareas del servicio" className={`${caja} min-w-0 p-5`}>
              <p className={antetitulo}>
                MP{proximo.nivel}
                {incluye ? ` · incluye todo el MP${incluye}` : ""}
              </p>
              <h3 className="font-semibold text-slate-900">Tareas del servicio</h3>
              {detalle?.tareas.length ? (
                <ul className="mt-3 space-y-2 text-sm text-slate-800">
                  {detalle.tareas.map((t, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <Check size={14} className="mt-[3px] shrink-0 text-emerald-600" />
                      <span className="min-w-0 break-words">{t}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-slate-500">Sin tareas definidas para este nivel.</p>
              )}
            </section>
            <section aria-label="Kit del servicio" className={`${caja} min-w-0 p-5`}>
              <p className={antetitulo}>Repuestos</p>
              <h3 className="font-semibold text-slate-900">Kit del servicio</h3>
              {kit.length > 0 && (
                <>
                  {incluye && (
                    <p className="mt-1 text-xs text-slate-500">
                      Suma lo del MP{incluye}: el servicio lleva todo el kit hasta este nivel.
                    </p>
                  )}
                  <KitConStock items={kit} conAlmacen={conAlmacen} />
                </>
              )}
              {detalle?.repuestos.length ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {detalle.repuestos.map((r, i) => (
                    <li
                      key={i}
                      className="max-w-full break-words rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
                    >
                      {r}
                    </li>
                  ))}
                </ul>
              ) : (
                kit.length === 0 && <p className="mt-3 text-sm text-slate-500">Sin kit definido.</p>
              )}
            </section>
          </div>
        )}

        <HistorialDeServicios
          key={`servicios-${equipo.equipo_id}`}
          equipo={equipo}
          actualizando={actualizando}
          desactualizado={desactualizado}
          onAnular={onAnular}
        />
        <LecturasDelEquipo
          key={`lecturas-${equipo.equipo_id}`}
          equipo={equipo}
          actualizando={actualizando}
          desactualizado={desactualizado}
          onAnotar={onAnotarLectura}
          onAnular={onAnularLectura}
        />
      </div>
    </PanelDeDetalle>
  );
}
