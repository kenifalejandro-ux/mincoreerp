// client/src/components/jornada/ChecklistPorPasos.tsx
//
// El checklist pre-uso del celular del conductor y del líder de mina, por pasos (maqueta
// maqueta_mobile_perfil_conductor_minero): 1. datos, 2. preguntas, 3. revisar y enviar, 4. enviado.
//
// Manda lo mismo que el formulario de la oficina (NuevoChecklist): el mismo POST, el mismo `cliente_uuid` fijado al
// abrir (un doble toque no crea dos), la misma cola sin señal y las mismas fotos. Lo que cambia es cómo se llena.
// Regla de esta versión: la foto es obligatoria en las preguntas críticas que fallan y opcional en las demás. La
// firma del checklist (huella o dibujada) va en una entrega aparte.
import { ArrowLeft, Camera, X } from "lucide-react";
import { useState } from "react";

import AvisoDeUnidad from "./AvisoDeUnidad";
import { anotarChecklist } from "./enElTelefono";
import {
  consecuenciaDeEnviar,
  criticasSinFoto,
  criticasSinResponder,
  resumenDeFallas,
  respuestaDe,
  turnoSegunLaHora,
  type RespuestasPorPregunta,
} from "./pasosDelChecklist";
import { motivoParaEnviar, type UnidadAsignada } from "./unidadAsignada";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo, tieneUnidades } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import {
  areaDeLaUnidad,
  formatoParaArea,
  formatosParaLlenar,
  hayFormatosPorArea,
  type AreasDeChecklist,
  type Plantilla,
  type PlantillaConItems,
} from "../checklists/formatos";
import { enviarFotosDeFalla, fotosParaEnviar } from "../checklists/fotosDeFalla";
import type { UnidadParaChecklist } from "../checklists/NuevoChecklist";
import {
  avisoDelRegistro,
  avisoSinSenal,
  leerLectura,
  respuestasParaEnviar,
  type Respuesta,
} from "../checklists/registro";
import { comprimirImagen } from "../combustible/comprimirImagen";
import { opcionesDeUnidad } from "../comunes/opcionesDeUnidad";
import { SelectorBuscable } from "../comunes/SelectorBuscable";
import FirmaDigital from "../firmas/FirmaDigital";
import { descargarChecklistPdf } from "../mantenimiento/mantenimientoApi";

type Paso = "datos" | "preguntas" | "revisar" | "enviado";
const ORDEN: Paso[] = ["datos", "preguntas", "revisar", "enviado"];
// Las preguntas van por partes, para que entren en la pantalla del celular sin una lista larga.
const PREGUNTAS_POR_PANTALLA = 4;

const COLOR = {
  g: "border-emerald-500 bg-emerald-50 text-emerald-900",
  a: "border-amber-400 bg-amber-50 text-amber-900",
  r: "border-red-500 bg-red-50 text-red-900",
} as const;

const campo =
  "w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base outline-none focus:ring-2 focus:ring-slate-900";
const etiqueta = "text-xs font-bold uppercase text-slate-500";

export default function ChecklistPorPasos({
  plantillas,
  equipos,
  areas,
  equipoIdInicial,
  asignada,
  onCerrar,
  onRegistrado,
}: {
  plantillas: Plantilla[];
  equipos: UnidadParaChecklist[];
  /** Las áreas y el área de cada unidad: con formatos ligados a un área, el formato sale del área de la unidad. */
  areas: AreasDeChecklist;
  /** La unidad con la que abre: la que eligió en la fatiga o, si no, la asignada. Si no está en la lista, queda vacía. */
  equipoIdInicial: number | null;
  /** La unidad asignada a quien llena (null = no tiene): contra ella se avisa si elige otra. */
  asignada: UnidadAsignada | null;
  onCerrar: () => void;
  /** Se envió (o quedó guardado sin señal): «Mi jornada» vuelve a leer su estado. */
  onRegistrado: () => void;
}) {
  const { usuario } = useAuth();
  const conUnidades = tieneUnidades(usuario);
  const formatos = formatosParaLlenar(plantillas);

  const [paso, setPaso] = useState<Paso>("datos");
  const [bloque, setBloque] = useState(0);
  const [equipoId, setEquipoId] = useState(
    equipoIdInicial !== null && equipos.some((e) => e.id === equipoIdInicial)
      ? String(equipoIdInicial)
      : ""
  );
  const [activoTexto, setActivoTexto] = useState("");
  const [motivoUnidad, setMotivoUnidad] = useState("");
  // La lista puede cambiar en vivo (#833): solo vale el elegido que sigue en ella. Con uno solo, ese.
  const [formatoTocado, setPlantillaId] = useState("");
  const plantillaId = formatos.some((f) => String(f.id) === formatoTocado)
    ? formatoTocado
    : formatos.length === 1
      ? String(formatos[0].id)
      : "";
  // El área que se eligió a mano porque la unidad no tiene una (#770).
  const [areaManual, setAreaManual] = useState("");
  const porArea = conUnidades && hayFormatosPorArea(plantillas, areas);
  const areaDeUnidad = porArea && equipoId ? areaDeLaUnidad(areas, Number(equipoId)) : null;
  const areaEfectiva = areaDeUnidad ?? (areaManual ? Number(areaManual) : null);
  // El formato del área manda: se ve, no se elige. Si el área no tiene formato, se elige a mano.
  const formatoDelArea = porArea && equipoId ? formatoParaArea(plantillas, areaEfectiva) : null;
  const plantillaElegida = formatoDelArea ? String(formatoDelArea.id) : plantillaId;
  const [turno, setTurno] = useState<"A" | "B">(turnoSegunLaHora());
  const [lectura, setLectura] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [plantilla, setPlantilla] = useState<PlantillaConItems | null>(null);
  // Desde cuándo rige la asignación con la que empezó: si cambia mientras llena, su checklist se acepta igual (#833).
  const [perfilesVistosEn, setPerfilesVistosEn] = useState<string | null>(null);
  const [respuestas, setRespuestas] = useState<RespuestasPorPregunta>({});
  const [fotos, setFotos] = useState<Record<number, File>>({});
  const [problema, setProblema] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [bajando, setBajando] = useState(false);
  const [enviado, setEnviado] = useState<{
    /** El id del checklist, si quedó registrado con señal: solo entonces se puede firmar aquí. */
    id: number | null;
    enCola: boolean;
    texto: string;
  } | null>(null);
  const puedeFirmar = tieneModulo(usuario, "firmas");
  // Se fija al ABRIR, no al enviar: un doble toque manda el mismo código y el servidor no duplica.
  const [clienteUuid] = useState(() => crypto.randomUUID());

  const preguntas = plantilla?.items ?? [];
  const fallas = resumenDeFallas(preguntas, respuestas);
  const consecuencia = consecuenciaDeEnviar(fallas);

  const irADatos = () => setPaso("datos");

  const salirDeDatos = async () => {
    setProblema(null);
    if (!equipoId && !activoTexto.trim()) {
      setProblema(
        conUnidades ? "Elige la unidad o escribe el activo o lugar." : "Escribe el activo o lugar."
      );
      return;
    }
    const l = equipoId ? leerLectura(lectura) : {};
    if (l.problema) {
      setProblema(l.problema);
      return;
    }
    if (porArea && equipoId && areaEfectiva === null) {
      setProblema("Elige el área de la unidad.");
      return;
    }
    if (!plantillaElegida) {
      setProblema("Elige el formato.");
      return;
    }
    setPerfilesVistosEn(
      formatos.find((f) => String(f.id) === plantillaElegida)?.perfiles_en ?? null
    );
    if (plantilla && String(plantilla.id) === plantillaElegida) {
      setBloque(0);
      setPaso("preguntas");
      return;
    }
    setCargando(true);
    try {
      const res = await apiFetch(`/api/erp/checklists/plantillas/${plantillaElegida}`);
      const p = (await res.json()) as PlantillaConItems;
      setPlantilla(p);
      setRespuestas({});
      setFotos({});
      setBloque(0);
      setPaso("preguntas");
    } catch {
      // Sin señal y sin este formato en el caché del teléfono: no hay preguntas que mostrar.
      setProblema(
        "No se pudo cargar el formato sin conexión. Ábrelo una vez con señal para poder usarlo en campo."
      );
    } finally {
      setCargando(false);
    }
  };

  const marcar = (id: number, estado: Respuesta) =>
    setRespuestas((r) => ({ ...r, [id]: { estado, observacion: r[id]?.observacion ?? "" } }));

  const bloques = Math.max(1, Math.ceil(preguntas.length / PREGUNTAS_POR_PANTALLA));
  const desde = bloque * PREGUNTAS_POR_PANTALLA;
  const enPantalla = preguntas.slice(desde, desde + PREGUNTAS_POR_PANTALLA);
  // Lo obligatorio se exige en cada pantalla: no se pasa a la siguiente con una crítica sin responder o sin su foto.
  const faltanRespuestas = criticasSinResponder(enPantalla, respuestas);
  const faltanFotos = criticasSinFoto(enPantalla, respuestas, fotos);

  const bajarPdf = async (id: number) => {
    setBajando(true);
    setProblema(null);
    try {
      await descargarChecklistPdf(id);
    } catch {
      setProblema("No se pudo descargar el PDF. Inténtalo otra vez.");
    } finally {
      setBajando(false);
    }
  };

  const enviar = async () => {
    if (guardando || !plantilla) return;
    const l = equipoId ? leerLectura(lectura) : {};
    const resp = respuestasParaEnviar(plantilla.items, respuestas);
    const fotosAEnviar = fotosParaEnviar(plantilla.items, respuestas, fotos);
    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/checklists", {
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
          // El que se respondió: la lista puede haber cambiado mientras llenaba.
          plantilla_id: plantilla.id,
          perfiles_vistos_en: perfilesVistosEn,
          area_id: areaDeUnidad === null && areaEfectiva !== null ? areaEfectiva : undefined,
          plantilla_version: plantilla.version,
          turno,
          observaciones_generales: observaciones.trim() || undefined,
          lectura:
            l.valor === undefined
              ? undefined
              : { valor: l.valor, leido_en: new Date().toISOString() },
          items: resp.items,
        }),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        setProblema(error.message || "No se pudo enviar el checklist.");
        return;
      }
      // 202 = no había red y quedó en la cola del teléfono (ver apiFetch): sus fotos entran detrás.
      if (res.status === 202) {
        // «Mi jornada» y el IPERC lo leen mientras siga por enviar (ver enElTelefono.ts).
        anotarChecklist(usuario?.id ?? "", clienteUuid, {
          resultado: resp.fallaCritica ? "no_apta" : resp.fallaMenor ? "observado" : "bien",
          placa: equipos.find((e) => String(e.id) === equipoId)?.placa_codigo ?? null,
          creadoEn: Date.now(),
        });
        const perdidas = await enviarFotosDeFalla(clienteUuid, fotosAEnviar, true);
        setEnviado({
          id: null,
          enCola: true,
          texto:
            avisoSinSenal(resp.fallaCritica, resp.fallaMenor) +
            (perdidas.length > 0 ? ` No se pudo guardar la foto de: ${perdidas.join(", ")}.` : ""),
        });
      } else {
        const registrado = await res.json().catch(() => ({}));
        const rechazadas = await enviarFotosDeFalla(clienteUuid, fotosAEnviar, false);
        setEnviado({
          id: typeof registrado.id === "number" ? registrado.id : null,
          enCola: false,
          texto:
            (avisoDelRegistro(registrado) ?? "Checklist registrado.") +
            (rechazadas.length > 0 ? ` No se subió la foto de: ${rechazadas.join(", ")}.` : ""),
        });
      }
      setPaso("enviado");
    } finally {
      // En finally: si apiFetch tira sin red y sin cola, el botón no se queda trabado.
      setGuardando(false);
    }
  };

  // La barra de avance: cada tanda de preguntas es una pantalla.
  const indice = ORDEN.indexOf(paso);
  const progreso = indice === 0 ? 0 : indice === 1 ? 1 + bloque : indice + bloques - 1;
  const atras = () => {
    setProblema(null);
    if (paso === "preguntas" && bloque > 0) setBloque(bloque - 1);
    else if (paso === "preguntas") irADatos();
    else if (paso === "revisar") setPaso("preguntas");
  };

  return (
    <div
      role="dialog"
      aria-label="Checklist pre-uso"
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
        <b className="flex-1 text-base">Checklist pre-uso</b>
        <button
          type="button"
          onClick={paso === "enviado" ? onRegistrado : onCerrar}
          aria-label="Cerrar"
          className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200"
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="flex gap-1 px-4 pt-3" aria-hidden>
        {Array.from({ length: ORDEN.length + bloques - 1 }, (_, i) => (
          <i
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i <= progreso ? "bg-[#BADC1E]" : "bg-slate-200"}`}
          />
        ))}
      </div>

      {/* La clave hace que cada pantalla empiece arriba. */}
      <div key={`${paso}-${bloque}`} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {paso === "datos" && (
          <>
            <h2 className="text-xl font-bold">Datos de la inspección</h2>
            {conUnidades && (
              <div className="space-y-1">
                <label htmlFor="jornada-unidad" className={etiqueta}>
                  Unidad
                </label>
                <SelectorBuscable
                  id="jornada-unidad"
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
                <label htmlFor="jornada-activo" className={etiqueta}>
                  {conUnidades ? "Activo o lugar (si no es una unidad)" : "Activo o lugar"}
                </label>
                <input
                  id="jornada-activo"
                  type="text"
                  maxLength={150}
                  placeholder="Ej. Horno 4, Andamio torre 3"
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
            {porArea && equipoId && (
              <div className="space-y-1">
                <span className={etiqueta}>Área de la unidad</span>
                {areaDeUnidad !== null ? (
                  <p className="text-base font-semibold text-slate-900">
                    {areas.areas.find((a) => a.id === areaDeUnidad)?.nombre}
                  </p>
                ) : (
                  <>
                    <select
                      id="jornada-area"
                      aria-label="Área de la unidad"
                      className={campo}
                      value={areaManual}
                      onChange={(e) => setAreaManual(e.target.value)}
                    >
                      <option value="">Elige el área</option>
                      {areas.areas.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.nombre}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-slate-500">
                      Esta unidad no tiene área: elígela para saber qué formato llenar. Se avisa a
                      oficina para que se la asigne.
                    </p>
                  </>
                )}
              </div>
            )}
            <div className="space-y-1">
              <label htmlFor="jornada-formato" className={etiqueta}>
                Formato
              </label>
              {formatoDelArea ? (
                <p id="jornada-formato" className="text-base font-semibold text-slate-900">
                  {formatoDelArea.nombre}
                </p>
              ) : (
                <>
                  <select
                    id="jornada-formato"
                    className={campo}
                    value={plantillaId}
                    onChange={(e) => setPlantillaId(e.target.value)}
                  >
                    <option value="">Elige el formato</option>
                    {formatos.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nombre}
                      </option>
                    ))}
                  </select>
                  {porArea && equipoId && areaEfectiva !== null && (
                    <p className="text-xs text-slate-500">
                      No hay un formato para esta área: elige uno.
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="space-y-1">
              <span className={etiqueta}>Turno</span>
              <div className="grid grid-cols-2 gap-3">
                {(["A", "B"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={turno === t}
                    onClick={() => setTurno(t)}
                    className={`min-h-[48px] rounded-xl border-2 font-bold ${
                      turno === t
                        ? "border-[#BADC1E] bg-[#BADC1E]/20"
                        : "border-slate-300 bg-white text-slate-600"
                    }`}
                  >
                    Turno {t}
                  </button>
                ))}
              </div>
            </div>
            {conUnidades && equipoId && (
              <div className="space-y-1">
                <label htmlFor="jornada-lectura" className={etiqueta}>
                  Horómetro o kilometraje (opcional)
                </label>
                <input
                  id="jornada-lectura"
                  type="text"
                  inputMode="decimal"
                  maxLength={10}
                  placeholder="Lo que marca la unidad, sin puntos de miles"
                  className={campo}
                  value={lectura}
                  onChange={(e) => setLectura(e.target.value)}
                />
              </div>
            )}
          </>
        )}

        {paso === "preguntas" && (
          <>
            <h2 className="text-xl font-bold">Preguntas</h2>
            {bloques > 1 && (
              <p className={etiqueta}>
                {desde + 1} a {desde + enPantalla.length} de {preguntas.length}
              </p>
            )}
            <ul className="space-y-2">
              {enPantalla.map((p) => {
                const r = respuestaDe(p, respuestas);
                return (
                  <li
                    key={p.id}
                    className={`space-y-2 rounded-2xl border p-2.5 ${
                      r === "malo" ? "border-red-400" : "border-slate-200"
                    }`}
                  >
                    <div>
                      <span className="text-[15px]">{p.descripcion}</span>
                      {p.critica && (
                        <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                          ♦♦♦ Crítica
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ["bien", "Bien"],
                          ["malo", "Malo"],
                          ["na", "N/A"],
                        ] as const
                      ).map(([valor, texto]) => (
                        <button
                          key={valor}
                          type="button"
                          aria-label={`${texto}: ${p.descripcion}`}
                          aria-pressed={r === valor}
                          onClick={() => marcar(p.id, valor)}
                          className={`min-h-[44px] rounded-xl border-2 font-bold ${
                            r === valor
                              ? valor === "malo"
                                ? "border-red-500 bg-red-100 text-red-800"
                                : "border-emerald-500 bg-emerald-100 text-emerald-800"
                              : "border-slate-300 bg-white text-slate-600"
                          }`}
                        >
                          {texto}
                        </button>
                      ))}
                    </div>
                    {r === "malo" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-400 px-3 text-sm font-semibold">
                          <Camera size={18} aria-hidden />
                          {fotos[p.id] ? "Cambiar la foto" : "Tomar foto de la falla"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png"
                            capture="environment"
                            className="sr-only"
                            aria-label={`Foto de la falla: ${p.descripcion}`}
                            onChange={async (e) => {
                              const archivo = e.target.files?.[0];
                              e.target.value = "";
                              if (!archivo) return;
                              const lista = await comprimirImagen(archivo);
                              setFotos((f) => ({ ...f, [p.id]: lista }));
                            }}
                          />
                        </label>
                        <span
                          className={`text-xs ${
                            fotos[p.id] || !p.critica ? "text-slate-500" : "font-bold text-red-600"
                          }`}
                        >
                          {fotos[p.id]
                            ? "Foto lista"
                            : p.critica
                              ? "La foto es obligatoria"
                              : "Opcional"}
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {(faltanRespuestas.length > 0 || faltanFotos.length > 0) && (
              <p role="status" className="text-sm text-slate-600">
                {faltanRespuestas.length > 0
                  ? `Falta responder: ${faltanRespuestas.map((p) => p.descripcion).join(", ")}.`
                  : `Falta la foto de: ${faltanFotos.map((p) => p.descripcion).join(", ")}.`}
              </p>
            )}
          </>
        )}

        {paso === "revisar" && (
          <>
            <h2 className="text-xl font-bold">Revisa y envía</h2>
            <div
              role="status"
              className={`rounded-xl border-l-4 px-4 py-3 text-sm font-semibold ${COLOR[consecuencia.color]}`}
            >
              {consecuencia.texto}
            </div>
            <div className="rounded-2xl border border-slate-200 p-3 text-sm">
              <div className="flex justify-between">
                <span>Preguntas</span>
                <b>{preguntas.length}</b>
              </div>
              <div className="flex justify-between">
                <span>Fallas</span>
                <b>{fallas.criticas.length + fallas.menores.length}</b>
              </div>
            </div>
            {[...fallas.criticas, ...fallas.menores].map((p) => (
              <div key={p.id} className="rounded-2xl border border-slate-200 p-3 text-sm">
                <span className="mr-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                  {p.critica ? "♦♦♦ Crítica" : "Falla"}
                </span>
                {p.descripcion}
                <div className="mt-1 text-xs text-slate-500">
                  {fotos[p.id] ? "Con foto" : "Sin foto"}
                </div>
              </div>
            ))}
            <div className="space-y-1">
              <label htmlFor="jornada-obs" className={etiqueta}>
                Observaciones (opcional)
              </label>
              <textarea
                id="jornada-obs"
                rows={3}
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-base outline-none focus:ring-2 focus:ring-slate-900"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
              />
            </div>
          </>
        )}

        {paso === "enviado" && enviado && (
          <>
            <h2 className="text-xl font-bold">
              {enviado.enCola ? "Guardado en tu teléfono" : "Checklist enviado"}
            </h2>
            <p role="status" className="text-base text-slate-700">
              {enviado.texto}
            </p>
            {enviado.id !== null && (
              <button
                type="button"
                disabled={bajando}
                onClick={() => void bajarPdf(enviado.id as number)}
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white text-base font-bold text-slate-800 disabled:opacity-60"
              >
                {bajando ? "Preparando…" : "Descargar resumen en PDF"}
              </button>
            )}
            {enviado.id !== null && puedeFirmar && (
              <FirmaDigital registroTipo="checklist" registroId={String(enviado.id)} />
            )}
            {enviado.enCola && puedeFirmar && (
              <p className="text-sm text-slate-500">
                La firma se hace cuando haya señal, desde «Mi jornada».
              </p>
            )}
          </>
        )}

        {problema && (
          <p
            role="alert"
            className="rounded-xl border-l-4 border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {problema}
          </p>
        )}
      </div>

      <footer className="flex gap-3 border-t border-slate-200 px-4 py-3">
        {paso === "datos" && (
          <button
            type="button"
            disabled={cargando}
            onClick={salirDeDatos}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] font-bold text-[#0A1014] disabled:opacity-40"
          >
            {cargando ? "Cargando…" : "Empezar"}
          </button>
        )}
        {paso === "preguntas" && (
          <button
            type="button"
            disabled={faltanRespuestas.length > 0 || faltanFotos.length > 0}
            onClick={() => {
              setProblema(null);
              if (bloque < bloques - 1) setBloque(bloque + 1);
              else setPaso("revisar");
            }}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] font-bold text-[#0A1014] disabled:opacity-40"
          >
            {bloque < bloques - 1 ? "Siguiente" : "Revisar"}
          </button>
        )}
        {paso === "revisar" && (
          <button
            type="button"
            disabled={guardando}
            onClick={enviar}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] font-bold text-[#0A1014] disabled:opacity-40"
          >
            {guardando ? "Enviando…" : "Enviar checklist"}
          </button>
        )}
        {paso === "enviado" && (
          <button
            type="button"
            onClick={onRegistrado}
            className="min-h-[52px] flex-1 rounded-2xl bg-[#BADC1E] font-bold text-[#0A1014]"
          >
            Terminar
          </button>
        )}
      </footer>
    </div>
  );
}
