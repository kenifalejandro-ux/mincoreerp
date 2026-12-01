// client/src/components/mantenimiento/LecturasDelEquipo.tsx
//
// Las lecturas del medidor de un equipo, al final de su panel. Admin y operador anotan una y anulan las que
// estén mal; la que dejó un servicio se anula desde el servicio. Se lee con señal.
import { Plus } from "lucide-react";

import { lecturasDeEquipo } from "./mantenimientoApi";
import { ChipDeNivel } from "./PiezasDePreventivo";
import {
  antetitulo,
  caja,
  fechaYHora,
  lecturasEsNuevo,
  numero,
  unidadDe,
  type EquipoConPlan,
  type LecturaDelEquipo,
} from "./planesPreventivo";
import { useListaDelPanel } from "./useListaDelPanel";

const marca = "rounded-full px-2 py-0.5 text-[10px] font-extrabold";
const pedirLecturas = (equipoId: number) => lecturasDeEquipo(equipoId).then((r) => r.lecturas);

export default function LecturasDelEquipo({
  equipo,
  actualizando,
  desactualizado,
  onAnotar,
  onAnular,
}: {
  equipo: EquipoConPlan;
  /** El panel se está releyendo, o no pudo: no se escribe sobre datos atrasados. */
  actualizando: boolean;
  desactualizado: boolean;
  /** Solo para quien puede escribir. */
  onAnotar?: () => void;
  onAnular?: (lectura: LecturaDelEquipo) => void;
}) {
  const { seccion, filas, fallo, releyendo, reintentar } = useListaDelPanel(
    equipo,
    actualizando,
    pedirLecturas
  );
  const alDia = !releyendo && !desactualizado && !fallo;

  return (
    <section
      ref={seccion}
      tabIndex={-1}
      aria-label="Lecturas del medidor"
      className={`${caja} p-5 outline-none`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className={antetitulo}>
            {equipo.medidor_del_equipo === "horometro" ? "Horómetro" : "Odómetro"}
          </p>
          <h3 className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
            Lecturas del medidor
            {lecturasEsNuevo() && (
              <span className={`${marca} bg-[#BADC1E] text-[#0A1014]`}>Nuevo</span>
            )}
          </h3>
        </div>
        {onAnotar && alDia && (
          <button
            type="button"
            onClick={onAnotar}
            className="flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#a3e635] px-4 text-sm font-semibold text-black hover:bg-[#bef264] sm:min-h-10"
          >
            <Plus size={16} /> Anotar lectura
          </button>
        )}
      </div>

      {fallo && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          <span>No se pudieron cargar las lecturas.</span>
          <button
            type="button"
            onClick={reintentar}
            className="min-h-[44px] rounded-lg border border-red-300 bg-white px-4 font-semibold sm:min-h-9"
          >
            Reintentar
          </button>
        </div>
      )}
      {!filas && !fallo && <p className="mt-3 text-sm text-slate-500">Cargando…</p>}
      {filas && releyendo && (
        <p role="status" className="mt-3 text-sm font-semibold text-slate-600">
          Actualizando…
        </p>
      )}
      {filas?.length === 0 && (
        <p className="mt-3 text-sm text-slate-500">Todavía no hay lecturas anotadas.</p>
      )}
      {filas && filas.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100">
          {filas.map((l) => {
            const valor = `${numero(l.valor)} ${unidadDe(l.tipo)}`;
            const cuando = fechaYHora(l.leido_en);
            const anulada = l.anulada_en !== null;
            return (
              <li key={l.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <b className={anulada ? "text-slate-500 line-through" : "text-slate-900"}>
                      {valor}
                    </b>
                    <span className="text-slate-600">{cuando}</span>
                    {l.servicio_nivel && <ChipDeNivel nivel={l.servicio_nivel} />}
                    {anulada && (
                      <span className={`${marca} bg-slate-200 text-slate-700`}>Anulada</span>
                    )}
                  </p>
                  <p className="break-words text-[11px] text-slate-500">
                    Anotada por {l.registrado_por ?? "un usuario que ya no está"}
                    {l.origen === "checklist" ? " en un checklist" : ""}
                  </p>
                  {anulada && (
                    <p className="break-words text-xs text-slate-600">
                      Anulada el {fechaYHora(l.anulada_en!)}
                      {l.anulada_por_nombre ? ` por ${l.anulada_por_nombre}` : ""}:{" "}
                      {l.motivo_anulacion}
                    </p>
                  )}
                  {l.servicio_nivel && !anulada && (
                    <p className="text-xs text-slate-600">
                      Es de un servicio MP{l.servicio_nivel}: se anula desde el servicio.
                    </p>
                  )}
                </div>
                {onAnular && alDia && !anulada && !l.servicio_nivel && (
                  <button
                    type="button"
                    onClick={() => onAnular(l)}
                    aria-label={`Anular la lectura de ${valor} del ${cuando}`}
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
