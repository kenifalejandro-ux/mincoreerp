// client/src/components/checklists/FotosDelChecklist.tsx
//
// Las fotos de las fallas de un checklist ya registrado: la lista (dentro de otras pantallas) y su ventana.
import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { apiFetch } from "../../services/apiClient";
import MiniaturaDeFoto from "../comunes/MiniaturaDeFoto";

/** Las fotos en miniatura. Sin fotos no ocupa lugar, salvo que se pida decir que no se pudieron cargar. */
export function ListaDeFotosDeFallas({
  checklistId,
  mostrarEstado = false,
}: {
  checklistId: number;
  mostrarEstado?: boolean;
}) {
  const [fotos, setFotos] = useState<{ id: number; descripcion: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch(`/api/erp/checklists/${checklistId}/fotos`)
      .then(async (res) => {
        if (!res.ok) throw new Error("sin fotos");
        setFotos(((await res.json()) as { fotos: { id: number; descripcion: string }[] }).fotos);
        setError(null);
      })
      .catch(() => setError("No se pudieron cargar las fotos (necesitan señal)."));
  }, [checklistId]);

  if (!mostrarEstado && !fotos?.length) return null;
  return (
    <>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {!fotos && !error && <p className="text-sm text-slate-500">Cargando…</p>}
      <ul aria-label="Fotos de las fallas" className="flex flex-wrap gap-3">
        {fotos?.map((f) => (
          <li key={f.id} className="w-24">
            <MiniaturaDeFoto
              url={`/api/erp/checklists/${checklistId}/fotos/${f.id}`}
              alt={`Falla: ${f.descripcion}`}
              etiqueta={`Ver la foto de la falla ${f.descripcion}`}
              pie={`Falla: ${f.descripcion}`}
            />
            <span className="mt-1 block break-words text-[11px] text-slate-600">
              {f.descripcion}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function FotosDelChecklist({
  checklistId,
  onCerrar,
}: {
  checklistId: number;
  onCerrar: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Fotos de las fallas del checklist #${checklistId}`}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b p-5">
          <h3 className="text-lg font-bold">Fotos de las fallas</h3>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center text-slate-400 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">
          <ListaDeFotosDeFallas checklistId={checklistId} mostrarEstado />
        </div>
      </div>
    </div>
  );
}
