// client/src/components/iperc/CorregirTarea.tsx
//
// Corregir el nombre y el área de una tarea (#832): SSOMA o el administrador. No toca sus peligros, así que sigue
// aprobada, y los IPERC ya llenados conservan el nombre y el área que tenían.
import { useEffect, useState } from "react";

import { botonPrincipal, botonSecundario, campo, etiqueta } from "./formatoIperc";
import { Ventana } from "./PiezasIperc";
import { apiFetch } from "../../services/apiClient";

export interface DatosDeTarea {
  proceso_actividad: string;
  area_frente: string;
}

interface Areas {
  con_mantenimiento: boolean;
  areas: string[];
}
const SIN_LISTA: Areas = { con_mantenimiento: false, areas: [] };

/** Las áreas creadas en Mantenimiento. null = todavía no llegan; si no se pueden leer, el área se escribe a mano. */
function useAreas(): Areas | null {
  const [areas, setAreas] = useState<Areas | null>(null);
  useEffect(() => {
    let vigente = true;
    void (async () => {
      let leidas = SIN_LISTA;
      try {
        const res = await apiFetch("/api/erp/iperc/areas");
        if (res.ok) leidas = await res.json();
      } catch {
        // Sin la lista se escribe a mano.
      }
      if (vigente) setAreas(leidas);
    })();
    return () => {
      vigente = false;
    };
  }, []);
  return areas;
}

/** Los dos campos, iguales al crear y al corregir. El área se elige de las de Mantenimiento (#832). */
export function CamposDeTarea({
  datos,
  onCambio,
}: {
  datos: DatosDeTarea;
  onCambio: (datos: DatosDeTarea) => void;
}) {
  const lista = useAreas();
  const area = datos.area_frente;
  const ponerArea = (area_frente: string) => onCambio({ ...datos, area_frente });
  return (
    <>
      <div className="space-y-1">
        <label htmlFor="lineabase-proceso-actividad" className={etiqueta}>
          Proceso/actividad
        </label>
        <input
          id="lineabase-proceso-actividad"
          type="text"
          required
          maxLength={200}
          className={campo}
          value={datos.proceso_actividad}
          onChange={(e) => onCambio({ ...datos, proceso_actividad: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="lineabase-area-frente" className={etiqueta}>
          Área/frente (opcional)
        </label>
        {lista && lista.areas.length > 0 ? (
          <select
            id="lineabase-area-frente"
            className={campo}
            value={area}
            onChange={(e) => ponerArea(e.target.value)}
          >
            <option value="">Sin área</option>
            {area !== "" && !lista.areas.includes(area) && (
              <option value={area}>{area} (no está en la lista)</option>
            )}
            {lista.areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        ) : (
          <input
            id="lineabase-area-frente"
            type="text"
            maxLength={200}
            disabled={lista === null}
            className={campo}
            value={area}
            onChange={(e) => ponerArea(e.target.value)}
          />
        )}
        {lista?.con_mantenimiento && (
          <p className="text-xs text-slate-600">
            Las áreas se crean en «Gestión de mantenimiento · Configuración · Áreas».
          </p>
        )}
      </div>
    </>
  );
}

export default function CorregirTarea({
  lineaBaseId,
  actuales,
  onCerrar,
  onGuardado,
}: {
  lineaBaseId: number;
  actuales: DatosDeTarea;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [datos, setDatos] = useState(actuales);
  const [problema, setProblema] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setProblema(null);
    setGuardando(true);
    try {
      const res = await apiFetch(`/api/erp/iperc/lineas-base/${lineaBaseId}/datos`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datos),
      });
      if (res.ok) return onGuardado();
      const cuerpo = await res.json().catch(() => null);
      setProblema(cuerpo?.message ?? "No se pudo guardar. Intenta otra vez.");
    } catch {
      setProblema("No se pudo guardar. Revisa tu conexión.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Ventana titulo="Corregir tarea" onCerrar={onCerrar}>
      <form onSubmit={(e) => void guardar(e)} className="space-y-4">
        <CamposDeTarea datos={datos} onCambio={setDatos} />
        <p className="text-xs text-slate-600">
          Los IPERC que ya se llenaron conservan el nombre y el área que tenían.
        </p>
        {problema && (
          <p role="alert" className="rounded-lg border-l-4 border-red-500 bg-red-50 p-3 text-sm">
            {problema}
          </p>
        )}
        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button type="button" onClick={onCerrar} className={botonSecundario}>
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando || datos.proceso_actividad.trim() === ""}
            className={botonPrincipal}
          >
            {guardando ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>
    </Ventana>
  );
}
