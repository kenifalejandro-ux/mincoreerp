// client/src/components/iperc/LineasBase.tsx
//
// «IPERC de línea base»: las tareas de la mina con sus peligros evaluados. La aprobada es la que el trabajador elige en
// su celular. Qué se le muestra de cada una se decide en «IPERC continuo · Qué se llena» (#837).
import { Check, Trash2, X } from "lucide-react";
import { useState } from "react";

import { aspectoDelArea, aspectoDelPerfil } from "./aspectoDeChips";
import CorregirTarea, { CamposDeTarea } from "./CorregirTarea";
import ElegirQuienLaHace, { BotonesDePerfil } from "./ElegirQuienLaHace";
import { botonDeFila, botonPrincipal, cabecera, caja, celda, etiqueta } from "./formatoIperc";
import { ITEM_VACIO, type ItemForm } from "./itemsDeIperc";
import ItemsEditor from "./ItemsEditor";
import {
  corregirEsNuevo,
  marcarCorregirVisto,
  marcarQuienLaHaceVisto,
  quienLaHaceEsNuevo,
} from "./novedadQuienLaHace";
import { CeldaDeChips, Chip, Estado, Nuevo, Ventana } from "./PiezasIperc";
import type { Ocultos } from "./queSeMuestra";
import { asignados } from "./quienLaHace";
import ReevaluarLineaBase from "./ReevaluarLineaBase";
import { apiFetch } from "../../services/apiClient";

export interface LineaBase {
  id: number;
  proceso_actividad: string;
  area_frente: string | null;
  estado: "borrador" | "aprobado" | "rechazado";
  creado_en: string;
  /** Trae la evaluación vieja (4×4): se evalúa con la matriz 5×5 de la mina antes de aprobarla y usarla. */
  por_reevaluar?: boolean;
  /** El conductor puede reutilizar lo de la última vez (#836). */
  usar_ultima?: boolean;
  /** Los riesgos y el EPP que no se le muestran a quien llena (#837). */
  ocultos?: Ocultos;
  /** Los perfiles que hacen la tarea (#832); vacío = todos. */
  perfiles?: string[];
}

function NuevaLineaBase({ onCerrar, onCreada }: { onCerrar: () => void; onCreada: () => void }) {
  const [form, setForm] = useState({ proceso_actividad: "", area_frente: "" });
  const [perfiles, setPerfiles] = useState<string[]>([]);
  const [items, setItems] = useState<ItemForm[]>([{ ...ITEM_VACIO }]);
  const [guardando, setGuardando] = useState(false);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    // No pasa por la cola sin señal: el bloqueo del botón es la única defensa contra el doble clic.
    if (guardando) return;
    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/iperc/lineas-base", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proceso_actividad: form.proceso_actividad,
          area_frente: form.area_frente || undefined,
          perfiles,
          items,
        }),
      });
      if (res.ok) onCreada();
      else alert("Error al crear la línea base.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Ventana titulo="Nueva línea base" onCerrar={onCerrar}>
      <form onSubmit={guardar} className="space-y-4">
        <CamposDeTarea datos={form} onCambio={setForm} />

        <div className="space-y-1">
          <p className={etiqueta}>Asignar a</p>
          <BotonesDePerfil perfiles={perfiles} onCambio={setPerfiles} />
        </div>

        <ItemsEditor items={items} setItems={setItems} />

        <div className="flex justify-end border-t border-slate-200 pt-4">
          <button type="submit" disabled={guardando} className={botonPrincipal}>
            {guardando ? "Creando..." : "Crear línea base"}
          </button>
        </div>
      </form>
    </Ventana>
  );
}

export default function LineasBase({
  lineasBase,
  puedeArmar,
  puedeCorregir,
  puedeEliminar,
  onCambio,
}: {
  lineasBase: readonly LineaBase[];
  /** Crear, re-evaluar, aprobar y rechazar. */
  puedeArmar: boolean;
  /** Cambiar el nombre, el área y a quién se asigna una tarea que ya existe: SSOMA o el administrador. */
  puedeCorregir: boolean;
  puedeEliminar: boolean;
  onCambio: () => void;
}) {
  const [creando, setCreando] = useState(false);
  const [porReevaluar, setPorReevaluar] = useState<LineaBase | null>(null);
  const [eligiendoQuien, setEligiendoQuien] = useState<LineaBase | null>(null);
  const [quienEsNuevo, setQuienEsNuevo] = useState(quienLaHaceEsNuevo);
  const [corrigiendo, setCorrigiendo] = useState<LineaBase | null>(null);
  const [corregirNuevo, setCorregirNuevo] = useState(corregirEsNuevo);

  const cambiarEstado = async (id: number, estado: "aprobado" | "rechazado") => {
    const res = await apiFetch(`/api/erp/iperc/lineas-base/${id}/estado`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ estado }),
    });
    if (res.ok) onCambio();
    else alert("No tienes permiso para cambiar el estado (solo admin).");
  };

  const eliminar = async (id: number) => {
    if (!window.confirm("¿Eliminar esta línea base?")) return;
    const res = await apiFetch(`/api/erp/iperc/lineas-base/${id}`, { method: "DELETE" });
    if (res.ok) onCambio();
    else alert("No se pudo eliminar (solo admin).");
  };

  return (
    <section className={caja} aria-label="Líneas base">
      {puedeArmar && (
        <div className="flex justify-end border-b border-slate-200 p-4">
          <button type="button" onClick={() => setCreando(true)} className={botonPrincipal}>
            + Nueva línea base
          </button>
        </div>
      )}
      {lineasBase.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">Todavía no hay ninguna línea base.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-max border-collapse lg:min-w-0">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className={cabecera}>Proceso/actividad</th>
                <th className={cabecera}>
                  Área/frente
                  {puedeCorregir && corregirNuevo && (
                    <span className="ml-2 normal-case tracking-normal">
                      <Nuevo />
                    </span>
                  )}
                </th>
                <th className={cabecera}>
                  Asignado a
                  {quienEsNuevo && (
                    <span className="ml-2 normal-case tracking-normal">
                      <Nuevo />
                    </span>
                  )}
                </th>
                <th className={cabecera}>Estado</th>
                <th className={cabecera}>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {lineasBase.map((lb) => (
                <tr key={lb.id} className="hover:bg-slate-50">
                  <td
                    className={`${celda} max-w-md whitespace-normal break-words font-semibold text-slate-900`}
                  >
                    {lb.proceso_actividad}
                  </td>
                  <td className={`${celda} max-w-xs whitespace-normal`}>
                    <CeldaDeChips
                      etiqueta={`Corregir: ${lb.proceso_actividad}`}
                      onEditar={
                        puedeCorregir
                          ? () => {
                              marcarCorregirVisto();
                              setCorregirNuevo(corregirEsNuevo());
                              setCorrigiendo(lb);
                            }
                          : undefined
                      }
                    >
                      <Chip aspecto={aspectoDelArea(lb.area_frente)}>
                        {lb.area_frente || "Sin área"}
                      </Chip>
                    </CeldaDeChips>
                  </td>
                  <td className={`${celda} max-w-sm whitespace-normal`}>
                    <CeldaDeChips
                      etiqueta={`Asignar: ${lb.proceso_actividad}`}
                      onEditar={
                        puedeCorregir
                          ? () => {
                              marcarQuienLaHaceVisto();
                              setQuienEsNuevo(quienLaHaceEsNuevo());
                              setEligiendoQuien(lb);
                            }
                          : undefined
                      }
                    >
                      {asignados(lb.perfiles).map((p) => (
                        <Chip key={p.id} aspecto={aspectoDelPerfil(p.id)}>
                          {p.texto}
                        </Chip>
                      ))}
                    </CeldaDeChips>
                  </td>
                  <td className={celda}>
                    <Estado estado={lb.estado} />
                    {lb.por_reevaluar && (
                      <span
                        className="ml-2 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800"
                        title="Se evaluó con la matriz anterior (4×4). Hay que evaluarla con la 5×5 de la mina antes de usarla."
                      >
                        Por re-evaluar
                      </span>
                    )}
                  </td>
                  <td className={celda}>
                    <div className="flex justify-end gap-2">
                      {puedeArmar && lb.por_reevaluar && (
                        <button
                          type="button"
                          onClick={() => setPorReevaluar(lb)}
                          title="Evaluar con la matriz 5×5"
                          className={`${botonDeFila} border-amber-300 text-amber-800 hover:bg-amber-50`}
                        >
                          Re-evaluar
                        </button>
                      )}
                      {puedeArmar && lb.estado === "borrador" && !lb.por_reevaluar && (
                        <>
                          <button
                            type="button"
                            onClick={() => cambiarEstado(lb.id, "aprobado")}
                            className={`${botonDeFila} border-emerald-300 text-emerald-700 hover:bg-emerald-50`}
                          >
                            <Check size={14} aria-hidden />
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => cambiarEstado(lb.id, "rechazado")}
                            className={`${botonDeFila} border-red-300 text-red-700 hover:bg-red-50`}
                          >
                            <X size={14} aria-hidden />
                            Rechazar
                          </button>
                        </>
                      )}
                      {puedeEliminar && (
                        <button
                          type="button"
                          onClick={() => eliminar(lb.id)}
                          title="Eliminar"
                          className={`${botonDeFila} border-transparent text-slate-500 hover:bg-red-50 hover:text-red-700`}
                        >
                          <Trash2 size={16} aria-hidden />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creando && (
        <NuevaLineaBase
          onCerrar={() => setCreando(false)}
          onCreada={() => {
            setCreando(false);
            onCambio();
          }}
        />
      )}
      {corrigiendo && (
        <CorregirTarea
          lineaBaseId={corrigiendo.id}
          actuales={{
            proceso_actividad: corrigiendo.proceso_actividad,
            area_frente: corrigiendo.area_frente ?? "",
          }}
          onCerrar={() => setCorrigiendo(null)}
          onGuardado={() => {
            setCorrigiendo(null);
            onCambio();
          }}
        />
      )}
      {eligiendoQuien && (
        <ElegirQuienLaHace
          ruta={`/api/erp/iperc/lineas-base/${eligiendoQuien.id}/quien-la-hace`}
          nombre={eligiendoQuien.proceso_actividad}
          actuales={eligiendoQuien.perfiles ?? []}
          onCerrar={() => setEligiendoQuien(null)}
          onGuardado={() => {
            setEligiendoQuien(null);
            onCambio();
          }}
        />
      )}
      {porReevaluar && (
        <ReevaluarLineaBase
          linea={porReevaluar}
          onCerrar={() => setPorReevaluar(null)}
          onGuardada={() => {
            setPorReevaluar(null);
            onCambio();
          }}
        />
      )}
    </section>
  );
}
