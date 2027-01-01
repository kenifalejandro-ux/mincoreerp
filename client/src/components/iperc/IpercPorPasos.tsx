// client/src/components/iperc/IpercPorPasos.tsx
//
// El llenado del IPERC en el celular del conductor y del líder de mina (#771, maqueta_mobile_perfil_conductor_minero):
// 1. tarea y lugar, 2. cada peligro con su control («Comprendo y cumpliré»), 3. revisar y enviar, 4. enviado y a firmar.
// Los peligros y controles salen de la línea base que el supervisor aprobó: la persona no los escribe ni se le marcan.
// Se llena también SIN señal: la línea base viaja guardada en el teléfono, el `cliente_uuid` se fija al abrir y el POST
// entra a la cola (apiFetch responde 202). La firma se pide al enviar; sin señal queda pendiente en «Mis IPERC».
// Cada perfil llena lo suyo (el conductor no ve PETS, orden de trabajo ni materiales). Para todos, un peligro por pantalla
// y un bloque de verificaciones por pantalla (ver llenadoPorBloques.ts). Donde SSOMA lo permite, el conductor puede
// partir de lo que registró la última vez (#836).
import { ArrowLeft, Check, X } from "lucide-react";
import { useState } from "react";

import { avisoDeSalida } from "./avisoDeSalida";
import CartelDeSalida from "./CartelDeSalida";
import { RiesgoInicialYResidual } from "./EvaluacionDeRiesgo";
import {
  CLASIFICACIONES,
  NOMBRE_DE_CLASIFICACION,
  MAX_TEXTO_OTROS,
  gruposAResponder,
  type OtrosTextos,
  type Verificacion,
} from "./formatoSic013";
import {
  DATOS_VACIOS,
  cuerpoDelIperc,
  puedeEnviarIperc,
  sePuedeCopiar,
  type Comprendidos,
  type Correccion,
  type DatosDelTrabajo,
  type TareaParaLlenar,
  type UltimoRegistro,
} from "./ipercCelular";
import {
  confirmarLosDemas,
  faltanEnElGrupo,
  indicacionDelGrupo,
  llenadoCortoEsNuevo,
  marcarLlenadoCortoVisto,
  tocarConcepto,
} from "./llenadoPorBloques";
import LoDeLaUltimaVez from "./LoDeLaUltimaVez";
import { marcarUltimaVista, ultimaEsNueva } from "./novedadUltima";
import ResumenDeVerificaciones from "./ResumenDeVerificaciones";
import { calcularSalida, type ReglasDeSalida } from "./salida";
import TocarLosQueAplican from "./TocarLosQueAplican";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import FirmaDigital from "../firmas/FirmaDigital";
import type { Impedimento } from "../jornada/impedimento";
import { unidadAsignadaGuardada } from "../jornada/unidadAsignada";

type Paso = "tarea" | "ultima" | "datos" | "peligros" | "verificacion" | "revisar" | "enviado";
const ORDEN: Paso[] = [
  "tarea",
  "ultima",
  "datos",
  "peligros",
  "verificacion",
  "revisar",
  "enviado",
];

const campo =
  "w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base outline-none focus:ring-2 focus:ring-slate-900";
const etiqueta = "text-xs font-bold uppercase text-slate-500";
const boton =
  "min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] text-base font-bold text-[#0A1014] disabled:opacity-50";

const INDICACION_SI_NO =
  "Responde Sí o No en cada una. Si algo no está en regla, marca No: así queda registrado.";

export default function IpercPorPasos({
  tareas,
  reglas,
  correccion,
  ultimos,
  impedimento = null,
  onRecordar,
  onCerrar,
  onTerminado,
}: {
  tareas: TareaParaLlenar[];
  /** Lo que la empresa cambió de cuándo se sale (#817); sin ellas, lo de fábrica. */
  reglas?: ReglasDeSalida;
  /** Se corrige un IPERC anterior: sale con sus respuestas, menos los peligros y la firma (#803). */
  correccion?: Correccion;
  /** Lo que registró la última vez en cada tarea (#836). */
  ultimos?: UltimoRegistro[];
  /** Su fatiga o su unidad no lo dejan salir: se llena igual, pero no dice «Puedes empezar la tarea». */
  impedimento?: Impedimento | null;
  onRecordar?: (u: UltimoRegistro) => void;
  onCerrar: () => void;
  /** Se envió (o quedó guardado sin señal): la lista de «Mis IPERC» se vuelve a leer. */
  onTerminado: () => void;
}) {
  const { usuario } = useAuth();
  const puedeFirmar = tieneModulo(usuario, "firmas");
  const esConductor = usuario?.rol === "conductor_mina";
  const [esNuevo] = useState(llenadoCortoEsNuevo);
  const [paso, setPaso] = useState<Paso>(correccion ? "datos" : "tarea");
  const [tareaId, setTareaId] = useState<number | null>(
    correccion?.tareaId ?? (tareas.length === 1 ? tareas[0].id : null)
  );
  const datosDeInicio = (): DatosDelTrabajo => ({
    ...DATOS_VACIOS,
    lugar: tareas.length === 1 ? (tareas[0].area_frente ?? "") : "",
    // El equipo del conductor es su unidad: sale puesta la que tiene asignada y la puede cambiar.
    equipos: esConductor ? (unidadAsignadaGuardada(usuario?.id)?.placa_codigo ?? "") : "",
    ...correccion?.datos,
  });
  const [datos, setDatos] = useState<DatosDelTrabajo>(datosDeInicio);
  // «Todo igual»: se salta datos y verificaciones. `copiado`: el formulario trae respuestas de la última vez.
  const [igual, setIgual] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [ultimaNueva] = useState(ultimaEsNueva);
  const [comprendidos, setComprendidos] = useState<Comprendidos>({});
  const [verificacion, setVerificacion] = useState<Verificacion>(correccion?.verificacion ?? {});
  // Lo escrito en las líneas «Otros:» del formato (grupo → texto).
  const [otros, setOtros] = useState<OtrosTextos>(correccion?.otros ?? {});
  // En «peligros» y en «verificacion», cuál está en pantalla: uno a la vez.
  const [bloque, setBloque] = useState(0);
  const [problema, setProblema] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [enviado, setEnviado] = useState<{ id: number | null; enCola: boolean } | null>(null);
  const [firmadaEn, setFirmadaEn] = useState<string | null>(null);
  // Se fijan al ABRIR, no al enviar: un doble toque manda el mismo código y el servidor no duplica; y la hora de inicio
  // (con la de envío) dice cuánto tardó en llenarlo.
  const [clienteUuid] = useState(() => crypto.randomUUID());
  const [iniciadoEn] = useState(() => new Date().toISOString());

  const tarea = tareas.find((t) => t.id === tareaId) ?? null;
  const grupos = gruposAResponder(datos.requierePetar);
  const enPantalla = grupos[Math.min(bloque, grupos.length - 1)];
  // La barra de avance: cada peligro y cada bloque de verificaciones es una pantalla.
  const peligro = tarea?.items[bloque];
  const dePeligros = Math.max(1, tarea?.items.length ?? 1);
  // Lo de la última vez, si en esta tarea se puede usar.
  const ultimo =
    esConductor && !correccion && tarea ? ultimos?.find((u) => sePuedeCopiar(u, tarea)) : undefined;
  const pantallas: Record<Paso, number> = {
    tarea: 1,
    ultima: ultimo ? 1 : 0,
    datos: igual ? 0 : 1,
    peligros: dePeligros,
    verificacion: igual ? 0 : grupos.length,
    revisar: 1,
    enviado: 1,
  };
  const enEstePaso = paso === "peligros" || paso === "verificacion" ? bloque : 0;
  const progreso = ORDEN.slice(0, ORDEN.indexOf(paso)).reduce(
    (suma, p) => suma + pantallas[p],
    enEstePaso
  );
  // Lo que el conductor lee al enviar: con las mismas reglas del servidor, para que salga también sin señal.
  const resultado = calcularSalida(verificacion, datos.requierePetar, tarea?.items ?? [], reglas);
  const aviso = esConductor
    ? avisoDeSalida(
        {
          estado: "borrador",
          firmada_en: firmadaEn,
          salida: resultado.salida,
          salida_motivos: resultado.motivos,
        },
        puedeFirmar,
        String,
        impedimento
      )
    : null;
  // Los grupos que se responden Sí o No uno por uno: los que no son de «tocar los que aplican».
  const gruposSiNo = grupos.filter((g) => !indicacionDelGrupo(g.id));

  const elegirTarea = (id: number) => {
    const t = tareas.find((x) => x.id === id);
    // Otra tarea no se responde con las respuestas de la que se estaba corrigiendo o copiando.
    if (id !== tareaId && (correccion || copiado)) {
      setVerificacion({});
      setOtros({});
      if (copiado) setDatos(datosDeInicio());
      setCopiado(false);
      setIgual(false);
    }
    setTareaId(id);
    setDatos((d) => ({ ...d, lugar: t?.area_frente ?? "" }));
    setComprendidos({});
  };
  const poner = (campo: keyof DatosDelTrabajo, valor: string | boolean | null) =>
    setDatos((d) => ({ ...d, [campo]: valor }));
  const responderVerificacion = (grupo: string, concepto: string, sí: boolean) =>
    setVerificacion((v) => ({ ...v, [grupo]: { ...v[grupo], [concepto]: sí } }));
  // Al borrar lo escrito en «Otros:» se borra también su Sí/No: sin texto no hay qué responder.
  const escribirOtros = (grupo: string, texto: string) => {
    setOtros((o) => ({ ...o, [grupo]: texto }));
    if (texto.trim() === "") {
      setVerificacion((v) => {
        const { otros: _quitado, ...resto } = v[grupo] ?? {};
        return { ...v, [grupo]: resto };
      });
    }
  };

  const adelante = () => {
    setProblema(null);
    if (paso === "tarea") {
      if (!tarea) return setProblema("Elige la tarea que vas a hacer.");
      if (!ultimo) setIgual(false);
      return setPaso(ultimo ? "ultima" : "datos");
    }
    if (paso === "datos") {
      if (!datos.lugar.trim()) {
        return setProblema(esConductor ? "Escribe el lugar." : "Escribe el lugar o frente.");
      }
      if (datos.clasificacion === "") return setProblema("Elige la clasificación de la tarea.");
      if (datos.requierePetar === null) {
        return setProblema(
          esConductor
            ? "Responde si tu tarea requiere PETAR."
            : "Responde si además del PETS requiere PETAR."
        );
      }
      setBloque(0);
      return setPaso("peligros");
    }
    if (paso === "peligros") {
      if (peligro && comprendidos[peligro.id] !== true) {
        return setProblema("Toca «Comprendo y cumpliré» para seguir.");
      }
      if (bloque < dePeligros - 1) return setBloque(bloque + 1);
      setBloque(0);
      return setPaso(igual ? "revisar" : "verificacion");
    }
    if (paso === "verificacion") {
      // En los bloques de tocar, «Siguiente» guarda como No lo que no tocó; en los demás faltan sus Sí o No.
      if (indicacionDelGrupo(enPantalla.id)) {
        marcarLlenadoCortoVisto();
        setVerificacion((v) => confirmarLosDemas(v, enPantalla));
      } else {
        const faltan = faltanEnElGrupo(verificacion, enPantalla, otros);
        if (faltan > 0) {
          return setProblema(
            faltan === 1
              ? "Falta una verificación por responder."
              : `Faltan ${faltan} verificaciones por responder.`
          );
        }
      }
      if (bloque < grupos.length - 1) return setBloque(bloque + 1);
      return setPaso("revisar");
    }
  };

  /** Parte de lo de la última vez: con «Todo igual» va directo a los peligros; si hay un cambio, recorre las pantallas. */
  const usarUltimo = (u: UltimoRegistro, todoIgual: boolean) => {
    marcarUltimaVista();
    setProblema(null);
    // La unidad de hoy (la asignada) pesa más que la de la última vez.
    setDatos((d) => ({ ...u.datos, equipos: d.equipos || u.datos.equipos }));
    setVerificacion(u.verificacion);
    setOtros(u.otros);
    setCopiado(true);
    setIgual(todoIgual);
    setBloque(0);
    setPaso(todoIgual ? "peligros" : "datos");
  };

  const atras = () => {
    setProblema(null);
    if (paso === "revisar") {
      setBloque(igual ? dePeligros - 1 : grupos.length - 1);
      setPaso(igual ? "peligros" : "verificacion");
    } else if ((paso === "peligros" || paso === "verificacion") && bloque > 0) {
      setBloque(bloque - 1);
    } else if (paso === "verificacion") {
      setBloque(dePeligros - 1);
      setPaso("peligros");
    } else if (paso === "peligros") setPaso(igual ? "ultima" : "datos");
    else if (paso === "datos") setPaso(ultimo ? "ultima" : "tarea");
    else if (paso === "ultima") setPaso("tarea");
  };

  const enviar = async () => {
    if (guardando || !tarea || !puedeEnviarIperc(tarea, datos, comprendidos, verificacion, otros))
      return;
    setGuardando(true);
    setProblema(null);
    try {
      const res = await apiFetch("/api/erp/iperc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          cuerpoDelIperc(tarea, datos, comprendidos, verificacion, clienteUuid, iniciadoEn, otros)
        ),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        setProblema(error.message || "No se pudo enviar el IPERC.");
        return;
      }
      // 202 = no había red y quedó en la cola del teléfono (ver apiFetch): se envía solo al volver la señal.
      if (res.status === 202) {
        setEnviado({ id: null, enCola: true });
      } else {
        const registrado = await res.json().catch(() => ({}));
        setEnviado({ id: typeof registrado.id === "number" ? registrado.id : null, enCola: false });
      }
      if (esConductor) {
        onRecordar?.({
          lineaBaseId: tarea.id,
          fecha: new Date().toISOString(),
          sirve: true,
          datos,
          verificacion,
          otros,
          pendiente: res.status === 202,
        });
      }
      setPaso("enviado");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="IPERC continuo"
      className="fixed inset-0 z-50 flex flex-col bg-white text-slate-900"
    >
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        {paso !== "tarea" && paso !== "enviado" ? (
          <button
            type="button"
            onClick={atras}
            aria-label="Volver al paso anterior"
            className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200"
          >
            <ArrowLeft size={20} aria-hidden />
          </button>
        ) : null}
        <b className="flex-1 text-base">IPERC continuo</b>
        <button
          type="button"
          onClick={paso === "enviado" ? onTerminado : onCerrar}
          aria-label="Cerrar"
          className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200"
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="flex gap-1 px-4 pt-3" aria-hidden>
        {Array.from({ length: ORDEN.reduce((suma, p) => suma + pantallas[p], 0) }, (_, i) => (
          <i
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i <= progreso ? "bg-[#BADC1E]" : "bg-slate-200"}`}
          />
        ))}
      </div>

      {/* La clave hace que cada pantalla empiece arriba. */}
      <div key={`${paso}-${bloque}`} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {paso === "tarea" && (
          <>
            <p className={etiqueta}>FOR-SIG-SIC-013 · IPERC continuo</p>
            <h2 className="text-xl font-bold">¿Qué tarea vas a hacer?</h2>
            <p className="rounded-xl border-l-4 border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
              Los peligros y sus controles los define el supervisor. Tú respondes cada uno: el
              sistema no marca por ti.
            </p>
            <div className="flex flex-col gap-3">
              {tareas.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={tareaId === t.id}
                  onClick={() => elegirTarea(t.id)}
                  className={`rounded-2xl border-2 p-4 text-left ${
                    tareaId === t.id
                      ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
                      : "border-slate-300 bg-white text-slate-800"
                  }`}
                >
                  <b className="block text-base">{t.proceso_actividad}</b>
                  <span className="text-sm">
                    {t.items.length} {t.items.length === 1 ? "peligro" : "peligros"}
                    {t.area_frente ? ` · ${t.area_frente}` : ""}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {paso === "ultima" && tarea && ultimo && (
          <>
            <p className={etiqueta}>{tarea.proceso_actividad}</p>
            <h2 className="flex items-center text-xl font-bold">
              Como la última vez
              {ultimaNueva && (
                <span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                  Nuevo
                </span>
              )}
            </h2>
            <p className="text-sm text-slate-600">
              Esto registraste el{" "}
              {new Date(ultimo.fecha).toLocaleDateString("es-PE", {
                timeZone: "America/Lima",
                day: "numeric",
                month: "long",
              })}
              . Si hoy algo cambió, toca «Hay un cambio».
            </p>
            <LoDeLaUltimaVez
              ultimo={ultimo}
              unidad={datos.equipos || ultimo.datos.equipos}
              ocultos={tarea.ocultos}
              reglas={reglas}
            />
          </>
        )}

        {correccion && correccion.motivos.length > 0 && paso !== "tarea" && paso !== "enviado" && (
          <div className="rounded-xl border-l-4 border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
            <b className="block">Qué corregir</b>
            {correccion.motivos.map((m) => (
              <span key={m} className="block break-words">
                {m}
              </span>
            ))}
          </div>
        )}

        {paso === "datos" && tarea && (
          <>
            <p className={etiqueta}>{tarea.proceso_actividad}</p>
            <h2 className="text-xl font-bold">Datos del trabajo</h2>
            <div className="space-y-1">
              <label htmlFor="iperc-lugar" className={etiqueta}>
                {esConductor ? "Lugar" : "Lugar o frente de trabajo"}
              </label>
              <input
                id="iperc-lugar"
                type="text"
                maxLength={200}
                className={campo}
                value={datos.lugar}
                onChange={(e) => poner("lugar", e.target.value)}
              />
            </div>
            {esConductor && (
              <CampoOpcional
                id="iperc-unidad"
                titulo="Unidad"
                valor={datos.equipos}
                max={300}
                onChange={(v) => poner("equipos", v)}
              />
            )}
            <div className="space-y-1">
              <p className={etiqueta}>Clasificación de la tarea</p>
              <div
                className="grid grid-cols-3 gap-2"
                role="group"
                aria-label="Clasificación de la tarea"
              >
                {CLASIFICACIONES.map((c) => (
                  <BotonDeOpcion
                    key={c}
                    marcado={datos.clasificacion === c}
                    onClick={() => poner("clasificacion", c)}
                  >
                    {NOMBRE_DE_CLASIFICACION[c]}
                  </BotonDeOpcion>
                ))}
              </div>
            </div>
            {!esConductor && (
              <CampoOpcional
                id="iperc-pets"
                titulo="PETS (si aplica)"
                valor={datos.pets}
                max={200}
                onChange={(v) => poner("pets", v)}
              />
            )}
            <div className="space-y-1">
              <p className={etiqueta}>
                {esConductor ? "¿Tu tarea requiere PETAR?" : "Además del PETS, ¿requiere PETAR?"}
              </p>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="¿Requiere PETAR?">
                <BotonDeOpcion
                  marcado={datos.requierePetar === true}
                  onClick={() => poner("requierePetar", true)}
                >
                  Sí
                </BotonDeOpcion>
                <BotonDeOpcion
                  marcado={datos.requierePetar === false}
                  onClick={() => poner("requierePetar", false)}
                >
                  No
                </BotonDeOpcion>
              </div>
            </div>
            {!esConductor && (
              <>
                <CampoOpcional
                  id="iperc-ot"
                  titulo="Orden de trabajo (si aplica)"
                  valor={datos.ordenTrabajo}
                  max={100}
                  onChange={(v) => poner("ordenTrabajo", v)}
                />
                <CampoOpcional
                  id="iperc-equipos"
                  titulo="Equipos (si aplica)"
                  valor={datos.equipos}
                  max={300}
                  onChange={(v) => poner("equipos", v)}
                />
                <CampoOpcional
                  id="iperc-herramientas"
                  titulo="Herramientas manuales o eléctricas (si aplica)"
                  valor={datos.herramientas}
                  max={300}
                  onChange={(v) => poner("herramientas", v)}
                />
                <CampoOpcional
                  id="iperc-materiales"
                  titulo="Materiales o productos químicos (si aplica)"
                  valor={datos.materiales}
                  max={300}
                  onChange={(v) => poner("materiales", v)}
                />
              </>
            )}
          </>
        )}

        {paso === "peligros" && tarea && peligro && (
          <>
            <p className={etiqueta}>
              {tarea.proceso_actividad} · peligro {bloque + 1} de {tarea.items.length}
            </p>
            <h2 className="text-xl font-bold">Peligros y medidas de control</h2>
            <div className="space-y-2 rounded-2xl border border-slate-200 p-4">
              <p className="text-xs font-bold uppercase text-slate-500">
                {peligro.etapa_actividad}
              </p>
              <b className="block text-base">{peligro.peligro}</b>
              <p className="text-sm text-slate-600">Riesgo: {peligro.riesgo}</p>
              <RiesgoInicialYResidual
                banda_inicial={peligro.banda_inicial}
                ranking_inicial={peligro.ranking_inicial}
                banda_residual={peligro.banda_residual}
                ranking_residual={peligro.ranking_residual}
              />
              <p className="text-sm">
                <span className="font-semibold">Control:</span> {peligro.medidas_control}
              </p>
              <button
                type="button"
                aria-pressed={comprendidos[peligro.id] === true}
                aria-label={`Comprendo y cumpliré: ${peligro.peligro}`}
                onClick={() =>
                  setComprendidos((c) => ({ ...c, [peligro.id]: !(c[peligro.id] === true) }))
                }
                className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 text-base font-bold ${
                  comprendidos[peligro.id] === true
                    ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
                    : "border-slate-300 bg-white text-slate-700"
                }`}
              >
                {comprendidos[peligro.id] === true && <Check size={18} aria-hidden />}
                Comprendo y cumpliré
              </button>
            </div>
          </>
        )}

        {paso === "verificacion" && (
          <>
            <h2 className="flex items-center text-xl font-bold">
              {enPantalla.titulo}
              {esNuevo && (
                <span className="ml-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                  Nuevo
                </span>
              )}
            </h2>
            {indicacionDelGrupo(enPantalla.id) ? (
              <TocarLosQueAplican
                grupo={enPantalla}
                verificacion={verificacion}
                ocultos={tarea?.ocultos}
                reglas={reglas}
                onTocar={(id) => setVerificacion((v) => tocarConcepto(v, enPantalla, id))}
              />
            ) : (
              <p className="text-sm text-slate-600">{INDICACION_SI_NO}</p>
            )}
            {gruposSiNo
              .filter((g) => g.id === enPantalla.id)
              .map((g) => (
                <section key={g.id} aria-label={g.titulo} className="space-y-2">
                  <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
                    {g.conceptos.map((c) => {
                      // «Otros:» del papel: se escribe cuál es; sin texto no hay Sí/No (es opcional).
                      const escrito = c.abierto ? (otros[g.id] ?? "").trim() !== "" : true;
                      const nombre = c.abierto ? `Otros (${g.titulo})` : c.texto;
                      return (
                        <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                          {c.abierto ? (
                            <input
                              type="text"
                              aria-label={`Otros (${g.titulo}): escribe cuál`}
                              placeholder="Otros: escribe cuál (opcional)"
                              maxLength={MAX_TEXTO_OTROS}
                              className={`${campo} flex-1`}
                              value={otros[g.id] ?? ""}
                              onChange={(e) => escribirOtros(g.id, e.target.value)}
                            />
                          ) : (
                            <span className="flex-1 text-base">{c.texto}</span>
                          )}
                          {escrito && (
                            <div className="flex gap-2" role="group" aria-label={nombre}>
                              <BotonSiNo
                                aria={`${nombre}: Sí`}
                                marcado={verificacion[g.id]?.[c.id] === true}
                                onClick={() => responderVerificacion(g.id, c.id, true)}
                              >
                                Sí
                              </BotonSiNo>
                              <BotonSiNo
                                aria={`${nombre}: No`}
                                marcado={verificacion[g.id]?.[c.id] === false}
                                onClick={() => responderVerificacion(g.id, c.id, false)}
                              >
                                No
                              </BotonSiNo>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
          </>
        )}

        {paso === "revisar" && tarea && (
          <>
            <h2 className="text-xl font-bold">Revisa y envía</h2>
            <div className="rounded-xl border border-slate-200 p-4">
              <b className="block">{tarea.proceso_actividad}</b>
              <span className="text-sm text-slate-600">
                {datos.lugar.trim()} ·{" "}
                {datos.clasificacion ? NOMBRE_DE_CLASIFICACION[datos.clasificacion] : ""}
                {datos.requierePetar ? " · requiere PETAR" : ""}
              </span>
              <p className="mt-2 text-sm text-emerald-700">
                {tarea.items.length}{" "}
                {tarea.items.length === 1 ? "peligro comprendido" : "peligros comprendidos"}
              </p>
              {esConductor && datos.equipos.trim() && (
                <p className="text-sm text-slate-600">Unidad: {datos.equipos.trim()}</p>
              )}
              <ResumenDeVerificaciones
                verificacion={verificacion}
                requierePetar={datos.requierePetar}
                otros={otros}
              />
            </div>
            <p className="text-sm text-slate-600">
              Al enviar declaras que comprendes los peligros y las medidas de control, y que eres
              responsable de cumplirlas. Después firmas.
            </p>
          </>
        )}

        {paso === "enviado" && enviado && (
          <>
            <h2 className="text-xl font-bold">
              {enviado.enCola ? "Guardado en tu teléfono" : "IPERC enviado"}
            </h2>
            {enviado.enCola ? (
              <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                Sin señal: el IPERC se envía solo cuando vuelva la red.
                {puedeFirmar && " La firma se hace después, desde «Mis IPERC»."}
              </p>
            ) : (
              !aviso && (
                <p className="rounded-xl border-l-4 border-emerald-500 bg-emerald-50 p-3 text-sm text-emerald-900">
                  {esLider(usuario?.rol) ? "SSOMA" : "Tu líder"} lo aprueba cuando lo firmes.
                </p>
              )
            )}
            {aviso && <CartelDeSalida aviso={aviso} />}
            {!enviado.enCola && enviado.id !== null && puedeFirmar && (
              <div className="space-y-2">
                <p className={etiqueta}>Firma del IPERC</p>
                <FirmaDigital
                  registroTipo="iperc"
                  registroId={String(enviado.id)}
                  onFirmado={() => setFirmadaEn(new Date().toISOString())}
                />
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
        {paso === "ultima" && ultimo && (
          <>
            <button
              type="button"
              onClick={() => usarUltimo(ultimo, false)}
              className="min-h-[52px] flex-1 rounded-2xl border-2 border-slate-300 bg-white text-base font-bold text-slate-800"
            >
              Hay un cambio
            </button>
            <button type="button" onClick={() => usarUltimo(ultimo, true)} className={boton}>
              Todo igual
            </button>
          </>
        )}
        {(paso === "tarea" ||
          paso === "datos" ||
          paso === "peligros" ||
          paso === "verificacion") && (
          <button type="button" onClick={adelante} className={boton}>
            Siguiente
          </button>
        )}
        {paso === "revisar" && (
          <button
            type="button"
            onClick={() => void enviar()}
            disabled={guardando}
            className={boton}
          >
            {guardando ? "Enviando…" : "Enviar IPERC"}
          </button>
        )}
        {paso === "enviado" && (
          <button type="button" onClick={onTerminado} className={boton}>
            Terminar
          </button>
        )}
      </footer>
    </div>
  );
}

function BotonDeOpcion({
  marcado,
  onClick,
  children,
}: {
  marcado: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={marcado}
      onClick={onClick}
      className={`min-h-[52px] rounded-xl border-2 px-2 text-base font-bold ${
        marcado
          ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
          : "border-slate-300 bg-white text-slate-700"
      }`}
    >
      {children}
    </button>
  );
}

function BotonSiNo({
  aria,
  marcado,
  onClick,
  children,
}: {
  aria: string;
  marcado: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={aria}
      aria-pressed={marcado}
      onClick={onClick}
      className={`min-h-[44px] min-w-[56px] rounded-xl border-2 text-base font-bold ${
        marcado
          ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
          : "border-slate-300 bg-white text-slate-700"
      }`}
    >
      {children}
    </button>
  );
}

function CampoOpcional({
  id,
  titulo,
  valor,
  max,
  onChange,
}: {
  id: string;
  titulo: string;
  valor: string;
  max: number;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={etiqueta}>
        {titulo}
      </label>
      <input
        id={id}
        type="text"
        maxLength={max}
        className={campo}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
