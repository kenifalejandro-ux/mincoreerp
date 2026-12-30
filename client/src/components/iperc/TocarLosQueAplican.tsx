// client/src/components/iperc/TocarLosQueAplican.tsx
//
// Un bloque de verificaciones del IPERC en el celular (#771): toca los que aplican y sigue; lo que no tocó se
// guarda como No al pasar de pantalla.
import type { GrupoDeVerificacion, Verificacion } from "./formatoSic013";
import { indicacionDelGrupo } from "./llenadoPorBloques";

const MARCADO = "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]";
const SIN_MARCAR = "border-slate-300 bg-white text-slate-700";

export default function TocarLosQueAplican({
  grupo,
  verificacion,
  onTocar,
}: {
  grupo: GrupoDeVerificacion;
  verificacion: Verificacion;
  onTocar: (conceptoId: string) => void;
}) {
  return (
    <section aria-label={grupo.titulo} className="space-y-2">
      <p className="text-sm text-slate-600">{indicacionDelGrupo(grupo.id)}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {grupo.conceptos.map((c) => {
          const marcado = verificacion[grupo.id]?.[c.id] === true;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={marcado}
              onClick={() => onTocar(c.id)}
              className={`min-h-[46px] rounded-xl border-2 px-1.5 py-1 text-[13px] font-semibold leading-tight ${
                marcado ? MARCADO : SIN_MARCAR
              }`}
            >
              {c.texto}
            </button>
          );
        })}
      </div>
    </section>
  );
}
