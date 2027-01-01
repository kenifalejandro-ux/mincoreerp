// client/src/components/checklists/FirmarChecklist.tsx
//
// La ventana con que el líder de mina firma el checklist de su conductor: el resumen de lo que respondió (las fallas
// primero, el resto a un toque) y su firma. No decide la salida: eso es DecidirSalida. Necesita señal.
import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { ListaDeFotosDeFallas } from "./FotosDelChecklist";
import { resultadoDe } from "./registro";
import { apiFetch } from "../../services/apiClient";
import FirmaDigital from "../firmas/FirmaDigital";
import { cuandoFue, cuandoSeLleno } from "../mantenimiento/actividadDelTurno";
import type { DetalleDeChecklist } from "../mantenimiento/checklistsMantenimiento";

const RESPUESTA = { bien: "Bien", malo: "Falla", na: "No aplica" } as const;

export default function FirmarChecklist({
  id,
  unidad,
  onFirmado,
  onCerrar,
}: {
  id: number;
  unidad: string;
  onFirmado: () => void;
  onCerrar: () => void;
}) {
  const [c, setC] = useState<(DetalleDeChecklist & { firmada_en: string | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    apiFetch(`/api/erp/checklists/${id}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("No se pudo abrir el checklist.");
        const leido = await res.json();
        if (vigente) setC(leido);
      })
      .catch((e: unknown) => {
        if (!vigente) return;
        setError(
          e instanceof TypeError
            ? "Sin conexión: firmar necesita señal."
            : "No se pudo abrir el checklist."
        );
      });
    return () => {
      vigente = false;
    };
  }, [id]);

  const fallas = c?.items.filter((i) => i.estado === "malo") ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Firmar el checklist de ${unidad}`}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div className="min-w-0">
            <h3 className="text-xl font-bold">Firmar el checklist</h3>
            <p className="break-words text-sm text-slate-500">
              {unidad}
              {c ? ` · ${c.usuario_nombre} · ${cuandoSeLleno(c)}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200"
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="space-y-4 p-5">
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}
          {!c && !error && <p className="text-sm text-slate-500">Cargando…</p>}
          {c && (
            <>
              <dl className="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-4 text-sm">
                <div className="flex items-center justify-between gap-3 py-3">
                  <dt className="text-slate-500">Resultado</dt>
                  <dd className={`text-right font-bold ${resultadoDe(c.resultado).clase}`}>
                    {resultadoDe(c.resultado).texto}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-3">
                  <dt className="text-slate-500">Firma del conductor</dt>
                  <dd className="text-right font-bold text-slate-900">
                    {c.firmada_en ? cuandoFue(c.firmada_en) : "Todavía no firmó"}
                  </dd>
                </div>
              </dl>

              {fallas.length > 0 && (
                <section aria-label="Lo que falló" className="space-y-2">
                  <h4 className="text-xs font-bold uppercase text-slate-500">Lo que falló</h4>
                  <ul className="space-y-2">
                    {fallas.map((i) => (
                      <li
                        key={i.id}
                        className="break-words rounded-xl bg-slate-50 p-3 text-sm text-slate-700"
                      >
                        <b>{i.descripcion}</b>
                        {i.critica && <span className="font-bold text-red-700"> · crítica</span>}
                        {i.observacion && <span className="block">{i.observacion}</span>}
                      </li>
                    ))}
                  </ul>
                  <ListaDeFotosDeFallas checklistId={id} />
                </section>
              )}
              {c.observaciones_generales && (
                <p className="break-words text-sm text-slate-700">
                  <b>Observaciones:</b> {c.observaciones_generales}
                </p>
              )}

              <details className="rounded-2xl border border-slate-200 px-4">
                <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-slate-700">
                  Ver todas las respuestas ({c.items.length})
                </summary>
                <ul className="divide-y divide-slate-200 pb-2 text-sm">
                  {c.items.map((i) => (
                    <li key={i.id} className="flex items-start justify-between gap-3 py-2">
                      <span className="min-w-0 break-words text-slate-700">{i.descripcion}</span>
                      <b
                        className={`shrink-0 ${i.estado === "malo" ? "text-red-700" : "text-slate-900"}`}
                      >
                        {RESPUESTA[i.estado]}
                      </b>
                    </li>
                  ))}
                </ul>
              </details>

              <FirmaDigital
                registroTipo="checklist_lider"
                registroId={String(id)}
                onFirmado={onFirmado}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
