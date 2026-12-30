// client/src/components/operaciones/Encabezado.tsx
//
// El encabezado de página de «Gestión de operaciones», como en la maqueta: la ruta, el título, una línea de qué es y,
// a la derecha, la acción principal.
import type { ReactNode } from "react";

export default function Encabezado({
  ruta,
  titulo,
  detalle,
  accion,
}: {
  ruta: string;
  titulo: string;
  detalle?: string;
  accion?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">{ruta}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{titulo}</h1>
        {detalle && <p className="mt-1 text-sm text-slate-500">{detalle}</p>}
      </div>
      {accion}
    </header>
  );
}
