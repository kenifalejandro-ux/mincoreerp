// client/src/components/jornada/TarjetaPorConfirmar.tsx — la sección y la tarjeta con que se arma «Por confirmar».
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function Seccion({
  titulo,
  Icono,
  color,
  cuantos,
  esNuevo = false,
  children,
}: {
  titulo: string;
  Icono: LucideIcon;
  color: string;
  cuantos: number;
  esNuevo?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={titulo}>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-900">
        <span className={`grid h-8 w-8 place-items-center rounded-lg ${color}`}>
          <Icono size={18} aria-hidden />
        </span>
        {titulo}
        {cuantos > 0 && (
          <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
            {cuantos}
          </span>
        )}
        {esNuevo && (
          <span className="rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
            Nuevo
          </span>
        )}
      </h2>
      <ul className="space-y-2">{children}</ul>
    </section>
  );
}

/** Una tarjeta: quién, qué unidad o lugar, cuándo, cómo está y qué se puede hacer. */
export function Tarjeta({
  nombre,
  detalle,
  chip,
  alerta = false,
  children,
}: {
  nombre: string;
  detalle: string;
  chip: { texto: string; clase: string };
  alerta?: boolean;
  children?: ReactNode;
}) {
  return (
    <li
      className={`space-y-3 rounded-2xl border bg-white p-4 text-sm shadow-sm ${
        alerta ? "border-red-300" : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <b className="block break-words text-[15px] text-slate-900">{nombre}</b>
          <span className="block break-words text-xs text-slate-500">{detalle}</span>
        </span>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${chip.clase}`}
        >
          {chip.texto}
        </span>
      </div>
      {children}
    </li>
  );
}
