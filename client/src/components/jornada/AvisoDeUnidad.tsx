// client/src/components/jornada/AvisoDeUnidad.tsx
//
// Debajo del selector de unidad de la fatiga y del checklist (#764): confirma que es la unidad asignada o avisa que se
// reportará, con el motivo opcional.
import { avisoDeLaUnidad, type UnidadAsignada } from "./unidadAsignada";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";

export default function AvisoDeUnidad({
  asignada,
  equipoId,
  activoTexto,
  motivo,
  onMotivo,
}: {
  asignada: UnidadAsignada | null;
  equipoId: string;
  activoTexto: string;
  motivo: string;
  onMotivo: (texto: string) => void;
}) {
  const { usuario } = useAuth();
  const aviso = avisoDeLaUnidad(asignada, equipoId, activoTexto, esLider(usuario?.rol));
  if (!aviso) return null;
  if (aviso.tipo === "propia") {
    return (
      <p role="status" className="text-sm font-semibold text-emerald-700">
        {aviso.texto}
      </p>
    );
  }
  return (
    <div role="status" className="space-y-2 rounded-xl border-l-4 border-amber-400 bg-amber-50 p-3">
      <p className="text-sm font-semibold text-amber-900">{aviso.texto}</p>
      <label className="block text-xs font-bold uppercase text-slate-500" htmlFor="unidad-motivo">
        Motivo (opcional)
      </label>
      <textarea
        id="unidad-motivo"
        rows={2}
        maxLength={300}
        value={motivo}
        onChange={(e) => onMotivo(e.target.value)}
        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:ring-2 focus:ring-slate-900"
      />
    </div>
  );
}
