// client/src/components/iperc/ComoSeLlena.tsx
//
// «IPERC continuo · Qué se llena» (#837): para cada tarea aprobada, SSOMA o el administrador deciden qué ve el trabajador al llenar su
// IPERC continuo y si puede usar lo de la última vez (#836). Los peligros de la tarea están aparte, en «IPERC de línea base».
import { Pencil } from "lucide-react";
import { useState } from "react";

import ElegirQueSeMuestra from "./ElegirQueSeMuestra";
import { cabecera, caja, celda } from "./formatoIperc";
import { marcarUltimaVista, ultimaEsNueva } from "./novedadUltima";
import { Nuevo } from "./PiezasIperc";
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
        <p className={`${caja} p-8 text-center text-sm text-slate-500`}>
          Todavía no hay tareas aprobadas. Se crean y se aprueban en «IPERC de línea base».
        </p>
      ) : (
        <div className={caja}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-max border-collapse text-left">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className={cabecera}>Tarea</th>
                  <th className={cabecera}>Área/frente</th>
                  <th className={cabecera}>Qué se muestra</th>
                  <th className={cabecera}>
                    Usar lo de la última vez
                    {ultimaNueva && (
                      <span className="ml-2 normal-case tracking-normal">
                        <Nuevo />
                      </span>
                    )}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {tareas.map((t) => {
                  const resumen = resumenDeLoQueSeMuestra(t.ocultos, reglas ?? undefined);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className={`${celda} font-semibold text-slate-900`}>
                        {t.proceso_actividad}
                      </td>
                      <td className={celda}>{t.area_frente || "—"}</td>
                      <td className={celda}>
                        {puedeEditar ? (
                          <button
                            type="button"
                            aria-label={`Qué se muestra: ${t.proceso_actividad}`}
                            onClick={() => setEligiendo(t)}
                            className="flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-9"
                          >
                            {resumen}
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        ) : (
                          resumen
                        )}
                      </td>
                      <td className={celda}>
                        {puedeEditar ? (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={t.usar_ultima === true}
                            aria-label={`Usar lo de la última vez: ${t.proceso_actividad}`}
                            onClick={() => usarUltima(t.id, !t.usar_ultima)}
                            className="flex min-h-[44px] items-center gap-2 sm:min-h-9"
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
