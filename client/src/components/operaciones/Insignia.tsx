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

/** Sobre el fondo oscuro del panel de detalle. */
const TONOS_OSCUROS: Record<keyof typeof TONOS, string> = {
  bien: "bg-emerald-400/15 text-emerald-300",
  aviso: "bg-amber-400/15 text-amber-300",
  mal: "bg-red-400/15 text-red-300",
  info: "bg-sky-400/15 text-sky-300",
  neutro: "bg-white/10 text-slate-300",
};

export type Tono = keyof typeof TONOS;

export default function Insignia({
  tono,
  oscuro = false,
  children,
}: {
  tono: Tono;
  oscuro?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${(oscuro ? TONOS_OSCUROS : TONOS)[tono]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
