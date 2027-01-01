// client/src/components/jornada/FatigaPorPasos.tsx
//
// El test de fatiga y somnolencia del celular del conductor y del líder de mina (maqueta
// maqueta_mobile_perfil_conductor_minero, formato FORM-SIG-SIC-22): 1. datos, 2. ocho preguntas de una en una,
// 3. revisar y enviar, 4. enviado con su resultado. Es lo primero de la jornada: sigue el checklist.
//
// Se llena también SIN señal: las preguntas viajan con la app, el `cliente_uuid` se fija al abrir (un doble toque
// no crea dos) y el POST entra a la cola del teléfono (apiFetch responde 202). El resultado definitivo lo calcula el
// servidor; el que se ve antes de enviar es un adelanto con la misma regla (fatigaDeLaJornada.ts).
import { ArrowLeft, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import AvisoDeUnidad from "./AvisoDeUnidad";
import {
  avanzaSola,
  detalleDelResultado,
  faltaEnLaPregunta,
  LICENCIAS,
  PREGUNTAS_DE_FATIGA,
  resultadoDeFatiga,
  TEXTO_DEL_RESULTADO,
  type RespuestaEscrita,
  type ResultadoDeFatiga,
} from "./fatigaDeLaJornada";
import { motivoParaEnviar, type UnidadAsignada } from "./unidadAsignada";
import { useAuth } from "../../context/AuthContext";
import { quienLoRevisa } from "../../modules/rolesDeLider";
import { tieneModulo, tieneUnidades } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import type { UnidadParaChecklist } from "../checklists/NuevoChecklist";
import { opcionesDeUnidad } from "../comunes/opcionesDeUnidad";
import { SelectorBuscable } from "../comunes/SelectorBuscable";
import FirmaDigital from "../firmas/FirmaDigital";
import { descargarFatigaPdf } from "../mantenimiento/mantenimientoApi";

type Paso = "datos" | "preguntas" | "revisar" | "enviado";
const ORDEN: Paso[] = ["datos", "preguntas", "revisar", "enviado"];

const COLOR = {
  g: "border-emerald-500 bg-emerald-50 text-emerald-900",
  a: "border-amber-400 bg-amber-50 text-amber-900",
  r: "border-red-500 bg-red-50 text-red-900",
  m: "border-slate-300 bg-slate-50 text-slate-800",
} as const;

/** Cuánto se ve la respuesta marcada antes de pasar a la siguiente pregunta. */
const PAUSA_ANTES_DE_AVANZAR_MS = 300;

const campo =
  "w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base outline-none focus:ring-2 focus:ring-slate-900";
const etiqueta = "text-xs font-bold uppercase text-slate-500";

/** Lo que «Mi jornada» necesita saber al terminar: qué resultado quedó y si todavía está en la cola del teléfono. */
export interface FatigaEnviada {
  resultado: ResultadoDeFatiga;
  enCola: boolean;
  creadoEn: string;
  /** La unidad que eligió (vacía si escribió un activo): el checklist de después abre con ella. */
  equipoId: number | null;
}

export default function FatigaPorPasos({
  equipoIdInicial,
  asignada,
  onCerrar,
  onRegistrada,
}: {
  /** La unidad con la que abre: la asignada. Si no está en la lista, queda vacía. */
  equipoIdInicial: number | null;
  /** La unidad asignada a quien llena (null = no tiene): contra ella se avisa si elige otra. */
  asignada: UnidadAsignada | null;
  onCerrar: () => void;
  onRegistrada: (f: FatigaEnviada) => void;
}) {
  const { usuario } = useAuth();
  const conUnidades = tieneUnidades(usuario);
  const puedeFirmar = tieneModulo(usuario, "firmas");
  const aQuien = quienLoRevisa(usuario?.rol);

  const [paso, setPaso] = useState<Paso>("datos");
  const [indice, setIndice] = useState(0);
  const [equipos, setEquipos] = useState<UnidadParaChecklist[]>([]);
  const [equipoId, setEquipoId] = useState("");
  const [activoTexto, setActivoTexto] = useState("");
  const [motivoUnidad, setMotivoUnidad] = useState("");
  const [licencia, setLicencia] = useState<string>("A-IIb");
  const [respuestas, setRespuestas] = useState<(RespuestaEscrita | undefined)[]>(() =>
    PREGUNTAS_DE_FATIGA.map(() => undefined)
  );
  const [problema, setProblema] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [bajando, setBajando] = useState(false);
  const [enviado, setEnviado] = useState<{
    id: number | null;
    enCola: boolean;
    resultado: ResultadoDeFatiga;
    creadoEn: string;
  } | null>(null);
  // Se fija al ABRIR, no al enviar: un doble toque manda el mismo código y el servidor no duplica.
  const [clienteUuid] = useState(() => crypto.randomUUID());

  // Las unidades se leen del servidor o de lo que guardó el teléfono; sin ninguna de las dos queda al menos la suya, y
  // también se puede escribir el activo a mano.
  const asignadaId = asignada?.equipo_id;
  const asignadaPlaca = asignada?.placa_codigo;
  useEffect(() => {
    if (!conUnidades) return;
    let vigente = true;
    apiFetch("/api/erp/checklists/unidades")
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((cuerpo) => {
        if (!vigente) return;
        const lista: UnidadParaChecklist[] = Array.isArray(cuerpo?.data)
          ? cuerpo.data
          : asignadaId !== undefined
            ? [{ id: asignadaId, placa_codigo: asignadaPlaca ?? "" }]
            : [];
        setEquipos(lista);
        if (equipoIdInicial !== null && lista.some((e) => e.id === equipoIdInicial)) {
          setEquipoId(String(equipoIdInicial));
        }
      });
    return () => {
      vigente = false;
    };
  }, [conUnidades, equipoIdInicial, asignadaId, asignadaPlaca]);

  // Tocar Sí o No guarda la respuesta y pasa a la siguiente (salvo la última y las que piden un detalle): un toque por
  // pregunta. Pasa unos instantes después de marcarla, para que se vea que el toque quedó registrado; en ese lapso los
  // botones no responden (un doble toque no salta dos preguntas). «Atrás» vuelve a corregir con la respuesta marcada.
  const [avanzando, setAvanzando] = useState(false);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    },
    []
  );
  const responder = (i: number, respuesta: "si" | "no") => {
    if (avanzando) return;
    setRespuestas((r) =>
      r.map((x, k) =>
        k === i ? { respuesta, detalle: respuesta === "si" ? x?.detalle : null } : x
      )
    );
    setProblema(null);
    if (avanzaSola(i, respuesta)) {
      setAvanzando(true);
      temporizador.current = setTimeout(() => {
        setIndice(i + 1);
        setAvanzando(false);
      }, PAUSA_ANTES_DE_AVANZAR_MS);
    }
  };
  const detallar = (i: number, detalle: string) =>
    setRespuestas((r) => r.map((x, k) => (k === i && x ? { ...x, detalle } : x)));

  const bajarPdf = async (id: number) => {
    setBajando(true);
    setProblema(null);
    try {
      await descargarFatigaPdf(id);
    } catch {
      setProblema("No se pudo descargar el PDF. Inténtalo otra vez.");
    } finally {
      setBajando(false);
    }
  };

  const adelanto = resultadoDeFatiga(respuestas);

  const salirDeDatos = () => {
    setProblema(null);
    if (!equipoId && !activoTexto.trim()) {
      setProblema(
        conUnidades ? "Elige la unidad o escribe el activo o lugar." : "Escribe el activo o lugar."
      );
      return;
    }
    setIndice(0);
    setPaso("preguntas");
  };

  const siguiente = () => {
    if (avanzando) return;
    const falta = faltaEnLaPregunta(indice, respuestas[indice]);
    if (falta) return setProblema(falta);
    setProblema(null);
    if (indice === PREGUNTAS_DE_FATIGA.length - 1) setPaso("revisar");
    else setIndice(indice + 1);
  };

  const atras = () => {
    if (avanzando) return;
    setProblema(null);
    if (paso === "revisar") {
      setIndice(PREGUNTAS_DE_FATIGA.length - 1);
      setPaso("preguntas");
    } else if (paso === "preguntas" && indice > 0) setIndice(indice - 1);
    else setPaso("datos");
  };

  const enviar = async () => {
    if (guardando) return;
    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/fatiga", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cliente_uuid: clienteUuid,
          equipo_id: equipoId ? Number(equipoId) : undefined,
          activo_texto: activoTexto.trim() || undefined,
          unidad_motivo: motivoParaEnviar(
            conUnidades,
            asignada,
            equipoId,
            activoTexto,
            motivoUnidad
          ),
          licencia,
          respuestas: respuestas.map((r) => ({
            respuesta: r?.respuesta ?? "no",
            detalle: r?.detalle?.trim() || undefined,
          })),
        }),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        setProblema(error.message || "No se pudo enviar el test.");
        return;
      }
      const creadoEn = new Date().toISOString();
      // 202 = no había red y quedó en la cola del teléfono (ver apiFetch): se envía solo al volver la señal.
      if (res.status === 202) {
        setEnviado({ id: null, enCola: true, resultado: adelanto, creadoEn });
      } else {
        const registrada = await res.json().catch(() => ({}));
        setEnviado({
          id: typeof registrada.id === "number" ? registrada.id : null,
          enCola: false,
          resultado: (registrada.resultado as ResultadoDeFatiga) ?? adelanto,
          creadoEn: registrada.creado_en ?? creadoEn,
        });
      }
      setPaso("enviado");
    } finally {
      setGuardando(false);
    }
  };

  const terminar = () => {
    if (enviado) {
      onRegistrada({
        resultado: enviado.resultado,
        enCola: enviado.enCola,
        creadoEn: enviado.creadoEn,
        equipoId: equipoId ? Number(equipoId) : null,
      });
    } else onCerrar();
  };

  const pregunta = PREGUNTAS_DE_FATIGA[indice];
  const actual = respuestas[indice];
  const textoAdelanto = TEXTO_DEL_RESULTADO[adelanto];
  const textoFinal = enviado ? TEXTO_DEL_RESULTADO[enviado.resultado] : null;
  const progreso = ORDEN.indexOf(paso);

  return (
    <div
      role="dialog"
      aria-label="Fatiga y somnolencia"
      className="fixed inset-0 z-50 flex flex-col bg-white text-slate-900"
    >
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        {paso === "preguntas" || paso === "revisar" ? (
          <button
            type="button"
            onClick={atras}
            aria-label="Volver al paso anterior"
            className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200"
          >
            <ArrowLeft size={20} aria-hidden />
          </button>
        ) : null}
        <b className="flex-1 text-base">Fatiga y somnolencia</b>
        <button
          type="button"
          onClick={paso === "enviado" ? terminar : onCerrar}
          aria-label="Cerrar"
          className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200"
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="flex gap-1 px-4 pt-3" aria-hidden>
        {ORDEN.map((p, i) => (
          <i
            key={p}
            className={`h-1.5 flex-1 rounded-full ${i <= progreso ? "bg-[#BADC1E]" : "bg-slate-200"}`}
          />
        ))}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {paso === "datos" && (
          <>
            <p className="text-xs font-bold uppercase text-slate-500">
              FORM-SIG-SIC-22 · test de autoevaluación
            </p>
            <h2 className="text-xl font-bold">Antes de conducir, responde con sinceridad</h2>
            {conUnidades && (
              <div className="space-y-1">
                <label htmlFor="fatiga-unidad" className={etiqueta}>
                  Unidad
                </label>
                <SelectorBuscable
                  id="fatiga-unidad"
                  opciones={opcionesDeUnidad(equipos, "Sin unidad")}
                  valor={equipoId}
                  onElegir={setEquipoId}
                  placeholder="Elige tu unidad"
                  etiquetaBuscador="Buscar unidad"
                />
              </div>
            )}
            {!equipoId && (
              <div className="space-y-1">
                <label htmlFor="fatiga-activo" className={etiqueta}>
                  {conUnidades ? "Activo o lugar (si no es una unidad)" : "Activo o lugar"}
                </label>
                <input
                  id="fatiga-activo"
                  type="text"
                  maxLength={120}
                  placeholder="Ej. Volquete, Camioneta"
                  className={campo}
                  value={activoTexto}
                  onChange={(e) => setActivoTexto(e.target.value)}
                />
              </div>
            )}
            {conUnidades && (
              <AvisoDeUnidad
                asignada={asignada}
                equipoId={equipoId}
                activoTexto={activoTexto}
                motivo={motivoUnidad}
                onMotivo={setMotivoUnidad}
              />
            )}
            <div className="space-y-1">
              <label htmlFor="fatiga-licencia" className={etiqueta}>
                Clase de licencia de conducir
              </label>
              <select
                id="fatiga-licencia"
                className={campo}
                value={licencia}
                onChange={(e) => setLicencia(e.target.value)}
              >
                {LICENCIAS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        {paso === "preguntas" && (
          <>
            <p className={etiqueta}>
              Pregunta {pregunta.n} de {PREGUNTAS_DE_FATIGA.length}
            </p>
            <h2 className="text-lg font-bold leading-snug">{pregunta.texto}</h2>
            <div className="flex flex-col gap-3">
              {(["si", "no"] as const).map((valor) => (
                <button
                  key={valor}
                  type="button"
                  aria-pressed={actual?.respuesta === valor}
                  onClick={() => responder(indice, valor)}
                  className={`min-h-[64px] rounded-2xl border-2 text-xl font-bold ${
                    actual?.respuesta === valor
                      ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
                      : "border-slate-300 bg-white text-slate-700"
                  }`}
                >
                  {valor === "si" ? "Sí" : "No"}
                </button>
              ))}
            </div>
            {pregunta.admiteDetalle &&
              (pregunta.detalleSiSi ? actual?.respuesta === "si" : !!actual) && (
                <div className="space-y-1">
                  <label htmlFor="fatiga-detalle" className={etiqueta}>
                    {pregunta.detalleSiSi ? "Detalla cuál" : "Detalla (opcional)"}
                  </label>
                  <textarea
                    id="fatiga-detalle"
                    rows={3}
                    maxLength={500}
                    className={`${campo} py-2`}
                    value={actual?.detalle ?? ""}
                    onChange={(e) => detallar(indice, e.target.value)}
                  />
                </div>
              )}
          </>
        )}

        {paso === "revisar" && (
          <>
            <h2 className="text-xl font-bold">Revisa y envía</h2>
            <div className={`rounded-xl border-l-4 p-4 ${COLOR[textoAdelanto.color]}`}>
              <b className="block">{textoAdelanto.titulo}</b>
              <span className="text-sm">{detalleDelResultado(adelanto, "por_enviar", aQuien)}</span>
            </div>
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {PREGUNTAS_DE_FATIGA.map((p, i) => (
                <li key={p.n} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                  <span className="flex-1">
                    {p.n}. {p.texto.length > 70 ? `${p.texto.slice(0, 70)}…` : p.texto}
                  </span>
                  <b>{respuestas[i]?.respuesta === "si" ? "Sí" : "No"}</b>
                </li>
              ))}
            </ul>
          </>
        )}

        {paso === "enviado" && enviado && textoFinal && (
          <>
            <h2 className="text-xl font-bold">
              {enviado.enCola ? "Guardado en tu teléfono" : "Test enviado"}
            </h2>
            <div className={`rounded-xl border-l-4 p-4 ${COLOR[textoFinal.color]}`}>
              <b className="block">{textoFinal.titulo}</b>
              <span className="text-sm">
                {detalleDelResultado(
                  enviado.resultado,
                  enviado.enCola ? "en_el_telefono" : "enviado",
                  aQuien
                )}
              </span>
            </div>
            {enviado.enCola && (
              <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                Sin señal: el test se envía solo cuando vuelva la red.
                {puedeFirmar && " La firma se hace después, desde «Mi jornada»."}
              </p>
            )}
            {!enviado.enCola && enviado.id !== null && (
              <div className="space-y-1">
                <button
                  type="button"
                  disabled={bajando}
                  onClick={() => void bajarPdf(enviado.id as number)}
                  className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white text-base font-bold text-slate-800 disabled:opacity-60"
                >
                  {bajando ? "Preparando…" : "Descargar resumen en PDF"}
                </button>
              </div>
            )}
            {!enviado.enCola && enviado.id !== null && puedeFirmar && (
              <div className="space-y-2">
                <p className={etiqueta}>Firma de la fatiga</p>
                <FirmaDigital registroTipo="fatiga" registroId={String(enviado.id)} />
              </div>
            )}
          </>
        )}

        {problema && (
          <p role="alert" className="rounded-xl border-l-4 border-red-500 bg-red-50 p-3 text-sm">
            {problema}
          </p>
        )}
      </div>

      <footer className="flex gap-3 border-t border-slate-200 px-4 py-3">
        {paso === "datos" && (
          <button
            type="button"
            onClick={salirDeDatos}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] text-base font-bold text-[#0A1014]"
          >
            Empezar
          </button>
        )}
        {(paso === "preguntas" || paso === "revisar") && (
          <button
            type="button"
            onClick={atras}
            className="min-h-[52px] rounded-2xl border border-slate-300 px-5 text-base font-bold text-slate-800"
          >
            Atrás
          </button>
        )}
        {paso === "preguntas" &&
          !avanzando &&
          (actual || indice === PREGUNTAS_DE_FATIGA.length - 1) && (
            // Con un toque ya avanza solo; este botón queda para la última (pide «Revisar»), las que piden detalle y
            // las que se corrigen con «Atrás».
            <button
              type="button"
              onClick={siguiente}
              className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] text-base font-bold text-[#0A1014]"
            >
              {indice === PREGUNTAS_DE_FATIGA.length - 1 ? "Revisar" : "Siguiente"}
            </button>
          )}
        {paso === "revisar" && (
          <button
            type="button"
            onClick={() => void enviar()}
            disabled={guardando}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] text-base font-bold text-[#0A1014] disabled:opacity-60"
          >
            {guardando ? "Enviando…" : "Enviar test"}
          </button>
        )}
        {paso === "enviado" && (
          <button
            type="button"
            onClick={terminar}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] text-base font-bold text-[#0A1014]"
          >
            Terminar
          </button>
        )}
      </footer>
    </div>
  );
}
