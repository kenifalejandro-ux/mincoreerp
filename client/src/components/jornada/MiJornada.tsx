// client/src/components/jornada/MiJornada.tsx
//
// «Mi jornada»: el inicio del celular del conductor de mina y del líder de mina. Reúne en una pantalla lo
// que tiene que hacer hoy, en orden, con su estado. Fatiga, checklist, autorización, IPERC y el resumen
// del día (los riesgos críticos se suman cuando se construyan): no se dibuja ningún paso que todavía no funcione.
//
// Los datos son los de siempre: la lista de checklists del servidor, que para estos perfiles ya viene
// acotada a lo suyo. El formulario es el mismo de la oficina (NuevoChecklist) con la unidad de la última vez
// ya puesta; el cambio al formulario por pasos va en la entrega siguiente.
import { ChevronRight, Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import AbrirChecklist from "./AbrirChecklist";
import CierreDeJornada from "./CierreDeJornada";
import {
  estadoDeLaFatiga,
  fatigasDelEquipo,
  puedeEmpezarElChecklist,
  TEXTO_DEL_RESULTADO,
  type FatigaDeLaJornada,
} from "./fatigaDeLaJornada";
import FatigaDelEquipo from "./FatigaDelEquipo";
import FatigaPorPasos, { type FatigaEnviada } from "./FatigaPorPasos";
import {
  deHoy,
  estadoDeLaJornada,
  unidadCambiada,
  unidadDe,
  type ChecklistDeLaJornada,
  type ColorDeEstado,
} from "./jornadaAcceso";
import { marcarResumenVisto } from "./novedadResumen";
import { irAlIperc } from "./resumenDeJornada";
import ResumenDeLaJornada from "./ResumenDeLaJornada";
import { leerUnidadAsignada, unidadAsignadaGuardada, type UnidadAsignada } from "./unidadAsignada";
import { useResumenDeJornada } from "./useResumenDeJornada";
import { useTurnos } from "./useTurnos";
import { useAuth } from "../../context/AuthContext";
import { esLider as esRolDeLider } from "../../modules/rolesDeLider";
import { tieneModulo } from "../../modules/tieneModulo";
import { suscribirseASincronizacion } from "../../offline/offlineSync";
import { apiFetch } from "../../services/apiClient";
import { resultadoDe } from "../checklists/registro";
import FirmaDigital from "../firmas/FirmaDigital";

const CHIP: Record<ColorDeEstado, string> = {
  g: "bg-emerald-100 text-emerald-700",
  a: "bg-amber-100 text-amber-700",
  r: "bg-red-100 text-red-700",
  m: "bg-slate-100 text-slate-600",
};

function Chip({ texto, color }: { texto: string; color: ColorDeEstado }) {
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${CHIP[color]}`}
    >
      {texto}
    </span>
  );
}

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-PE", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
  });

/** La lista de checklists del servidor (para estos perfiles ya viene acotada a lo suyo). null = no se pudo
 *  leer: sin señal no hay lista, pero el checklist se puede llenar igual y queda en la cola del teléfono. */
async function leerJornada(): Promise<ChecklistDeLaJornada[] | null> {
  try {
    const res = await apiFetch("/api/erp/checklists?pageSize=30");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

/** Las fatigas del servidor (solo las suyas). null = no se pudo leer. */
async function leerFatigas(): Promise<FatigaDeLaJornada[] | null> {
  try {
    const res = await apiFetch("/api/erp/fatiga?pageSize=50");
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return Array.isArray(cuerpo.data) ? cuerpo.data : [];
  } catch {
    return null;
  }
}

export default function MiJornada() {
  const { usuario } = useAuth();
  const conFatiga = tieneModulo(usuario, "fatiga");
  const [lista, setLista] = useState<ChecklistDeLaJornada[] | null>(null);
  const [fatigas, setFatigas] = useState<FatigaDeLaJornada[] | null>(null);
  // La que se llenó sin señal: todavía no está en el servidor, pero ya cuenta para seguir con el checklist.
  const [fatigaEnCola, setFatigaEnCola] = useState<FatigaDeLaJornada | null>(null);
  const [fatigaAbierta, setFatigaAbierta] = useState(false);
  // La unidad asignada (Equipos): se propone en la fatiga y el checklist. Sin señal vale la última que se supo.
  const [asignada, setAsignada] = useState<UnidadAsignada | null>(() =>
    unidadAsignadaGuardada(usuario?.id)
  );
  // La que eligió en la fatiga de esta sesión: el checklist abre con ella (si no, con la asignada).
  const [elegidaEnFatiga, setElegidaEnFatiga] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [abierto, setAbierto] = useState(false);
  // El checklist de hoy cuya firma está abierta (los enviados sin señal se firman desde aquí).
  const [firmando, setFirmando] = useState<number | null>(null);
  const puedeFirmar = tieneModulo(usuario, "firmas");
  const usuarioId = usuario?.id;
  const resumen = useResumenDeJornada();
  const { recargar: recargarResumen } = resumen;
  const turnos = useTurnos();
  const [resumenAbierto, setResumenAbierto] = useState(false);

  // Lee la lista y la aplica. Se usa desde eventos (reintentar, sincronizar, registrar): el efecto de
  // abajo hace su propia lectura al abrir, para no tocar el estado de forma síncrona dentro del efecto.
  const recargar = useCallback(async () => {
    void recargarResumen();
    const leida = await leerJornada();
    if (leida) setLista(leida);
    setError(leida === null);
    if (conFatiga) {
      const f = await leerFatigas();
      if (f) {
        setFatigas(f);
        setFatigaEnCola(null);
      }
    }
  }, [conFatiga, recargarResumen]);

  useEffect(() => {
    let vigente = true;
    void leerJornada().then((leida) => {
      if (!vigente) return;
      if (leida) setLista(leida);
      setError(leida === null);
    });
    if (conFatiga) {
      void leerFatigas().then((f) => {
        if (vigente && f) setFatigas(f);
      });
    }
    void leerUnidadAsignada(usuarioId).then((u) => {
      if (vigente && u !== undefined) setAsignada(u);
    });
    return () => {
      vigente = false;
    };
  }, [conFatiga, usuarioId]);

  // Al sincronizar lo que se llenó sin señal, el estado de hoy cambia solo.
  useEffect(
    () =>
      suscribirseASincronizacion(({ sincronizadas }) => {
        if (sincronizadas > 0) void recargar();
      }),
    [recargar]
  );

  // Al líder le llega también la fatiga de su equipo: para su jornada cuenta solo la suya.
  const propias = fatigas?.filter((f) => !f.usuario_id || f.usuario_id === usuario?.id) ?? null;
  const delEquipo =
    fatigas && esRolDeLider(usuario?.rol)
      ? fatigasDelEquipo(fatigas, usuario?.id, new Date(), turnos)
      : null;
  // Con la lista del servidor (o, sin ella, solo la que quedó en el teléfono) se sabe cómo está la fatiga.
  const conocidas = propias ?? (fatigaEnCola ? [] : null);
  const fatigasDeHoy = conocidas ? [...conocidas, ...(fatigaEnCola ? [fatigaEnCola] : [])] : null;
  // Los checklists también: al líder le llegan los de su equipo y no son su jornada.
  const suyos = (lista ?? []).filter((c) => !c.usuario_id || c.usuario_id === usuario?.id);
  // La jornada empieza con lo primero que se llenó, sea fatiga o checklist (#813).
  const momentos = [...suyos, ...(fatigasDeHoy ?? [])].map((x) => x.creado_en);
  const ahora = new Date();
  const hoy = deHoy(suyos, ahora, turnos, momentos);
  const estado = estadoDeLaJornada(suyos, ahora, turnos, momentos);
  const estadoFatiga = estadoDeLaFatiga(fatigasDeHoy ?? [], ahora, turnos, momentos);
  const puedeEmpezar = puedeEmpezarElChecklist(conFatiga, fatigasDeHoy, ahora, turnos, momentos);
  const fatigaPendiente = conFatiga && fatigasDeHoy !== null && estadoFatiga.resultado === null;
  const detenidoPorFatiga =
    conFatiga && estadoFatiga.resultado !== null && estadoFatiga.resultado !== "apto";
  const numeroDelChecklist = conFatiga ? 2 : 1;
  const hecho = hoy.length > 0;
  const cambio = unidadCambiada(hoy, asignada);
  const fecha = new Date().toLocaleDateString("es-PE", {
    timeZone: "America/Lima",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const primerNombre = usuario?.nombre?.split(" ")[0] ?? "";
  const esLider = esRolDeLider(usuario?.rol);
  const verResumen = () => {
    marcarResumenVisto();
    setResumenAbierto(true);
  };
  // El siguiente paso después del checklist: el IPERC y, con todo llenado, el resumen (como en la maqueta).
  const faltaIperc = resumen.lineas.some((l) => l.clave === "iperc" && !l.listo);
  const siguiente =
    faltaIperc && hecho
      ? { texto: "Ir al IPERC", hacer: irAlIperc }
      : resumen.cerrada
        ? { texto: "Ver mi resumen", hacer: verResumen }
        : null;

  return (
    <div className="mx-auto w-full max-w-xl space-y-5 pb-10">
      <header>
        <p className="text-sm text-slate-500">{fecha.charAt(0).toUpperCase() + fecha.slice(1)}</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
          Hola, {primerNombre}
        </h1>
      </header>

      <section
        aria-label="Tu unidad"
        className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
      >
        <div className="min-w-0 flex-1">
          <span className="block text-xs text-slate-500">
            {asignada ? "Unidad asignada" : "Tu unidad"}
          </span>
          <b className="block truncate text-slate-900">
            {asignada ? asignada.placa_codigo : "La eliges al empezar"}
          </b>
        </div>
        <Chip texto={lista === null && !error ? "Cargando…" : estado.texto} color={estado.color} />
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-sm"
        >
          No se pudo leer tu jornada (¿sin señal?). Puedes llenar el checklist igual: se envía solo
          al volver la red.
          <button
            type="button"
            onClick={recargar}
            className="ml-2 min-h-[44px] font-semibold underline"
          >
            Reintentar
          </button>
        </div>
      )}

      <section aria-labelledby="tu-jornada">
        <h2
          id="tu-jornada"
          className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500"
        >
          Tu jornada, en este orden
        </h2>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {conFatiga && (
            <button
              type="button"
              onClick={() => setFatigaAbierta(true)}
              disabled={estadoFatiga.resultado !== null}
              aria-label="Fatiga y somnolencia"
              className="grid min-h-[68px] w-full grid-cols-[32px_1fr_auto_18px] items-center gap-3 px-4 py-3 text-left disabled:cursor-default"
            >
              <span
                className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${
                  estadoFatiga.resultado === "apto"
                    ? "bg-emerald-500 text-white"
                    : estadoFatiga.resultado
                      ? "bg-red-500 text-white"
                      : "bg-[#BADC1E] text-[#0A1014]"
                }`}
              >
                {estadoFatiga.resultado === "apto" ? <Check size={16} aria-hidden /> : 1}
              </span>
              <span className="min-w-0">
                <b className="block text-[15px] text-slate-900">Fatiga y somnolencia</b>
                <span className="block text-xs text-slate-500">
                  {estadoFatiga.resultado === null
                    ? "Test de 8 preguntas, antes de conducir"
                    : TEXTO_DEL_RESULTADO[estadoFatiga.resultado].titulo}
                </span>
              </span>
              <Chip texto={estadoFatiga.texto} color={estadoFatiga.color} />
              {estadoFatiga.resultado === null ? (
                <ChevronRight size={18} className="text-slate-400" aria-hidden />
              ) : (
                <span aria-hidden />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => puedeEmpezar && setAbierto(true)}
            disabled={!puedeEmpezar}
            className={`grid min-h-[68px] w-full grid-cols-[32px_1fr_auto_18px] items-center gap-3 px-4 py-3 text-left disabled:opacity-50 ${
              conFatiga ? "border-t border-slate-200" : ""
            }`}
          >
            <span
              className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${
                hecho ? "bg-emerald-500 text-white" : "bg-[#BADC1E] text-[#0A1014]"
              }`}
            >
              {hecho ? <Check size={16} aria-hidden /> : numeroDelChecklist}
            </span>
            <span className="min-w-0">
              <b className="block text-[15px] text-slate-900">Checklist pre-uso</b>
              <span className="block text-xs text-slate-500">
                {hecho ? `Hecho hoy a las ${hora(hoy[0].creado_en)}` : "Pendiente de hoy"}
              </span>
            </span>
            <Chip texto={hecho ? "Hecho" : "Pendiente"} color={hecho ? "g" : "m"} />
            <ChevronRight size={18} className="text-slate-400" aria-hidden />
          </button>

          <div className="grid min-h-[68px] w-full grid-cols-[32px_1fr_auto_18px] items-center gap-3 border-t border-slate-200 px-4 py-3">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-500">
              {numeroDelChecklist + 1}
            </span>
            <span className="min-w-0">
              <b className="block text-[15px] text-slate-900">Autorización de la salida</b>
              <span className="block text-xs text-slate-500">
                {esLider ? "La da quien autoriza" : "La da tu líder"}
              </span>
            </span>
            <Chip texto={hecho ? estado.texto : "Al terminar"} color={hecho ? estado.color : "m"} />
            <span aria-hidden />
          </div>
          <CierreDeJornada
            desde={numeroDelChecklist + 2}
            lineas={resumen.lineas}
            cerrada={resumen.cerrada}
            onVerResumen={verResumen}
          />
        </div>
      </section>

      {detenidoPorFatiga && estadoFatiga.resultado && (
        <div
          role="alert"
          className={`rounded-2xl border-l-4 p-4 ${
            estadoFatiga.resultado === "no_conduce"
              ? "border-red-500 bg-red-50 text-red-900"
              : "border-amber-400 bg-amber-50 text-amber-900"
          }`}
        >
          <b className="block">{TEXTO_DEL_RESULTADO[estadoFatiga.resultado].titulo}</b>
          <span className="text-sm">{TEXTO_DEL_RESULTADO[estadoFatiga.resultado].detalle}</span>
        </div>
      )}
      {conFatiga && esLider && delEquipo && (
        <FatigaDelEquipo
          alertasDeHoy={delEquipo.alertasDeHoy}
          porFirmar={delEquipo.porFirmar}
          puedeFirmar={puedeFirmar}
          onFirmada={() => void recargar()}
        />
      )}
      {!fatigaPendiente && !cambio && siguiente && (
        <button
          type="button"
          onClick={siguiente.hacer}
          className="min-h-[52px] w-full rounded-2xl bg-[#BADC1E] px-4 text-base font-bold text-[#0A1014] hover:brightness-95"
        >
          {siguiente.texto}
        </button>
      )}
      {fatigaPendiente ? (
        <button
          type="button"
          onClick={() => setFatigaAbierta(true)}
          className="min-h-[52px] w-full rounded-2xl bg-[#BADC1E] px-4 text-base font-bold text-[#0A1014] hover:brightness-95"
        >
          Empezar fatiga
        </button>
      ) : (
        !detenidoPorFatiga &&
        (!hecho ? (
          <button
            type="button"
            onClick={() => setAbierto(true)}
            className="min-h-[52px] w-full rounded-2xl bg-[#BADC1E] px-4 text-base font-bold text-[#0A1014] hover:brightness-95"
          >
            Empezar checklist
          </button>
        ) : cambio ? (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">
              Tu unidad asignada cambió y todavía no tiene checklist hoy.
            </p>
            <button
              type="button"
              onClick={() => setAbierto(true)}
              className="min-h-[52px] w-full rounded-2xl bg-[#BADC1E] px-4 text-base font-bold text-[#0A1014] hover:brightness-95"
            >
              Hacer el checklist de {cambio.placa_codigo}
            </button>
          </div>
        ) : (
          // Ya hecho y sin cambio de unidad: no es una acción principal. Queda colapsado para que no confunda.
          <details className="rounded-2xl border border-slate-200 bg-white px-4">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-slate-600">
              Más opciones
            </summary>
            <div className="pb-3">
              <button
                type="button"
                onClick={() => setAbierto(true)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-800"
              >
                Hacer otro checklist
              </button>
            </div>
          </details>
        ))
      )}

      {hoy.length > 0 && (
        <section aria-labelledby="de-hoy">
          <h2
            id="de-hoy"
            className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500"
          >
            Lo que llenaste hoy
          </h2>
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {hoy.map((c) => (
              <li key={c.id} className="px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <b className="block truncate text-slate-900">{unidadDe(c)}</b>
                    <span className="text-xs text-slate-500">{hora(c.creado_en)}</span>
                  </span>
                  <span className={`text-sm font-semibold ${resultadoDe(c.resultado).clase}`}>
                    {resultadoDe(c.resultado).texto}
                  </span>
                </div>
                {c.de_lider && (
                  <p
                    className={`mt-1 text-xs font-semibold ${
                      c.visto_bueno ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {c.visto_bueno
                      ? `Visto bueno de SSOMA: ${c.visto_bueno.por_nombre}`
                      : "Pendiente de SSOMA"}
                  </p>
                )}
                {puedeFirmar && (
                  <div className="mt-2">
                    <button
                      type="button"
                      aria-expanded={firmando === c.id}
                      onClick={() => setFirmando(firmando === c.id ? null : c.id)}
                      className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                    >
                      {firmando === c.id ? "Ocultar la firma" : "Firmar"}
                    </button>
                    {firmando === c.id && (
                      <div className="mt-2">
                        <FirmaDigital registroTipo="checklist" registroId={String(c.id)} />
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {resumenAbierto && (
        <ResumenDeLaJornada
          fecha={resumen.fecha}
          lineas={resumen.lineas}
          sinSenal={resumen.sinSenal}
          faltaEnviar={resumen.faltaEnviar}
          onCerrar={() => setResumenAbierto(false)}
        />
      )}

      {fatigaAbierta && (
        <FatigaPorPasos
          equipoIdInicial={asignada?.equipo_id ?? null}
          asignada={asignada}
          onCerrar={() => setFatigaAbierta(false)}
          onRegistrada={(f: FatigaEnviada) => {
            setFatigaAbierta(false);
            setElegidaEnFatiga(f.equipoId);
            if (f.enCola) {
              setFatigaEnCola({ resultado: f.resultado, creado_en: f.creadoEn });
            } else {
              void recargar();
            }
          }}
        />
      )}

      {abierto && (
        <AbrirChecklist
          equipoIdInicial={cambio?.equipo_id ?? elegidaEnFatiga ?? asignada?.equipo_id ?? null}
          asignada={asignada}
          onCerrar={() => setAbierto(false)}
          onRegistrado={() => {
            setAbierto(false);
            void recargar();
          }}
        />
      )}
    </div>
  );
}
