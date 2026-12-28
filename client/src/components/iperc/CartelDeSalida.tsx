// client/src/components/iperc/CartelDeSalida.tsx
//
// El cartel que le dice al conductor de mina si puede empezar su tarea (#803). El texto lo decide avisoDeSalida.ts.
import { CircleCheck, Clock, OctagonX } from "lucide-react";

import type { AvisoDeSalida } from "./avisoDeSalida";

const TONO = {
  g: { caja: "border-emerald-500 bg-emerald-50 text-emerald-900", Icono: CircleCheck },
  a: { caja: "border-amber-400 bg-amber-50 text-amber-900", Icono: Clock },
  r: { caja: "border-red-500 bg-red-50 text-red-900", Icono: OctagonX },
} as const;

export default function CartelDeSalida({ aviso }: { aviso: AvisoDeSalida }) {
  const { caja, Icono } = TONO[aviso.tono];
  return (
    <div role="status" className={`flex gap-3 rounded-xl border-l-4 p-3 text-sm ${caja}`}>
      <Icono size={22} aria-hidden className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <b className="block text-base">{aviso.titulo}</b>
        {aviso.detalle && <span className="block">{aviso.detalle}</span>}
        {aviso.motivos.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {aviso.motivos.map((m) => (
              <li key={m} className="break-words">
                {m}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
