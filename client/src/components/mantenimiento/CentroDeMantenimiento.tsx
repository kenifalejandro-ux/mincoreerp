// client/src/components/mantenimiento/CentroDeMantenimiento.tsx
//
// El Centro de mantenimiento, con la disposición de la maqueta aprobada: saludo y botones de acción, las cuatro
// cifras, «Requieren tu atención», «Estado de la flota», la actividad del turno, las órdenes por tipo y el
// estado por área. La actividad se lee aparte (ActividadDelTurno.tsx). Lo que viene de Checklists u Órdenes de trabajo solo se dibuja si la persona tiene el módulo
// (el servidor lo manda en null si no); lo que aún no se construye ocupa su sitio con «Pronto» y no inventa
// cifras. Las piezas están en PanelesDelCentro.tsx.
import {
  CalendarClock,
  ClipboardCheck,
  Clock,
  Moon,
  Plus,
  Tractor,
  Truck,
  Wrench,
} from "lucide-react";

import ActividadDelTurno from "./ActividadDelTurno";
import {
  avisosDelCentro,
  fechaLarga,
  notaDeEstados,
  notaDeSinChecklist,
  notaDeUrgentes,
  saludoSegunHora,
  type DestinoDelCentro,
} from "./centroDeMantenimiento";
import type { ResumenMantenimiento } from "./mantenimientoApi";
import {
  EstadoDeLaFlota,
  EstadoPorArea,
  OrdenesPorTipo,
  RequierenAtencion,
  Tarjeta,
  UnidadesPorEstado,
} from "./PanelesDelCentro";
import { usePuedeEscribir } from "../comunes/usePuedeEscribir";

/** Cuántas columnas llevan las cifras de arriba según cuántas se muestran. */
const COLUMNAS: Record<number, string> = {
  1: "xl:grid-cols-1",
  2: "xl:grid-cols-2",
  3: "xl:grid-cols-3",
  4: "xl:grid-cols-4",
};

export default function CentroDeMantenimiento({
  resumen,
  error,
  vistaLider = false,
  vistaSsoma = false,
  onIr,
  onAbrirArea,
}: {
  resumen: ResumenMantenimiento | null;
  error: string | null;
  vistaLider?: boolean;
  vistaSsoma?: boolean;
  onIr: (destino: DestinoDelCentro) => void;
  onAbrirArea: (area: string) => void;
}) {
  const ahora = new Date();
  const puedeAsignar = usePuedeEscribir("ordenes_trabajo");
  const ordenes = resumen?.ordenes ?? null;
  const checklists = resumen?.checklists ?? null;
  const vistaRestringida = vistaLider || vistaSsoma;
  const resumenLider = vistaLider && resumen?.vista_lider_resumida;
  const puedeVerResumenUnidades = resumen?.total !== null && resumen?.total !== undefined;
  const puedeVerEstado = resumen?.estados !== null && resumen?.estados !== undefined;
  const puedeVerOrdenes = ordenes?.abiertas !== null && ordenes?.abiertas !== undefined;
  const puedeVerAvisos =
    resumen !== null &&
    (resumen.sin_area !== null ||
      resumen.por_importar !== null ||
      ordenes?.sin_mecanico != null ||
      ordenes?.por_conformar != null ||
      checklists?.no_aptos_hoy != null ||
      checklists?.por_autorizar != null ||
      checklists?.sin_checklist_hoy != null ||
      checklists?.sin_visto_bueno != null ||
      resumen.fatiga?.no_conducen_hoy != null ||
      resumen.fatiga?.sin_revision != null);
  const aEquipos = () => onIr({ seccion: "equipos" });
  const aOrdenes = () => onIr({ seccion: "ordenes" });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
            Mantenimiento /{" "}
            {vistaSsoma
              ? "Centro SSOMA"
              : vistaLider
                ? "Resumen de tu equipo"
                : "Centro de mantenimiento"}
          </p>
          <h1 className="text-3xl font-semibold text-slate-900 mt-1">
            {saludoSegunHora(ahora.getHours())}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {resumenLider
              ? `Cifras de tu alcance al ${fechaLarga(ahora)}.`
              : `Situación de tus unidades al ${fechaLarga(ahora)}.`}
          </p>
        </div>
        {!vistaLider && !vistaSsoma && (
          <div className="flex flex-wrap items-center gap-2">
            {ordenes && (
              <button
                disabled
                title="Llega cuando Órdenes de trabajo esté dentro del ecosistema"
                className="flex items-center gap-2 h-10 px-4 rounded-lg bg-[#BADC1E]/50 text-[#0A1014]/60 text-sm font-semibold cursor-default"
              >
                <Plus size={16} /> Nueva OT
              </button>
            )}
            <button
              disabled
              title="Llega con Mantenimiento preventivo"
              className="flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-300 bg-white text-slate-400 text-sm font-semibold cursor-default"
            >
              <CalendarClock size={16} /> Programar MP
            </button>
          </div>
        )}
      </header>

      {error && (
        <p
          role="alert"
          className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
        >
          {resumen ? "No se pudo actualizar; ves los datos de la última lectura. " : ""}
          {error}
        </p>
      )}

      {resumen && resumen.total === 0 && !vistaLider && !vistaSsoma && (
        <section className="bg-white border border-slate-200 rounded-xl shadow-sm p-8 text-center">
          <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#BADC1E]/25 text-[#3f6212]">
            <Truck size={22} />
          </span>
          <h2 className="text-lg font-semibold text-slate-900">Todavía no hay equipos</h2>
          <p className="mt-1 mb-4 text-sm text-slate-500">
            Regístralos uno por uno o impórtalos desde un Excel.
          </p>
          <button
            onClick={aEquipos}
            className="h-10 px-5 rounded-lg bg-[#BADC1E] text-[#0A1014] text-sm font-semibold hover:brightness-95"
          >
            Ir a Equipos
          </button>
        </section>
      )}

      {resumenLider && resumen && (
        <section aria-label="Resumen del equipo" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {puedeVerResumenUnidades && (
              <Tarjeta
                etiqueta="Unidades de tu alcance"
                valor={resumen.total!}
                nota={
                  resumen.estados
                    ? `${resumen.estados.operativas} operativas · ${resumen.estados.en_mantenimiento} en mantenimiento · ${resumen.estados.detenidas} detenidas`
                    : "Unidades de tu alcance"
                }
                Icono={Tractor}
                tono="green"
              />
            )}
            {puedeVerOrdenes && (
              <Tarjeta
                etiqueta="Órdenes abiertas"
                valor={ordenes.abiertas!}
                nota={ordenes.urgentes === null ? "" : notaDeUrgentes(ordenes.urgentes)}
                Icono={Wrench}
                tono="amber"
              />
            )}
            {ordenes?.del_mes && (
              <article className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
                <h2 className="text-xs font-semibold text-slate-500">Órdenes de este mes</h2>
                <p className="mt-2 text-sm text-slate-700">
                  Correctivas: <b className="text-slate-900">{ordenes.del_mes.correctivo}</b>
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  Preventivas: <b className="text-slate-900">{ordenes.del_mes.preventivo}</b>
                </p>
              </article>
            )}
          </div>
          {resumenLider && !puedeVerResumenUnidades && !puedeVerOrdenes && !ordenes?.del_mes && (
            <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
              No hay cifras disponibles para tu perfil.
            </p>
          )}
          {resumen.total === 0 && (
            <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
              No hay unidades dentro de tu alcance.
            </p>
          )}
        </section>
      )}

      {vistaSsoma && resumen && (
        <section
          aria-label="Indicadores SSOMA"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {checklists?.hechos_hoy !== null && checklists?.hechos_hoy !== undefined && (
            <Tarjeta
              etiqueta="Checklists de hoy"
              valor={checklists.hechos_hoy}
              nota="Revisiones registradas hoy"
              Icono={ClipboardCheck}
              tono="blue"
            />
          )}
          {checklists?.sin_checklist_hoy && (
            <Tarjeta
              etiqueta="Pendientes de checklist"
              valor={checklists.sin_checklist_hoy.total}
              nota="Unidades sin revisión hoy"
              Icono={Clock}
              tono="amber"
            />
          )}
          {checklists?.no_aptos_hoy && (
            <Tarjeta
              etiqueta="Unidades no aptas"
              valor={checklists.no_aptos_hoy.total}
              nota="Registradas hoy"
              Icono={ClipboardCheck}
              tono="red"
            />
          )}
          {checklists?.por_autorizar && (
            <Tarjeta
              etiqueta="Salidas por autorizar"
              valor={checklists.por_autorizar.total}
              nota="Checklists pendientes"
              Icono={Clock}
              tono="amber"
            />
          )}
          {checklists?.sin_visto_bueno && (
            <Tarjeta
              etiqueta="Checklists de líderes"
              valor={checklists.sin_visto_bueno.total}
              nota="Sin visto bueno de SSOMA"
              Icono={ClipboardCheck}
              tono="amber"
              onClick={() => onIr({ seccion: "checklists", filtros: { sinVistoBueno: true } })}
            />
          )}
          {resumen.fatiga?.no_conducen_hoy && (
            <Tarjeta
              etiqueta="Sin conducir hoy"
              valor={resumen.fatiga.no_conducen_hoy.total}
              nota="Por fatiga o evaluación médica"
              Icono={Moon}
              tono="red"
              onClick={() => onIr({ seccion: "fatiga", filtros: { resultado: "alerta" } })}
            />
          )}
          {resumen.fatiga?.sin_revision && (
            <Tarjeta
              etiqueta="Fatigas sin revisar"
              valor={resumen.fatiga.sin_revision.total}
              nota="Esperan una firma"
              Icono={Moon}
              tono="amber"
              onClick={() => onIr({ seccion: "fatiga", filtros: { sinRevision: true } })}
            />
          )}
          {(!checklists ||
            (checklists.hechos_hoy === null &&
              checklists.sin_checklist_hoy === null &&
              checklists.no_aptos_hoy === null &&
              checklists.por_autorizar === null)) && (
            <p className="text-sm text-slate-500">No hay cifras SSOMA disponibles.</p>
          )}
        </section>
      )}

      {vistaLider && !resumenLider && resumen && puedeVerResumenUnidades && resumen.total === 0 && (
        <section
          aria-label="Sin unidades en tu equipo"
          className="rounded-xl border border-slate-200 bg-white p-8 text-center"
        >
          <Tractor size={32} className="mx-auto text-slate-400" aria-hidden />
          <b className="mt-2 block text-slate-900">Tu equipo todavía no tiene unidades</b>
          <p className="mt-1 text-sm text-slate-500">
            Aquí ves las unidades que te asignaron y las que tus conductores tienen a su nombre. Si
            falta alguna, pide al administrador que la asigne.
          </p>
        </section>
      )}

      {!resumenLider && !vistaSsoma && resumen && puedeVerResumenUnidades && resumen.total! > 0 && (
        <>
          <section
            aria-label="Resumen del mantenimiento"
            className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${
              COLUMNAS[
                [
                  puedeVerEstado,
                  puedeVerOrdenes,
                  checklists?.hechos_hoy !== null && checklists?.hechos_hoy !== undefined,
                ].filter(Boolean).length
              ]
            }`}
          >
            {puedeVerEstado && (
              <Tarjeta
                etiqueta="Unidades operativas"
                valor={`${resumen.estados!.operativas} de ${resumen.total}`}
                nota={notaDeEstados(resumen.estados!)}
                Icono={Tractor}
                tono="green"
                onClick={aEquipos}
              />
            )}
            {puedeVerOrdenes && (
              <Tarjeta
                etiqueta="Órdenes abiertas"
                valor={ordenes.abiertas!}
                nota={ordenes.urgentes === null ? "" : notaDeUrgentes(ordenes.urgentes)}
                Icono={Wrench}
                tono="amber"
                onClick={vistaLider ? undefined : aOrdenes}
              />
            )}
            <Tarjeta
              etiqueta="Preventivos vencidos"
              valor="—"
              nota="Llega con Mantenimiento preventivo"
              Icono={Clock}
              tono="red"
            />
            {checklists?.hechos_hoy !== null &&
              checklists?.hechos_hoy !== undefined &&
              resumen.total !== null && (
                <Tarjeta
                  etiqueta="Checklists de hoy"
                  valor={`${checklists.hechos_hoy} de ${resumen.total}`}
                  nota={
                    checklists.sin_checklist_hoy
                      ? notaDeSinChecklist(checklists.sin_checklist_hoy.total)
                      : "Revisiones registradas hoy"
                  }
                  Icono={ClipboardCheck}
                  tono="blue"
                  onClick={() => onIr({ seccion: "checklists" })}
                />
              )}
          </section>

          {puedeVerAvisos && (
            <RequierenAtencion
              avisos={avisosDelCentro(resumen, puedeAsignar)}
              onIr={onIr}
              soloLectura={vistaLider}
            />
          )}
          {puedeVerEstado && <EstadoDeLaFlota resumen={resumen} />}

          {!vistaRestringida && (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-4">
              <ActividadDelTurno />
              {ordenes?.del_mes ? (
                <OrdenesPorTipo delMes={ordenes.del_mes} onVer={aOrdenes} />
              ) : (
                puedeVerEstado && <UnidadesPorEstado estados={resumen.estados} />
              )}
            </div>
          )}

          <EstadoPorArea resumen={resumen} onAbrir={onAbrirArea} soloLectura={vistaLider} />
        </>
      )}

      {!resumen && !error && (
        <p className="text-sm text-slate-500 flex items-center gap-2">
          <Wrench size={14} /> Cargando…
        </p>
      )}
    </div>
  );
}
