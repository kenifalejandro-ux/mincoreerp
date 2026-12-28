// client/src/components/iperc/RechazarIperc.tsx
//
// Rechazar un IPERC con su motivo (#803): es obligatorio, porque es lo que lee quien lo llenó para corregirlo.
import { X } from "lucide-react";
import { useState } from "react";

import { apiFetch } from "../../services/apiClient";

const MAX = 500;

export default function RechazarIperc({
  iperc,
  onCerrar,
  onRechazado,
}: {
  iperc: { id: number; area_frente: string; usuario_nombre: string };
  onCerrar: () => void;
  onRechazado: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);

  const rechazar = async () => {
    if (guardando) return;
    if (motivo.trim().length < 3) {
      setProblema("Escribe el motivo (al menos 3 letras): lo lee quien llenó el IPERC.");
      return;
    }
    setGuardando(true);
    setProblema(null);
    try {
      const res = await apiFetch(`/api/erp/iperc/${iperc.id}/estado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: "rechazado", motivo: motivo.trim() }),
      });
      if (res.ok) {
        onRechazado();
        return;
      }
      const cuerpo = await res.json().catch(() => ({}));
      setProblema(cuerpo.message || "No se pudo rechazar el IPERC.");
    } catch {
      setProblema("No se pudo rechazar el IPERC. Revisa tu conexión.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Rechazar el IPERC"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold">Rechazar</h3>
            <p className="text-sm text-slate-600">
              IPERC #{iperc.id} · {iperc.area_frente} · lo llenó {iperc.usuario_nombre}
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onCerrar}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-300"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="space-y-1">
          <label htmlFor="iperc-motivo" className="text-xs font-bold uppercase text-slate-500">
            Motivo
          </label>
          <textarea
            id="iperc-motivo"
            rows={3}
            maxLength={MAX}
            placeholder="Qué tiene que corregir"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:ring-2 focus:ring-slate-900"
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setProblema(null);
            }}
          />
          <p className="text-xs text-slate-500">
            {iperc.usuario_nombre} lo ve al instante, con tu nombre y la hora.
          </p>
        </div>
        {problema && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {problema}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCerrar}
            className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={guardando}
            onClick={() => void rechazar()}
            className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-bold text-white disabled:opacity-50"
          >
            {guardando ? "Rechazando…" : "Rechazar IPERC"}
          </button>
        </div>
      </div>
    </div>
  );
}
