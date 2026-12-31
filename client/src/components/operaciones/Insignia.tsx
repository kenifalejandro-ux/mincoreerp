// client/src/components/operaciones/Insignia.tsx
//
// La etiqueta redonda con un punto de la maqueta.
import type { ReactNode } from "react";

const TONOS = {
  bien: "bg-emerald-50 text-emerald-700",
  aviso: "bg-amber-50 text-amber-700",
  mal: "bg-red-50 text-red-700",
  info: "bg-sky-50 text-sky-700",
  neutro: "bg-slate-100 text-slate-600",
} as const;

export type Tono = keyof typeof TONOS;

export default function Insignia({ tono, children }: { tono: Tono; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${TONOS[tono]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
