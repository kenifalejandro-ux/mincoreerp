// client/src/components/iperc/ComoSeLlena.tsx
//
// «Llenado del IPERC continuo» (#837): para cada tarea aprobada, SSOMA o el administrador deciden qué ve el trabajador al llenar su
// IPERC continuo y si puede usar lo de la última vez (#836). Los peligros de la tarea están aparte, en «Líneas Base».
import { Pencil } from "lucide-react";
import { useState } from "react";

import ElegirQueSeMuestra from "./ElegirQueSeMuestra";
import { marcarUltimaVista, ultimaEsNueva } from "./novedadUltima";
import { resumenDeLoQueSeMuestra, type Ocultos } from "./queSeMuestra";
import { useReglasDeSalida } from "./useReglasDeSalida";
import { apiFetch } from "../../services/apiClient";

interface TareaAprobada {
  id: number;
  proceso_actividad: string;
  area_frente: string | null;
  estado: string;
  por_reevaluar?: boolean;
  usar_ultima?: boolean;
  ocultos?: Ocultos;
}

const th =
  "px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest";
const celda = "px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm";
const td = `${celda} text-slate-500`;

export default function ComoSeLlena({
  lineasBase,
  puedeEditar,
  onCambio,
}: {
  lineasBase: readonly TareaAprobada[];
  puedeEditar: boolean;
  onCambio: () => void;
}) {
  const { reglas } = useReglasDeSalida();
  const [ultimaNueva, setUltimaNueva] = useState(ultimaEsNueva);
  const [eligiendo, setEligiendo] = useState<TareaAprobada | null>(null);
  // Las mismas que le salen al trabajador en el celular.
  const tareas = lineasBase.filter((t) => t.estado === "aprobado" && !t.por_reevaluar);

  const usarUltima = async (id: number, usar: boolean) => {
    marcarUltimaVista();
    setUltimaNueva(ultimaEsNueva());
    const res = await apiFetch(`/api/erp/iperc/lineas-base/${id}/usar-ultima`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usar }),
    });
    if (res.ok) onCambio();
    else alert("No se pudo cambiar. Revisa tu conexión y tus permisos.");
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Elige qué ve el trabajador en su celular al llenar el IPERC continuo de cada tarea.
      </p>
      {tareas.length === 0 ? (
        <p className="rounded-3xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Todavía no hay tareas aprobadas. Se crean y se aprueban en «Líneas Base».
        </p>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-max border-collapse text-left">
              <thead className="bg-slate-50">
                <tr>
                  <th className={th}>tarea</th>
                  <th className={th}>área/frente</th>
                  <th className={th}>qué se muestra</th>
                  <th className={th}>
                    usar lo de la última vez
                    {ultimaNueva && (
                      <span className="ml-2 rounded-full bg-[#BADC1E] px-1.5 py-0.5 text-[9px] font-extrabold text-[#0A1014]">
                        Nuevo
                      </span>
                    )}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tareas.map((t) => {
                  const resumen = resumenDeLoQueSeMuestra(t.ocultos, reglas ?? undefined);
                  return (
                    <tr key={t.id} className="transition-colors hover:bg-slate-50/50">
                      <td className={`${celda} font-semibold text-slate-800`}>
                        {t.proceso_actividad}
                      </td>
                      <td className={td}>{t.area_frente || "---"}</td>
                      <td className={td}>
                        {puedeEditar ? (
                          <button
                            type="button"
                            aria-label={`Qué se muestra: ${t.proceso_actividad}`}
                            onClick={() => setEligiendo(t)}
                            className="flex min-h-[36px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {resumen}
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        ) : (
                          resumen
                        )}
                      </td>
                      <td className={td}>
                        {puedeEditar ? (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={t.usar_ultima === true}
                            aria-label={`Usar lo de la última vez: ${t.proceso_actividad}`}
                            onClick={() => usarUltima(t.id, !t.usar_ultima)}
                            className="flex min-h-[36px] items-center gap-2"
                          >
                            <span
                              className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                                t.usar_ultima
                                  ? "justify-end bg-emerald-600"
                                  : "justify-start bg-slate-300"
                              }`}
                            >
                              <span className="h-4 w-4 rounded-full bg-white" />
                            </span>
                            <span className="font-semibold">{t.usar_ultima ? "Sí" : "No"}</span>
                          </button>
                        ) : t.usar_ultima ? (
                          "Sí"
                        ) : (
                          "No"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {eligiendo && (
        <ElegirQueSeMuestra
          lineaBaseId={eligiendo.id}
          tarea={eligiendo.proceso_actividad}
          ocultos={eligiendo.ocultos}
          reglas={reglas ?? {}}
          onCerrar={() => setEligiendo(null)}
          onGuardado={() => {
            setEligiendo(null);
            onCambio();
          }}
        />
      )}
    </div>
  );
}
