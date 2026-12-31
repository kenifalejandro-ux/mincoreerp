// client/src/components/operaciones/Ficha.tsx
//
// Las piezas del detalle que se abre en el panel oscuro, como en la maqueta: la cabecera (ícono, nombre, estado y sus
// acciones) y las cajas de datos.
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const CLASE_ACCION_PRINCIPAL =
  "flex h-10 items-center justify-center gap-2 rounded-lg bg-[#BADC1E] px-4 text-sm font-bold text-[#0A1014] hover:bg-[#c9e94a] disabled:opacity-50";

export const CLASE_ACCION_SECUNDARIA =
  "flex h-10 items-center justify-center gap-2 rounded-lg border border-[#2a2e37] bg-[#142021] px-4 text-sm font-bold text-slate-200 hover:bg-[#203033] disabled:opacity-50";

export function CabeceraDeFicha({
  Icono,
  titulo,
  estado,
  detalle,
  acciones,
  claro = false,
}: {
  Icono: LucideIcon;
  titulo: string;
  estado: ReactNode;
  detalle: string;
  acciones?: ReactNode;
  /** Sobre el panel claro (las pestañas con tablas). */
  claro?: boolean;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-[#a3e635] text-[#0f1115]">
          <Icono size={24} />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={`text-xl font-bold ${claro ? "text-slate-900" : "text-white"}`}>
              {titulo}
            </h2>
            {estado}
          </div>
          <p className={`mt-1 text-sm ${claro ? "text-slate-500" : "text-slate-400"}`}>{detalle}</p>
        </div>
      </div>
      {acciones && <div className="flex flex-wrap gap-2">{acciones}</div>}
    </header>
  );
}

export function CajaDeDatos({ titulo, datos }: { titulo: string; datos: [string, ReactNode][] }) {
  return (
    <section aria-label={titulo} className="rounded-lg border border-[#2a2e37] bg-[#192526] p-4">
      <h3 className="mb-3 text-[10px] font-bold uppercase text-[#94a3b8]">{titulo}</h3>
      <dl className="space-y-1.5 text-xs">
        {datos.map(([etiqueta, valor]) => (
          <div key={etiqueta} className="flex justify-between gap-3">
            <dt className="text-[#94a3b8]">{etiqueta}</dt>
            <dd className="text-right text-[#e2e8f0]">{valor}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
