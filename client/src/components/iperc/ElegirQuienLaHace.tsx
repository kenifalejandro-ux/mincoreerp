// client/src/components/iperc/ElegirQuienLaHace.tsx
//
// «Asignado a» (#832): se marcan los perfiles que hacen una tarea, o que llenan un formato de checklist (#833). Los
// botones van al crear y en la ventana que se abre desde la lista. «Todos» es lo que rige mientras no se marque ninguno.
import { Check } from "lucide-react";
import { useState } from "react";

import { botonPrincipal, botonSecundario } from "./formatoIperc";
import { Ventana } from "./PiezasIperc";
import { PERFILES_DE_TAREA } from "./quienLaHace";
import { apiFetch } from "../../services/apiClient";

const NOTA_DE_TAREA =
  "Solo los perfiles asignados la ven en su celular. Hoy llenan el IPERC el conductor y el líder de mina; a los demás les servirá cuando se les active.";

export function BotonesDePerfil({
  perfiles,
  nota = NOTA_DE_TAREA,
  onCambio,
}: {
  perfiles: readonly string[];
  nota?: string;
  onCambio: (perfiles: string[]) => void;
}) {
  const boton = (texto: string, marcado: boolean, alTocar: () => void) => (
    <button
      key={texto}
      type="button"
      aria-pressed={marcado}
      onClick={alTocar}
      className={`flex min-h-[46px] items-center gap-2 rounded-lg border-2 px-3 py-1 text-left text-sm font-semibold leading-tight ${
        marcado
          ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
          : "border-slate-300 bg-white text-slate-600"
      }`}
    >
      <span className="grid w-4 shrink-0 place-items-center">
        {marcado && <Check size={16} aria-hidden />}
      </span>
      {texto}
    </button>
  );
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Asignar a" className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {boton("Todos", perfiles.length === 0, () => onCambio([]))}
        {PERFILES_DE_TAREA.map((p) => {
          const marcado = perfiles.includes(p.id);
          return boton(p.texto, marcado, () =>
            onCambio(marcado ? perfiles.filter((x) => x !== p.id) : [...perfiles, p.id])
          );
        })}
      </div>
      <p className="text-xs text-slate-600">{nota}</p>
    </div>
  );
}

export default function ElegirQuienLaHace({
  titulo = "Asignar tarea",
  ruta,
  nombre,
  nota,
  actuales,
  onCerrar,
  onGuardado,
}: {
  titulo?: string;
  /** Dónde se guarda. */
  ruta: string;
  /** La tarea o el formato que se asigna. */
  nombre: string;
  nota?: string;
  actuales: readonly string[];
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [perfiles, setPerfiles] = useState<string[]>([...actuales]);
  const [problema, setProblema] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setProblema(null);
    setGuardando(true);
    try {
      const res = await apiFetch(ruta, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ perfiles }),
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
    <Ventana titulo={titulo} onCerrar={onCerrar}>
      <div className="space-y-4">
        <p className="break-words text-sm font-semibold text-slate-900">{nombre}</p>
        <BotonesDePerfil perfiles={perfiles} nota={nota} onCambio={setPerfiles} />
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
            type="button"
            onClick={() => void guardar()}
            disabled={guardando}
            className={botonPrincipal}
          >
            {guardando ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </Ventana>
  );
}
