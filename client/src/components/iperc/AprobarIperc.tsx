// client/src/components/iperc/AprobarIperc.tsx
//
// «Aprobar y firmar» un IPERC (#771, PR 3a). Quien autoriza la tarea firma: su firma queda impresa junto a su nombre en el
// formato de la mina («Supervisor que autoriza la tarea o trabajo»), y puede dejar una observación o recomendación y una
// medida correctiva (las dos opcionales). Si la empresa no tiene el módulo de firmas, solo se escribe lo opcional y se
// aprueba como siempre. El servidor es quien exige la firma: si falta, contesta 409 y aquí se muestra su mensaje.
import { X } from "lucide-react";
import { useState } from "react";

import { apiFetch } from "../../services/apiClient";
import FirmaDigital from "../firmas/FirmaDigital";

interface Props {
  iperc: {
    id: number;
    area_frente: string;
    usuario_nombre: string;
    /** Lo delicado que marcó el conductor y espera esta confirmación para empezar (#803). */
    salida_motivos?: string[] | null;
  };
  /** ¿Se firma? Solo si el módulo de firmas está activo. */
  conFirma: boolean;
  onCerrar: () => void;
  onAprobado: () => void;
}

const MAX = 500;
const campo =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-900";

export default function AprobarIperc({ iperc, conFirma, onCerrar, onAprobado }: Props) {
  const [observacion, setObservacion] = useState("");
  const [medida, setMedida] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);

  const aprobar = async () => {
    if (guardando) return;
    setGuardando(true);
    setProblema(null);
    try {
      const res = await apiFetch(`/api/erp/iperc/${iperc.id}/estado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          estado: "aprobado",
          observacion: observacion.trim() || undefined,
          medida_correctiva: medida.trim() || undefined,
        }),
      });
      if (res.ok) {
        onAprobado();
        return;
      }
      const cuerpo = await res.json().catch(() => ({}));
      setProblema(cuerpo.message || "No se pudo aprobar el IPERC.");
    } catch {
      setProblema("No se pudo aprobar el IPERC. Revisa tu conexión.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Aprobar y firmar el IPERC"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold">Aprobar y firmar</h3>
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

        {(iperc.salida_motivos ?? []).length > 0 && (
          <div className="rounded-xl border-l-4 border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
            <b className="block">{iperc.usuario_nombre} espera tu confirmación para empezar</b>
            <ul className="mt-1 list-disc pl-4">
              {iperc.salida_motivos!.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-sm text-slate-700">
          Al aprobar, quedas como el supervisor que autoriza esta tarea
          {conFirma ? " y tu firma queda impresa en el formato" : ""}. Después de aprobado, el IPERC
          ya no cambia.
        </p>

        <div className="space-y-1">
          <label htmlFor="iperc-observacion" className="text-xs font-bold uppercase text-slate-500">
            Observación o recomendación (opcional)
          </label>
          <textarea
            id="iperc-observacion"
            rows={2}
            maxLength={MAX}
            className={campo}
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="iperc-medida" className="text-xs font-bold uppercase text-slate-500">
            Medida correctiva (opcional)
          </label>
          <textarea
            id="iperc-medida"
            rows={2}
            maxLength={MAX}
            className={campo}
            value={medida}
            onChange={(e) => setMedida(e.target.value)}
          />
        </div>

        {conFirma && (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase text-slate-500">1. Tu firma</p>
            <FirmaDigital registroTipo="iperc" registroId={String(iperc.id)} />
          </div>
        )}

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
            onClick={() => void aprobar()}
            className="min-h-11 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white disabled:opacity-50"
          >
            {guardando ? "Aprobando…" : conFirma ? "2. Aprobar" : "Aprobar"}
          </button>
        </div>
      </div>
    </div>
  );
}
