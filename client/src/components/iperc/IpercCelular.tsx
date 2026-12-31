// client/src/components/iperc/IpercCelular.tsx
//
// «IPERC» en el menú del conductor y del líder de mina (#771): es SU llenado, no la pantalla de escritorio. Muestra «Llenar
// IPERC» y la lista de los suyos con su estado y la firma pendiente. Al abrirse lee las líneas base aprobadas: esa lectura
// la guarda el teléfono, y es lo que permite llenar sin señal.
import { ChevronRight, Eye, PencilLine, Users } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";

import { avisoDeSalida, idsVigentes } from "./avisoDeSalida";
import CartelDeSalida from "./CartelDeSalida";
import { copiaDeMisIperc, guardarMisIperc, ipercPorEnviar } from "./copiaDeIperc";
import ElegirFirmantes from "./ElegirFirmantes";
import {
  EVENTOS_DE_IPERC,
  EVENTOS_DE_LINEA_BASE,
  estadoDelIperc,
  leerMisIperc,
  leerParaCorregir,
  leerPorFirmar,
  leerTareasParaLlenar,
  type Correccion,
  type IpercDeLaPersona,
  type IpercPorFirmar,
  type TareaParaLlenar,
} from "./ipercCelular";
import IpercPorPasos from "./IpercPorPasos";
import { firmantesEsNuevo, marcarFirmantesVistos } from "./novedadFirmantes";
import { marcarSalidaVista, salidaEsNueva } from "./novedadSalida";
import { useReglasDeSalida } from "./useReglasDeSalida";
import { useUltimos } from "./useUltimos";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { suscribirseASincronizacion } from "../../offline/offlineSync";
import { useEnVivo } from "../comunes/useEnVivo";
import FirmaDigital from "../firmas/FirmaDigital";
import { impedimentoDeHoy } from "../jornada/impedimento";
import { leerUnidadAsignada } from "../jornada/unidadAsignada";
import { useResumenDeJornada } from "../jornada/useResumenDeJornada";
import { rutaDelPdfDeIperc } from "../mantenimiento/mantenimientoApi";

// pdf.js pesa: se baja solo al abrir una vista previa.
const VistaPreviaPdf = lazy(() => import("../comunes/VistaPreviaPdf"));

/** La etiqueta celeste «Nuevo» (la misma del ícono de TV). */
const Nuevo = () => (
  <span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
    Nuevo
  </span>
);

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

const EVENTOS = [...EVENTOS_DE_IPERC, ...EVENTOS_DE_LINEA_BASE];

export default function IpercCelular() {
  const { usuario } = useAuth();
  const puedeFirmar = tieneModulo(usuario, "firmas");
  const rol = usuario?.rol;
  const usuarioId = usuario?.id;
  // Las reglas de salida de la empresa (#817): quedan en el teléfono para decirlo también sin señal.
  const { reglas } = useReglasDeSalida();
  // Lo que registró la última vez en cada tarea (#836), para las que SSOMA permite reutilizar.
  const { ultimos, recordar: recordarUltimo } = useUltimos();
  const [tareas, setTareas] = useState<TareaParaLlenar[] | null>(null);
  // Se abre con la última lista que se vio en este teléfono: es lo que queda sin señal.
  const [mis, setMis] = useState<IpercDeLaPersona[] | null>(() => copiaDeMisIperc(usuarioId ?? ""));
  const [misSinLeer, setMisSinLeer] = useState(false);
  // Su jornada de hoy: lo que falta enviar, y si su fatiga o su unidad le impiden empezar.
  const { registros, ipercsPorEnviar, turnos, recargar: recargarJornada } = useResumenDeJornada();
  // Los IPERC de los compañeros que esperan MI firma.
  const [porFirmar, setPorFirmar] = useState<IpercPorFirmar[]>([]);
  const [firmandoAjeno, setFirmandoAjeno] = useState<number | null>(null);
  // El IPERC cuyos firmantes se están eligiendo.
  const [eligiendo, setEligiendo] = useState<IpercDeLaPersona | null>(null);
  const [esNuevo, setEsNuevo] = useState(firmantesEsNuevo);
  const [error, setError] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [firmando, setFirmando] = useState<number | null>(null);
  // Corregir uno rechazado o que no deja salir: se abre el llenado con sus respuestas (#803).
  const [correccion, setCorreccion] = useState<Correccion | null>(null);
  const [problemaAlCorregir, setProblemaAlCorregir] = useState<{
    id: number;
    texto: string;
  } | null>(null);
  const [corregirEsNuevo, setCorregirEsNuevo] = useState(salidaEsNueva);
  // La hora de la última lectura: con ella se sabe qué IPERC son de este turno.
  const [leidoEn, setLeidoEn] = useState(() => Date.now());
  // El IPERC cuyo PDF se está viendo en la vista previa.
  const [verPdf, setVerPdf] = useState<number | null>(null);

  const ponerMis = useCallback(
    (m: IpercDeLaPersona[] | null) => {
      setMisSinLeer(m === null);
      if (!m) return;
      setMis(m);
      guardarMisIperc(usuarioId ?? "", m);
    },
    [usuarioId]
  );

  const recargar = useCallback(async () => {
    const [t, m, p] = await Promise.all([
      leerTareasParaLlenar(rol),
      leerMisIperc(),
      puedeFirmar ? leerPorFirmar() : Promise.resolve(null),
      // Queda guardada en el teléfono: el llenado del conductor la propone, también sin señal.
      rol === "conductor_mina" ? leerUnidadAsignada(usuarioId, "/api/erp/iperc/mi-unidad") : null,
      recargarJornada(),
    ]);
    setTareas(t);
    setLeidoEn(Date.now());
    ponerMis(m);
    if (p) setPorFirmar(p);
    setError(t === null);
  }, [puedeFirmar, rol, usuarioId, ponerMis, recargarJornada]);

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

  // Si lo aprueban, lo rechazan o cambian las tareas, se ve sin recargar. Mientras está llenando, las tareas no se tocan:
  // los peligros que ya respondió no pueden cambiar debajo de sus dedos.
  useEnVivo(EVENTOS, async () => {
    const [t, m, p] = await Promise.all([
      abierto ? null : leerTareasParaLlenar(rol),
      leerMisIperc(),
      puedeFirmar ? leerPorFirmar() : null,
      recargarJornada(),
    ]);
    if (t) {
      setTareas(t);
      setError(false);
    }
    setLeidoEn(Date.now());
    ponerMis(m);
    if (p) setPorFirmar(p);
  });

  const porEnviar = ipercPorEnviar(ipercsPorEnviar, tareas, reglas, rol === "conductor_mina");
  const lista = mis || porEnviar.length > 0 ? [...porEnviar, ...(mis ?? [])] : null;
  const vigentes = idsVigentes(lista ?? [], leidoEn);
  const impedimento = impedimentoDeHoy(registros, new Date(), turnos);

  const corregir = async (id: number) => {
    setProblemaAlCorregir(null);
    const r = await leerParaCorregir(id, tareas ?? []);
    if (!r.ok) return setProblemaAlCorregir({ id, texto: r.mensaje });
    marcarSalidaVista();
    setCorregirEsNuevo(false);
    setCorreccion(r.correccion);
    setAbierto(true);
  };

  const cerrarLlenado = () => {
    setAbierto(false);
    setCorreccion(null);
  };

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
          Todavía no hay tareas aprobadas para tu perfil. Avisa a SSOMA.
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

      {porFirmar.length > 0 && (
        <section aria-labelledby="por-firmar">
          <h2
            id="por-firmar"
            className="mb-2 flex items-center text-xs font-semibold uppercase tracking-widest text-slate-500"
          >
            Por firmar
            {esNuevo && <Nuevo />}
          </h2>
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-sm">
            {porFirmar.map((p) => (
              <li key={p.id} className="px-4 py-3 text-sm">
                <b className="block truncate text-slate-900">{p.area_frente}</b>
                <span className="text-xs text-slate-500">
                  Lo llenó {p.autor_nombre} · {fecha(p.creado_en)}
                </span>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Ver el PDF del IPERC ${p.id}`}
                    onClick={() => setVerPdf(p.id)}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                  >
                    <Eye size={16} aria-hidden />
                    Ver PDF
                  </button>
                  <button
                    type="button"
                    aria-expanded={firmandoAjeno === p.id}
                    onClick={() => setFirmandoAjeno(firmandoAjeno === p.id ? null : p.id)}
                    className="flex min-h-[44px] items-center gap-1 rounded-xl bg-[#BADC1E] px-3 text-sm font-bold text-[#0A1014]"
                  >
                    {firmandoAjeno === p.id ? "Ocultar la firma" : "Firmar"}
                    <ChevronRight size={16} aria-hidden />
                  </button>
                </div>
                {firmandoAjeno === p.id && (
                  <div className="mt-2">
                    <FirmaDigital
                      registroTipo="iperc"
                      registroId={String(p.id)}
                      onFirmado={() => {
                        setFirmandoAjeno(null);
                        void recargar();
                      }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="mis-iperc">
        <h2
          id="mis-iperc"
          className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500"
        >
          Mis IPERC
        </h2>
        {misSinLeer && (
          <p role="status" className="mb-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            {lista
              ? "No se pudo actualizar (¿sin señal?): ves lo último guardado en tu teléfono."
              : "No se pudo leer (¿sin señal?): tu lista aparece cuando vuelva la red."}
          </p>
        )}
        {lista === null ? (
          !misSinLeer && <p className="text-sm text-slate-500">Cargando…</p>
        ) : lista.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no llenaste ninguno.</p>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {lista.map((i) => {
              const e = estadoDelIperc(i);
              const falta = i.estado === "borrador" && !i.firmada_en;
              const aviso = vigentes.has(i.id)
                ? avisoDeSalida(i, puedeFirmar, fecha, impedimento)
                : null;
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
                  {aviso ? (
                    <div className="mt-2">
                      <CartelDeSalida aviso={aviso} />
                    </div>
                  ) : (
                    i.estado === "rechazado" &&
                    i.motivo_rechazo && (
                      <p className="mt-1 break-words text-sm text-red-800">
                        {i.aprobado_por_nombre}: {i.motivo_rechazo}
                      </p>
                    )
                  )}
                  {problemaAlCorregir?.id === i.id && (
                    <p role="alert" className="mt-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                      {problemaAlCorregir.texto}
                    </p>
                  )}
                  {i.sin_enviar && (
                    <p className="mt-2 text-xs font-semibold text-amber-700">
                      Guardado en tu teléfono: se envía solo al volver la señal
                      {puedeFirmar && ", y ahí lo firmas"}.
                    </p>
                  )}
                  {!i.sin_enviar && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {aviso?.corregir && (
                        <button
                          type="button"
                          onClick={() => void corregir(i.id)}
                          className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BADC1E] px-3 text-sm font-bold text-[#0A1014]"
                        >
                          <PencilLine size={16} aria-hidden />
                          Corregir y volver a llenar
                          {corregirEsNuevo && <Nuevo />}
                        </button>
                      )}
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
                      {/* Cada conductor llena el suyo: elegir quién más firma es del líder, que tiene gente a cargo. */}
                      {puedeFirmar && rol !== "conductor_mina" && i.estado === "borrador" && (
                        <button
                          type="button"
                          onClick={() => {
                            marcarFirmantesVistos();
                            setEsNuevo(false);
                            setEligiendo(i);
                          }}
                          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                        >
                          <Users size={16} aria-hidden />
                          ¿Quién firma?
                          {esNuevo && <Nuevo />}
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
                  )}
                  {falta && puedeFirmar && firmando === i.id && (
                    <div className="mt-2">
                      <FirmaDigital
                        registroTipo="iperc"
                        registroId={String(i.id)}
                        onFirmado={() => {
                          setFirmando(null);
                          void recargar();
                        }}
                      />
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

      {eligiendo && <ElegirFirmantes iperc={eligiendo} onCerrar={() => setEligiendo(null)} />}

      {abierto && tareas && (
        <IpercPorPasos
          tareas={tareas}
          reglas={reglas ?? undefined}
          correccion={correccion ?? undefined}
          ultimos={ultimos}
          impedimento={impedimento}
          onRecordar={recordarUltimo}
          onCerrar={cerrarLlenado}
          onTerminado={() => {
            cerrarLlenado();
            void recargar();
          }}
        />
      )}
    </div>
  );
}
