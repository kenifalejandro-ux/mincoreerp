// client/src/components/checklists/NuevoChecklist.tsx
//
// La ventana «Nuevo Checklist»: unidad o activo, plantilla, respuestas, fotos de las fallas y envío (también sin
// señal). La usan la pantalla de Checklists y la de Gestión de mantenimiento. Se monta al abrirla y se desmonta
// al cerrarla.
import { Camera, X } from "lucide-react";
import { useEffect, useState } from "react";

import { formatosParaLlenar, type Plantilla, type PlantillaConItems } from "./formatos";
import { enviarFotosDeFalla, fotosParaEnviar } from "./fotosDeFalla";
import {
  avisoDelRegistro,
  avisoSinSenal,
  leerLectura,
  puedeOmitirCriticas,
  respuestaInicial,
  respuestasParaEnviar,
  type Respuesta,
} from "./registro";
import { useAuth } from "../../context/AuthContext";
import { tieneUnidades } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import { comprimirImagen } from "../combustible/comprimirImagen";
import { opcionesDeUnidad } from "../comunes/opcionesDeUnidad";
import { SelectorBuscable } from "../comunes/SelectorBuscable";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

export interface UnidadParaChecklist {
  id: number;
  placa_codigo: string;
}

/** La etiqueta «Nuevo» de la foto de una falla, 24 horas desde la primera vez que se ve. */
const NOVEDAD_FOTO = "checklists-foto-falla-2026-12";

/** La etiqueta «Nuevo» de la lectura del medidor, 24 horas desde la primera vez que se abre el formulario. */
const NOVEDAD_LECTURA = "checklists-lectura-2026-11";
const lecturaEsNueva = () => novedadVigente(Date.now(), undefined, NOVEDAD_LECTURA);
const marcarLecturaVista = () => marcarNovedadVista(Date.now(), undefined, NOVEDAD_LECTURA);
/** Lo escrito en los campos de arriba, que sobrevive a cerrar la ventana sin registrar. */
export interface BorradorDeChecklist {
  equipo_id: string;
  activo_texto: string;
  plantilla_id: string;
  turno: string;
  lectura: string;
  observaciones_generales: string;
}

export default function NuevoChecklist({
  borrador,
  onBorrador,
  plantillas,
  equipos,
  onCerrar,
  onRegistrado,
}: {
  borrador?: BorradorDeChecklist | null;
  /** Al cerrar sin registrar llega lo escrito; al registrar, null. */
  onBorrador?: (borrador: BorradorDeChecklist | null) => void;
  plantillas: Plantilla[];
  equipos: UnidadParaChecklist[];
  onCerrar: () => void;
  /** El servidor lo registró: se cierra y se vuelve a leer la lista. Sin señal solo se cierra. */
  onRegistrado: () => void;
}) {
  const { usuario } = useAuth();
  const conUnidades = tieneUnidades(usuario);
  const puedeOmitir = puedeOmitirCriticas(usuario);
  const [formChecklist, setFormChecklist] = useState<BorradorDeChecklist>(
    () =>
      borrador ?? {
        equipo_id: "",
        activo_texto: "",
        plantilla_id: "",
        turno: "",
        lectura: "",
        observaciones_generales: "",
      }
  );
  const [plantillaSeleccionada, setPlantillaSeleccionada] = useState<PlantillaConItems | null>(
    null
  );
  const [estadosItems, setEstadosItems] = useState<
    Record<number, { estado: Respuesta; observacion: string }>
  >({});
  const [guardando, setGuardando] = useState(false);
  /** La foto (opcional) de cada pregunta fallada, por id de pregunta. */
  const [fotosFalla, setFotosFalla] = useState<Record<number, File>>({});
  const [fotoEsNueva] = useState(() => novedadVigente(Date.now(), undefined, NOVEDAD_FOTO));

  // El cliente_uuid se fija al ABRIR el modal, no al apretar "Registrar".
  // Generarlo en el submit hacía que un doble tap en la tablet mandara DOS
  // uuid distintos, y el servidor no tiene forma de distinguir eso de dos
  // inspecciones legítimas del mismo equipo (que es justo lo que la
  // idempotencia debe permitir) — creaba dos checklists reales. Con el uuid
  // atado a "este formulario que el operario abrió una vez", los dos envíos
  // llevan la misma clave y el servidor deduplica.
  //
  // Se regenera en cada apertura: si no, el segundo checklist legítimo del
  // turno reusaría la clave del primero y el servidor devolvería aquel en
  // silencio — se perdería un registro, que es peor que el duplicado.
  const [clienteUuid] = useState(() => crypto.randomUUID());
  useEffect(() => marcarLecturaVista(), []);

  const handleSeleccionarPlantilla = async (plantillaId: string) => {
    setFormChecklist({ ...formChecklist, plantilla_id: plantillaId });
    if (!plantillaId) {
      setPlantillaSeleccionada(null);
      return;
    }
    try {
      const res = await apiFetch(`/api/erp/checklists/plantillas/${plantillaId}`);
      const plantilla = await res.json();
      setPlantillaSeleccionada(plantilla);
      const iniciales: Record<number, { estado: Respuesta; observacion: string }> = {};
      setFotosFalla({});
      for (const item of plantilla.items) {
        iniciales[item.id] = { estado: respuestaInicial(item.critica), observacion: "" };
      }
      setEstadosItems(iniciales);
    } catch {
      // Sin señal y sin esta plantilla en el caché del service worker: no
      // se pueden mostrar los ítems, así que no hay checklist que llenar.
      // Se avisa en vez de dejar el modal a medias sin explicación.
      setPlantillaSeleccionada(null);
      alert(
        "No se pudo cargar esta plantilla sin conexión. Abrila una vez con señal para poder usarla en campo."
      );
    }
  };

  const handleCrearChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    if (!plantillaSeleccionada) return;
    // De qué es el checklist: la unidad o el texto (el servidor también lo exige).
    const activoTexto = formChecklist.activo_texto.trim();
    if (!formChecklist.equipo_id && !activoTexto) {
      alert(
        conUnidades
          ? "Elige la unidad o escribe el activo o lugar."
          : "Escribe el activo o lugar del checklist."
      );
      return;
    }

    // La lectura es de la unidad: sin una elegida no se manda.
    const lectura = formChecklist.equipo_id ? leerLectura(formChecklist.lectura) : {};
    if (lectura.problema) {
      alert(lectura.problema);
      return;
    }
    const respuestas = respuestasParaEnviar(plantillaSeleccionada.items, estadosItems);
    if (respuestas.faltan.length > 0 && !puedeOmitir) {
      alert(`Falta responder: ${respuestas.faltan.join(", ")}.`);
      return;
    }
    const { items, fallaCritica, fallaMenor } = respuestas;
    const fotos = fotosParaEnviar(plantillaSeleccionada.items, estadosItems, fotosFalla);

    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/checklists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Viene del estado (se fijó al abrir el modal), NO de un
          // crypto.randomUUID() acá adentro: eso hacía que cada submit
          // llevara una clave nueva y un doble tap creara dos checklists.
          // Ver el comentario donde se declara clienteUuid.
          cliente_uuid: clienteUuid,
          equipo_id: formChecklist.equipo_id ? Number(formChecklist.equipo_id) : undefined,
          activo_texto: activoTexto || undefined,
          plantilla_id: Number(formChecklist.plantilla_id),
          // La versión que se tuvo delante: sin señal puede no ser ya la vigente.
          plantilla_version: plantillaSeleccionada.version,
          turno: formChecklist.turno || undefined,
          observaciones_generales: formChecklist.observaciones_generales || undefined,
          // Con la hora de ahora: sin señal se envía más tarde y la lectura es de este momento.
          lectura:
            lectura.valor === undefined
              ? undefined
              : { valor: lectura.valor, leido_en: new Date().toISOString() },
          items,
        }),
      });
      if (res.ok) {
        onBorrador?.(null);
        // 202 = no había red y quedó en la cola del dispositivo (ver
        // apiFetch). No se recarga el listado: sin señal el GET también
        // falla, y el checklist todavía no existe del lado del servidor.
        if (res.status === 202) {
          const perdidas = await enviarFotosDeFalla(clienteUuid, fotos, true);
          alert(avisoSinSenal(fallaCritica, fallaMenor));
          if (perdidas.length > 0) {
            alert(`No se pudo guardar en el equipo la foto de: ${perdidas.join(", ")}.`);
          }
          onCerrar();
          return;
        }

        const registrado = await res.json().catch(() => ({}));
        const rechazadas = await enviarFotosDeFalla(clienteUuid, fotos, false);
        const aviso = avisoDelRegistro(registrado);
        if (aviso) alert(aviso);
        if (rechazadas.length > 0) {
          alert(`El checklist se registró, pero no se subió la foto de: ${rechazadas.join(", ")}.`);
        }
        onRegistrado();
      } else {
        const error = await res.json().catch(() => ({}));
        alert(error.message || "Error al crear el checklist.");
      }
    } finally {
      // En finally y no al final del try: si apiFetch tira (sin red y con
      // una ruta que no se encola), sin esto el botón quedaba trabado para
      // siempre y el operario tenía que recargar la app.
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center z-50 p-4">
      <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b flex justify-between items-center">
          <h3 className="text-xl font-bold">Nuevo Checklist</h3>
          <button
            onClick={() => {
              onBorrador?.(formChecklist);
              onCerrar();
            }}
            className="text-slate-400 hover:text-slate-900"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleCrearChecklist} className="p-6 space-y-4">
          <div className={`grid grid-cols-1 gap-4 ${conUnidades ? "sm:grid-cols-2" : ""}`}>
            {conUnidades && (
              <div className="space-y-1">
                {/* htmlFor + id, no un <label> suelto al lado: sin la
                      asociación explícita un lector de pantalla anuncia el
                      select sin nombre. Mismo patrón que LoginPage.tsx. */}
                <label
                  htmlFor="checklist-equipo"
                  className="text-xs font-bold text-slate-500 uppercase"
                >
                  Equipo (opcional)
                </label>
                <SelectorBuscable
                  id="checklist-equipo"
                  opciones={opcionesDeUnidad(equipos, "Sin unidad")}
                  valor={formChecklist.equipo_id}
                  onElegir={(v) => setFormChecklist((f) => ({ ...f, equipo_id: v }))}
                  placeholder="Sin unidad"
                  etiquetaBuscador="Buscar unidad"
                />
              </div>
            )}
            <div className="space-y-1">
              <label
                htmlFor="checklist-plantilla"
                className="text-xs font-bold text-slate-500 uppercase"
              >
                Plantilla
              </label>
              <select
                id="checklist-plantilla"
                required
                className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none bg-white focus:ring-2 focus:ring-slate-900"
                value={formChecklist.plantilla_id}
                onChange={(e) => handleSeleccionarPlantilla(e.target.value)}
              >
                <option value="">Selecciona...</option>
                {formatosParaLlenar(plantillas).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="checklist-activo"
              className="text-xs font-bold text-slate-500 uppercase"
            >
              {conUnidades ? "Activo o lugar (si no es una unidad)" : "Activo o lugar"}
            </label>
            <input
              id="checklist-activo"
              type="text"
              maxLength={150}
              placeholder="Ej. Horno 4, Andamio torre 3"
              required={!formChecklist.equipo_id}
              className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-slate-900"
              value={formChecklist.activo_texto}
              onChange={(e) => setFormChecklist({ ...formChecklist, activo_texto: e.target.value })}
            />
          </div>
          {conUnidades && formChecklist.equipo_id && (
            <div className="space-y-1">
              <label
                htmlFor="checklist-lectura"
                className="text-xs font-bold text-slate-500 uppercase"
              >
                Horómetro o kilometraje (opcional)
              </label>
              {lecturaEsNueva() && (
                <span className="ml-2 px-1.5 py-0.5 rounded-full bg-[#BADC1E] text-[#0A1014] text-[9px] font-extrabold">
                  Nuevo
                </span>
              )}
              <input
                id="checklist-lectura"
                type="text"
                inputMode="decimal"
                maxLength={10}
                placeholder="Lo que marca la unidad, sin puntos de miles"
                className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-slate-900"
                value={formChecklist.lectura}
                onChange={(e) => setFormChecklist({ ...formChecklist, lectura: e.target.value })}
              />
            </div>
          )}
          <div className="space-y-1">
            <label htmlFor="checklist-turno" className="text-xs font-bold text-slate-500 uppercase">
              Turno (opcional)
            </label>
            <input
              id="checklist-turno"
              type="text"
              className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-slate-900"
              value={formChecklist.turno}
              onChange={(e) => setFormChecklist({ ...formChecklist, turno: e.target.value })}
            />
          </div>

          {plantillaSeleccionada && (
            <div className="space-y-3 border-t pt-4">
              <span className="text-xs font-bold text-slate-500 uppercase">Ítems</span>
              {plantillaSeleccionada.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 rounded-xl p-3"
                >
                  <span className="text-sm text-slate-700">
                    {item.descripcion}
                    {item.critica && (
                      <span className="ml-2 px-1.5 py-0.5 rounded-md bg-red-50 text-red-700 text-[10px] font-bold uppercase">
                        Crítica
                      </span>
                    )}
                  </span>
                  <select
                    className="border border-slate-200 rounded-lg p-2 text-sm outline-none bg-white"
                    aria-label={`Respuesta: ${item.descripcion}`}
                    value={estadosItems[item.id]?.estado ?? respuestaInicial(item.critica)}
                    onChange={(e) =>
                      setEstadosItems({
                        ...estadosItems,
                        [item.id]: {
                          ...estadosItems[item.id],
                          estado: e.target.value as Respuesta,
                        },
                      })
                    }
                  >
                    {item.critica && <option value="">Elige...</option>}
                    <option value="bien">Bien</option>
                    <option value="malo">Malo</option>
                    <option value="na">N/A</option>
                  </select>
                  {estadosItems[item.id]?.estado === "malo" && (
                    <div className="basis-full flex flex-wrap items-center gap-2">
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700">
                        <Camera className="w-4 h-4" />
                        {fotosFalla[item.id] ? "Cambiar la foto" : "Foto de la falla"}
                        {fotoEsNueva && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#BADC1E] text-[#0A1014] text-[9px] font-extrabold">
                            Nuevo
                          </span>
                        )}
                        <input
                          type="file"
                          accept="image/jpeg,image/png"
                          className="sr-only"
                          aria-label={`Foto de la falla: ${item.descripcion}`}
                          onChange={async (e) => {
                            const archivo = e.target.files?.[0];
                            e.target.value = "";
                            if (!archivo) return;
                            marcarNovedadVista(Date.now(), undefined, NOVEDAD_FOTO);
                            const lista = await comprimirImagen(archivo);
                            setFotosFalla((f) => ({ ...f, [item.id]: lista }));
                          }}
                        />
                      </label>
                      {fotosFalla[item.id] ? (
                        <>
                          <span className="text-xs text-slate-500">Foto lista</span>
                          <button
                            type="button"
                            onClick={() =>
                              setFotosFalla(({ [item.id]: _quitada, ...resto }) => resto)
                            }
                            className="min-h-[44px] px-2 text-xs font-bold text-red-600"
                          >
                            Quitar la foto
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-slate-500">Opcional</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="checklist-observaciones"
              className="text-xs font-bold text-slate-500 uppercase"
            >
              Observaciones generales (opcional)
            </label>
            <textarea
              id="checklist-observaciones"
              className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-slate-900"
              value={formChecklist.observaciones_generales}
              onChange={(e) =>
                setFormChecklist({ ...formChecklist, observaciones_generales: e.target.value })
              }
            />
          </div>

          <button
            type="submit"
            disabled={!plantillaSeleccionada || guardando}
            className="w-full bg-slate-900 text-white font-bold py-4 rounded-2xl hover:bg-slate-800 transition-all mt-4 disabled:opacity-40"
          >
            {guardando ? "Registrando..." : "Registrar Checklist"}
          </button>
        </form>
      </div>
    </div>
  );
}
