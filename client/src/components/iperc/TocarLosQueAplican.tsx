// client/src/components/iperc/TocarLosQueAplican.tsx
//
// Un grupo de verificaciones del llenado del conductor de mina (#771): toca los que aplican y confirma los demás.
import { Check } from "lucide-react";

import type { GrupoDeVerificacion, Verificacion } from "./formatoSic013";
import { grupoConfirmado, indicacionDelGrupo, losQueAplican } from "./llenadoConductor";

const MARCADO = "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]";
const SIN_MARCAR = "border-slate-300 bg-white text-slate-700";

export default function TocarLosQueAplican({
  grupo,
  verificacion,
  onTocar,
  onConfirmar,
}: {
  grupo: GrupoDeVerificacion;
  verificacion: Verificacion;
  onTocar: (conceptoId: string) => void;
  onConfirmar: () => void;
}) {
  const confirmado = grupoConfirmado(verificacion, grupo);
  const ninguno = losQueAplican(verificacion, grupo).length === 0;
  return (
    <section aria-label={grupo.titulo} className="space-y-2">
      <h3 className="text-sm font-bold uppercase text-slate-500">{grupo.titulo}</h3>
      <p className="text-sm text-slate-600">{indicacionDelGrupo(grupo.id)}</p>
      <div className="grid grid-cols-2 gap-2">
        {grupo.conceptos.map((c) => {
          const marcado = verificacion[grupo.id]?.[c.id] === true;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={marcado}
              onClick={() => onTocar(c.id)}
              className={`min-h-[52px] rounded-xl border-2 px-2 py-1.5 text-sm font-semibold ${
                marcado ? MARCADO : SIN_MARCAR
              }`}
            >
              {c.texto}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-pressed={confirmado}
        aria-label={`${ninguno ? "Ninguno aplica" : "Los demás no aplican"}: ${grupo.titulo}`}
        onClick={onConfirmar}
        className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 text-base font-bold ${
          confirmado ? MARCADO : SIN_MARCAR
        }`}
      >
        {confirmado && <Check size={18} aria-hidden />}
        {ninguno ? "Ninguno aplica" : "Los demás no aplican"}
      </button>
    </section>
  );
}
