// client/src/components/iperc/ReevaluarLineaBase.tsx
//
// Re-evaluar una línea base con la matriz 5×5 de la mina. Las líneas base anteriores se evaluaron con otra matriz (4×4) y
// esa evaluación no se convierte sola: una letra y un 1-5 no salen de un 1-4 sin inventar una evaluación de seguridad.
// Quien tiene el criterio (SSOMA o la oficina) evalúa cada peligro; al guardar, la línea base vuelve a «borrador» y se
// aprueba de nuevo. Solo entonces se ofrece para llenar en el celular.
import { X } from "lucide-react";
import { useEffect, useState } from "react";

import EvaluacionDeRiesgo from "./EvaluacionDeRiesgo";
import { EVALUACION_VACIA, evaluacionCompleta, type EvaluacionMarcada } from "./evaluacionMarcada";
import { apiFetch } from "../../services/apiClient";

interface ItemDeLaLinea {
  id: number;
  etapa_actividad: string;
  peligro: string;
  riesgo: string;
  medidas_control: string;
}

export default function ReevaluarLineaBase({
  linea,
  onCerrar,
  onGuardada,
}: {
  linea: { id: number; proceso_actividad: string };
  onCerrar: () => void;
  onGuardada: () => void;
}) {
  const [items, setItems] = useState<ItemDeLaLinea[] | null>(null);
  const [marcas, setMarcas] = useState<Record<number, EvaluacionMarcada>>({});
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/erp/iperc/lineas-base/${linea.id}`);
        if (!res.ok) throw new Error();
        const cuerpo = await res.json();
        if (!vivo) return;
        setItems(cuerpo.items);
      } catch {
        if (vivo) setError("No se pudo leer la línea base.");
      }
    })();
    return () => {
      vivo = false;
    };
  }, [linea.id]);

  const faltan = (items ?? []).filter((i) => !evaluacionCompleta(marcas[i.id] ?? EVALUACION_VACIA));

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando || !items || faltan.length > 0) return;
    setGuardando(true);
    setError("");
    try {
      const res = await apiFetch(`/api/erp/iperc/lineas-base/${linea.id}/evaluacion`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: items.map((i) => ({ id: i.id, ...marcas[i.id] })) }),
      });
      if (res.ok) onGuardada();
      else {
        const cuerpo = await res.json().catch(() => ({}));
        setError(cuerpo.message || "No se pudo guardar la evaluación.");
      }
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Re-evaluar línea base"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
    >
      <form
        onSubmit={guardar}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-3xl bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-6">
          <div>
            <h2 className="text-lg font-bold text-slate-800">Re-evaluar con la matriz 5×5</h2>
            <p className="text-sm text-slate-500">
              {linea.proceso_actividad}. Se evaluó con la matriz anterior y esa evaluación no se
              convierte sola: marca probabilidad y severidad de cada peligro, antes y después de las
              medidas de control. Al guardar, la línea base vuelve a borrador para aprobarla de
              nuevo.
            </p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-6">
          {items === null && !error && <p className="text-sm text-slate-500">Cargando…</p>}
          {(items ?? []).map((i, n) => (
            <div key={i.id} className="space-y-2 rounded-xl bg-slate-50 p-4">
              <p className="text-sm font-bold text-slate-800">
                {n + 1}. {i.peligro}
              </p>
              <p className="text-xs text-slate-600">
                {i.etapa_actividad} · Riesgo: {i.riesgo}
              </p>
              <p className="text-xs text-slate-600">Medidas de control: {i.medidas_control}</p>
              <EvaluacionDeRiesgo
                valor={marcas[i.id] ?? EVALUACION_VACIA}
                onChange={(v) => setMarcas({ ...marcas, [i.id]: v })}
              />
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-slate-100 p-6">
          <p role="alert" className="text-sm text-red-600">
            {error ||
              (faltan.length > 0 && items
                ? `Falta evaluar ${faltan.length} ${faltan.length === 1 ? "peligro" : "peligros"}.`
                : "")}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando || !items || faltan.length > 0}
              className="rounded-xl bg-[#BADC1E] px-6 py-2 text-sm font-semibold text-[#0A1014] disabled:opacity-40"
            >
              {guardando ? "Guardando…" : "Guardar evaluación"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
