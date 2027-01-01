// client/src/components/iperc/PiezasIperc.tsx
//
// Las piezas que repiten las pestañas de IPERC (#860). Solo dibujan.
import {
  Building2,
  Factory,
  Flame,
  Fuel,
  HardHat,
  MapPin,
  Mountain,
  Package,
  Pencil,
  Pickaxe,
  Route,
  ShieldCheck,
  Tractor,
  Truck,
  User,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import type { Aspecto, NombreDeIcono } from "./aspectoDeChips";

export function Nuevo({ sobreLima = false }: { sobreLima?: boolean }) {
  return (
    <span
      className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
        sobreLima ? "bg-[#0A1014] text-[#BADC1E]" : "bg-[#BADC1E] text-[#0A1014]"
      }`}
    >
      Nuevo
    </span>
  );
}

const ESTILO_DE_ESTADO: Record<string, string> = {
  aprobado: "bg-emerald-100 text-emerald-800",
  rechazado: "bg-red-100 text-red-800",
  borrador: "bg-amber-100 text-amber-800",
};

/** `texto` lo dice con otras palabras («Por aprobar»); el color sigue siendo el del estado. */
export function Estado({ estado, texto }: { estado: string; texto?: string }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${
        texto ? "" : "capitalize"
      } ${ESTILO_DE_ESTADO[estado] ?? "bg-slate-100 text-slate-600"}`}
    >
      {texto ?? estado}
    </span>
  );
}

const ICONOS: Record<NombreDeIcono, LucideIcon> = {
  Building2,
  Factory,
  Flame,
  Fuel,
  HardHat,
  MapPin,
  Mountain,
  Package,
  Pickaxe,
  Route,
  ShieldCheck,
  Tractor,
  Truck,
  User,
  Users,
  Wrench,
};

/** Un dato de la fila como chip, con su ícono y su color. */
export function Chip({ aspecto, children }: { aspecto: Aspecto; children: ReactNode }) {
  const Icono = ICONOS[aspecto.icono];
  return (
    <span
      className={`inline-flex min-w-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${aspecto.color}`}
    >
      <Icono size={14} aria-hidden className="shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/** Los chips de una celda. Con `onEditar`, toda la celda se toca y lleva el lápiz. */
export function CeldaDeChips({
  etiqueta,
  onEditar,
  children,
}: {
  etiqueta: string;
  onEditar?: () => void;
  children: ReactNode;
}) {
  if (!onEditar) return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
  return (
    <button
      type="button"
      aria-label={etiqueta}
      onClick={onEditar}
      className="group -mx-2 flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-lg px-2 text-left sm:min-h-9"
    >
      {children}
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-slate-400 group-hover:bg-slate-200 group-hover:text-slate-800">
        <Pencil size={14} aria-hidden />
      </span>
    </button>
  );
}

export interface PestanaDeIperc<Id extends string> {
  id: Id;
  texto: string;
  nuevo?: boolean;
}

/** `principal`: las de arriba, con la raya lima. Sin ella, las de adentro, como botones. */
export function Pestanas<Id extends string>({
  nombre,
  pestanas,
  activa,
  onElegir,
  principal = false,
}: {
  nombre: string;
  pestanas: readonly PestanaDeIperc<Id>[];
  activa: Id;
  onElegir: (id: Id) => void;
  principal?: boolean;
}) {
  return (
    <div
      role="tablist"
      aria-label={nombre}
      className={
        principal
          ? "flex gap-1 overflow-x-auto border-b border-slate-200"
          : "flex flex-wrap items-center gap-2"
      }
    >
      {pestanas.map((p) => {
        const elegida = p.id === activa;
        const estilo = principal
          ? `whitespace-nowrap px-3 ${
              elegida
                ? "border-b-2 border-[#BADC1E] text-slate-900"
                : "border-b-2 border-transparent text-slate-500 hover:text-slate-800"
            }`
          : `rounded-lg border px-4 sm:min-h-9 ${
              elegida
                ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`;
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={elegida}
            onClick={() => onElegir(p.id)}
            className={`flex min-h-[44px] shrink-0 items-center gap-2 text-sm font-semibold ${estilo}`}
          >
            {p.texto}
            {p.nuevo && <Nuevo sobreLima={!principal && elegida} />}
          </button>
        );
      })}
    </div>
  );
}

export function Ventana({
  titulo,
  onCerrar,
  children,
}: {
  titulo: string;
  onCerrar: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <h2 className="text-lg font-semibold text-slate-900">{titulo}</h2>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-50"
          >
            <X size={20} aria-hidden />
          </button>
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
