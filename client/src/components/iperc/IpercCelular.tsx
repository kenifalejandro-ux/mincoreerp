// client/src/components/iperc/IpercCelular.tsx
//
// «IPERC» en el menú del conductor y del líder de mina (#771): es SU llenado, no la pantalla de escritorio. Muestra «Llenar
// IPERC» y la lista de los suyos con su estado y la firma pendiente. Al abrirse lee las líneas base aprobadas: esa lectura
// la guarda el teléfono, y es lo que permite llenar sin señal.
import { ChevronRight, Eye } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";

import {
  estadoDelIperc,
  leerMisIperc,
  leerTareasParaLlenar,
  type IpercDeLaPersona,
  type TareaParaLlenar,
} from "./ipercCelular";
import IpercPorPasos from "./IpercPorPasos";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { suscribirseASincronizacion } from "../../offline/offlineSync";
import FirmaDigital from "../firmas/FirmaDigital";
import { rutaDelPdfDeIperc } from "../mantenimiento/mantenimientoApi";

// pdf.js pesa: se baja solo al abrir una vista previa.
const VistaPreviaPdf = lazy(() => import("../comunes/VistaPreviaPdf"));

const COLOR = {
  g: "bg-emerald-100 text-emerald-800",
  a: "bg-amber-100 text-amber-800",
  r: "bg-red-100 text-red-800",
} as const;

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-PE", {
    timeZone: "America/Lima",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function IpercCelular() {
  const { usuario } = useAuth();
  const puedeFirmar = tieneModulo(usuario, "firmas");
  const [tareas, setTareas] = useState<TareaParaLlenar[] | null>(null);
  const [mis, setMis] = useState<IpercDeLaPersona[] | null>(null);
  const [error, setError] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [firmando, setFirmando] = useState<number | null>(null);
  // El IPERC cuyo PDF se está viendo en la vista previa.
  const [verPdf, setVerPdf] = useState<number | null>(null);

  const recargar = useCallback(async () => {
    const [t, m] = await Promise.all([leerTareasParaLlenar(), leerMisIperc()]);
    setTareas(t);
    if (m) setMis(m);
    setError(t === null);
  }, []);

  useEffect(() => {
    // Patrón estándar de carga al montar: ver MiJornada.tsx.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
  }, [recargar]);

  // Al sincronizar lo que se llenó sin señal, la lista cambia sola.
  useEffect(
    () =>
      suscribirseASincronizacion(({ sincronizadas }) => {
        if (sincronizadas > 0) void recargar();
      }),
    [recargar]
  );

  const sinTareas = tareas !== null && tareas.length === 0;

  return (
    <div className="mx-auto w-full max-w-xl space-y-5 pb-10">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">IPERC</h1>
        <p className="text-sm text-slate-500">
          Evalúa tu tarea antes de empezar: respondes cada peligro y firmas.
        </p>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-xl border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-sm"
        >
          No se pudieron leer las tareas (¿sin señal?). Ábrelo una vez con señal para poder llenar
          el IPERC en campo.
          <button
            type="button"
            onClick={() => void recargar()}
            className="ml-2 min-h-[44px] font-semibold underline"
          >
            Reintentar
          </button>
        </div>
      )}
      {sinTareas && (
        <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
          Todavía no hay tareas aprobadas para llenar el IPERC. Avisa a SSOMA.
        </p>
      )}

      <button
        type="button"
        onClick={() => setAbierto(true)}
        disabled={!tareas || tareas.length === 0}
        className="min-h-[52px] w-full rounded-2xl bg-[#BADC1E] px-4 text-base font-bold text-[#0A1014] hover:brightness-95 disabled:opacity-50"
      >
        Llenar IPERC
      </button>

      <section aria-labelledby="mis-iperc">
        <h2
          id="mis-iperc"
          className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500"
        >
          Mis IPERC
        </h2>
        {mis === null ? (
          <p className="text-sm text-slate-500">{error ? "—" : "Cargando…"}</p>
        ) : mis.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no llenaste ninguno.</p>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {mis.map((i) => {
              const e = estadoDelIperc(i);
              const falta = i.estado === "borrador" && !i.firmada_en;
              return (
                <li key={i.id} className="px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <b className="block truncate text-slate-900">{i.area_frente}</b>
                      <span className="text-xs text-slate-500">{fecha(i.creado_en)}</span>
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${COLOR[e.color]}`}
                    >
                      {e.texto}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {falta && puedeFirmar && (
                      <button
                        type="button"
                        aria-expanded={firmando === i.id}
                        onClick={() => setFirmando(firmando === i.id ? null : i.id)}
                        className="flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                      >
                        {firmando === i.id ? "Ocultar la firma" : "Firmar"}
                        <ChevronRight size={16} aria-hidden />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Ver el PDF del IPERC ${i.id}`}
                      onClick={() => setVerPdf(i.id)}
                      className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                    >
                      <Eye size={16} aria-hidden />
                      Ver PDF
                    </button>
                  </div>
                  {falta && puedeFirmar && firmando === i.id && (
                    <div className="mt-2">
                      <FirmaDigital registroTipo="iperc" registroId={String(i.id)} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {verPdf !== null && (
        <Suspense fallback={null}>
          <VistaPreviaPdf
            ruta={rutaDelPdfDeIperc(verPdf)}
            nombre={`iperc-${verPdf}.pdf`}
            titulo={`IPERC #${verPdf}`}
            onCerrar={() => setVerPdf(null)}
          />
        </Suspense>
      )}

      {abierto && tareas && (
        <IpercPorPasos
          tareas={tareas}
          onCerrar={() => setAbierto(false)}
          onTerminado={() => {
            setAbierto(false);
            void recargar();
          }}
        />
      )}
    </div>
  );
}
