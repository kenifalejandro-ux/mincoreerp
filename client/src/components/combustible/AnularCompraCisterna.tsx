// La ventana para anular una compra de cisterna: pide el motivo. La usan la lista de compras y el detalle de la compra
// en «Gestión de operaciones».
import { useState } from "react";

import type { CompraDeCisterna } from "./comprasCisternaTipos";
import { apiFetch } from "../../services/apiClient";
import { mensajeDeError } from "../../utils/mensajeDeError";

export default function AnularCompraCisterna({
  compra,
  onCerrar,
  onAnulada,
}: {
  compra: CompraDeCisterna;
  onCerrar: () => void;
  onAnulada: (mensaje: string) => void | Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const anular = async () => {
    if (motivo.trim() === "") return;
    setTrabajando(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/erp/combustible/compras-cisterna/${compra.id}/anular`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: motivo.trim() }),
      });
      if (!res.ok) {
        setError(mensajeDeError(await res.json().catch(() => ({})), "No se pudo anular."));
        return;
      }
      await onAnulada(`Compra ${compra.numero_documento} anulada.`);
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#0D1719]/90 backdrop-blur-sm flex justify-center items-center z-[60] p-4">
      <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-3 text-slate-800">
        <h3 className="text-lg font-bold">Anular la compra {compra.numero_documento}</h3>
        <p className="text-sm text-slate-600">
          Queda anulada con su motivo; no se borra. La cancha ya no la verá.
        </p>
        <label htmlFor="compra-motivo" className="text-xs font-bold text-slate-700 uppercase">
          Motivo
        </label>
        <textarea
          id="compra-motivo"
          rows={3}
          maxLength={500}
          className="w-full border border-slate-200 rounded-xl p-3 text-sm"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            className="px-4 py-2 rounded-lg text-sm font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            Volver
          </button>
          <button
            type="button"
            disabled={motivo.trim() === "" || trabajando}
            onClick={() => void anular()}
            className="px-4 py-2 rounded-lg text-sm font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
          >
            Anular compra
          </button>
        </div>
      </div>
    </div>
  );
}
