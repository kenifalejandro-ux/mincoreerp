// client/src/components/jornada/AvisoPorConfirmar.tsx
//
// La línea de aviso de «Mi jornada» del líder de mina (#778): cuántos registros de su gente esperan su respuesta y quién no
// puede conducir hoy. Al tocarla se abre «Por confirmar».
import { ChevronRight, ClipboardCheck } from "lucide-react";
import { useState } from "react";

import type { FatigaDeLaJornada } from "./fatigaDeLaJornada";
import { marcarPorConfirmarVisto, porConfirmarEsNuevo } from "./novedadPorConfirmar";
import PorConfirmar from "./PorConfirmar";
import {
  avisoDeAlertas,
  contarPorConfirmar,
  detallePorConfirmar,
  SIN_EQUIPO,
  tituloPorConfirmar,
} from "./porConfirmar";
import { usePorConfirmar } from "./usePorConfirmar";

export default function AvisoPorConfirmar({
  alertasDeHoy,
  onCambio,
}: {
  alertasDeHoy: FatigaDeLaJornada[];
  /** Se confirmó algo: «Mi jornada» vuelve a leer lo suyo. */
  onCambio: () => void;
}) {
  const { activo, lista, sinSenal, sinEquipo, recargar } = usePorConfirmar();
  const [abierto, setAbierto] = useState(false);
  const [esNuevo, setEsNuevo] = useState(porConfirmarEsNuevo);
  const alerta = avisoDeAlertas(alertasDeHoy);
  if (!activo && !alerta) return null;

  const hay = !!lista && contarPorConfirmar(lista).total > 0;
  const avisaSinEquipo = sinEquipo && !!lista && !hay;
  // Un solo bloque: suelta, la ventana recibe el margen que «Mi jornada» pone entre sus hijos y no tapa el pie.
  return (
    <div>
      <button
        type="button"
        aria-label="Por confirmar de tu equipo"
        aria-describedby="por-confirmar-detalle"
        onClick={() => {
          marcarPorConfirmarVisto();
          setEsNuevo(false);
          setAbierto(true);
        }}
        className={`flex min-h-[68px] w-full items-center gap-3 rounded-2xl border bg-white px-4 py-3 text-left shadow-sm ${
          hay ? "border-amber-300" : "border-slate-200"
        }`}
      >
        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
            hay ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500"
          }`}
        >
          <ClipboardCheck size={20} aria-hidden />
        </span>
        <span id="por-confirmar-detalle" className="min-w-0 flex-1">
          <b className="block text-[15px] text-slate-900">
            {avisaSinEquipo
              ? SIN_EQUIPO.titulo
              : lista
                ? tituloPorConfirmar(lista)
                : "Por confirmar de tu equipo"}
            {esNuevo && (
              <span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                Nuevo
              </span>
            )}
          </b>
          <span className="block text-xs text-slate-500">
            {sinSenal
              ? "Necesitas señal para confirmar"
              : !lista
                ? "Cargando…"
                : avisaSinEquipo
                  ? SIN_EQUIPO.detalle
                  : detallePorConfirmar(lista) || "Tu equipo está al día"}
          </span>
          {alerta && (
            <span className="mt-1 block break-words text-xs font-bold text-red-700">{alerta}</span>
          )}
        </span>
        <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
      </button>
      {abierto && (
        <PorConfirmar
          lista={lista}
          alertasDeHoy={alertasDeHoy}
          sinSenal={sinSenal}
          sinEquipo={sinEquipo}
          onCambio={() => {
            void recargar();
            onCambio();
          }}
          onCerrar={() => setAbierto(false)}
        />
      )}
    </div>
  );
}
