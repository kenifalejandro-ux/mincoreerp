// client/src/components/jornada/FatigaDelEquipo.tsx
//
// «Mi jornada» del líder de mina (#749): quién de su equipo no conduce hoy o necesita evaluación médica, y las fatigas
// de su gente que esperan su firma de revisión. La firma es la digital de siempre (tipo `fatiga_revision`) y es una
// constancia: no cambia el resultado ni frena la jornada de nadie.
import { useState } from "react";

import { TEXTO_DEL_RESULTADO, type FatigaDeLaJornada } from "./fatigaDeLaJornada";
import FirmaDigital from "../firmas/FirmaDigital";

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-PE", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function FatigaDelEquipo({
  alertasDeHoy,
  porFirmar,
  puedeFirmar,
  onFirmada,
}: {
  alertasDeHoy: FatigaDeLaJornada[];
  porFirmar: FatigaDeLaJornada[];
  puedeFirmar: boolean;
  onFirmada: () => void;
}) {
  const [firmando, setFirmando] = useState<number | null>(null);
  if (alertasDeHoy.length === 0 && porFirmar.length === 0) return null;

  return (
    <section aria-label="Fatiga de mi equipo" className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-500">
        Fatiga de tu equipo
      </h2>

      {alertasDeHoy.length > 0 && (
        <ul className="space-y-2">
          {alertasDeHoy.map((f) => (
            <li
              key={f.id}
              role="alert"
              className={`rounded-2xl border-l-4 p-4 text-sm ${
                f.resultado === "no_conduce"
                  ? "border-red-500 bg-red-50 text-red-900"
                  : "border-amber-400 bg-amber-50 text-amber-900"
              }`}
            >
              <b className="block">
                {f.usuario_nombre}: {TEXTO_DEL_RESULTADO[f.resultado].titulo.toLowerCase()}
              </b>
              <span>
                {f.resultado === "no_conduce"
                  ? "Su actividad del día queda paralizada."
                  : "Debe pasar por evaluación médica antes de conducir."}{" "}
                Test de las {hora(f.creado_en)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {porFirmar.length > 0 && (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {porFirmar.map((f) => (
            <li key={f.id} className="px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <b className="block truncate text-slate-900">{f.usuario_nombre}</b>
                  <span className="text-xs text-slate-500">
                    {hora(f.creado_en)} · {TEXTO_DEL_RESULTADO[f.resultado].titulo}
                  </span>
                </span>
                {puedeFirmar && f.id !== undefined && (
                  <button
                    type="button"
                    aria-expanded={firmando === f.id}
                    aria-label={`Firmar la fatiga de ${f.usuario_nombre}`}
                    onClick={() => setFirmando(firmando === f.id ? null : (f.id ?? null))}
                    className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                  >
                    {firmando === f.id ? "Ocultar la firma" : "Firmar"}
                  </button>
                )}
              </div>
              {firmando === f.id && f.id !== undefined && (
                <div className="mt-2">
                  <FirmaDigital
                    registroTipo="fatiga_revision"
                    registroId={String(f.id)}
                    onFirmado={() => {
                      setFirmando(null);
                      onFirmada();
                    }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
