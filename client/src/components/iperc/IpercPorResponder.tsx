// client/src/components/iperc/IpercPorResponder.tsx
//
// «Esperan tu respuesta» (#803): los IPERC de conductores de mina que no pueden empezar sin que alguien conteste. Los que
// marcaron algo delicado se confirman (aprobar y firmar) o se rechazan; los que no dejan salir solo se rechazan, con el
// motivo. Va arriba de la lista de siempre y se actualiza sola. Sin nada que responder, no se muestra.
import type { IpercQueEspera } from "./ipercCelular";

export default function IpercPorResponder({
  lista,
  esNuevo,
  onConfirmar,
  onRechazar,
  onVerPdf,
}: {
  lista: IpercQueEspera[];
  esNuevo: boolean;
  onConfirmar: (i: IpercQueEspera) => void;
  onRechazar: (i: IpercQueEspera) => void;
  onVerPdf: (id: number) => void;
}) {
  if (lista.length === 0) return null;
  const boton = "min-h-[44px] rounded-xl px-4 text-sm font-bold";
  return (
    <section aria-labelledby="iperc-por-responder" className="mb-6">
      <h2
        id="iperc-por-responder"
        className="mb-2 flex items-center text-xs font-semibold uppercase tracking-widest text-slate-500"
      >
        Esperan tu respuesta para empezar
        {esNuevo && (
          <span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
            Nuevo
          </span>
        )}
      </h2>
      <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-sm">
        {lista.map((i) => (
          <li key={i.id} className="space-y-2 px-4 py-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <b className="block truncate text-slate-900">{i.usuario_nombre}</b>
                <span className="text-xs text-slate-500">
                  IPERC #{i.id} · {i.lugar || i.area_frente}
                </span>
              </span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  i.salida === "no_sale" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                {i.salida === "no_sale" ? "No sale" : "Espera confirmación"}
              </span>
            </div>
            <ul className="list-disc pl-4 text-slate-700">
              {(i.salida_motivos ?? []).map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {i.salida === "espera" && (
                <button
                  type="button"
                  aria-label={`Confirmar la salida de ${i.usuario_nombre}`}
                  onClick={() => onConfirmar(i)}
                  className={`${boton} bg-[#BADC1E] text-[#0A1014]`}
                >
                  Confirmar
                </button>
              )}
              <button
                type="button"
                aria-label={`Rechazar el IPERC de ${i.usuario_nombre}`}
                onClick={() => onRechazar(i)}
                className={`${boton} border border-red-300 text-red-700`}
              >
                Rechazar
              </button>
              <button
                type="button"
                aria-label={`Ver el IPERC de ${i.usuario_nombre}`}
                onClick={() => onVerPdf(i.id)}
                className={`${boton} border border-slate-300 text-slate-700`}
              >
                Ver PDF
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
