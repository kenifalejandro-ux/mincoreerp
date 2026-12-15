// client/src/components/ordenes_trabajo/LiberarUnidad.tsx
//
// F5: con la regla encendida, después de cerrar la orden (y de la conformidad del jefe, si también se exige) el
// líder libera la unidad con un botón; queda su nombre, fecha y hora. Hasta entonces la unidad sigue parada.
// Sin liberación pedida por la orden no muestra nada. Necesita señal.
import { useState } from "react";

import { estadoDeLiberacion, puedeLiberar, type OrdenParaLiberar } from "./liberacion";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";

const cuando = (iso: string) => new Date(iso).toLocaleString("es-PE");

export default function LiberarUnidad({
  ordenId,
  orden,
  onCambio,
}: {
  ordenId: number;
  orden: OrdenParaLiberar;
  /** La unidad quedó liberada: quien muestra la orden la vuelve a leer. */
  onCambio: () => void;
}) {
  const { usuario } = useAuth();
  const [liberando, setLiberando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const estado = estadoDeLiberacion(orden);
  if (estado.tipo === "ninguna") return null;

  const liberar = async () => {
    setLiberando(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/erp/ordenes_trabajo/${ordenId}/liberar-unidad`, {
        method: "PATCH",
      });
      const datos = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(datos.message || "No se pudo liberar la unidad.");
      onCambio();
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "Sin conexión: liberar la unidad necesita señal."
          : e instanceof Error
            ? e.message
            : "No se pudo liberar la unidad."
      );
    } finally {
      setLiberando(false);
    }
  };

  if (estado.tipo === "liberada") {
    return (
      <p
        role="status"
        className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800"
      >
        Unidad liberada{estado.por ? ` por ${estado.por}` : ""} el {cuando(estado.en)}
      </p>
    );
  }
  return (
    <section
      aria-label="Liberación de la unidad"
      className="space-y-2 rounded-lg bg-amber-50 px-3 py-2"
    >
      <p role="status" className="text-sm font-semibold text-amber-800">
        {estado.tipo === "espera_conformidad"
          ? "Pendiente de liberación: primero falta la conformidad del jefe."
          : "Pendiente de liberación del líder: la unidad sigue parada hasta que la libere."}
      </p>
      {estado.tipo === "por_liberar" && puedeLiberar(usuario) && (
        <button
          type="button"
          disabled={liberando}
          onClick={() => void liberar()}
          className="min-h-[44px] rounded-lg bg-[#BADC1E] px-4 text-sm font-bold text-[#0A1014] hover:brightness-95 disabled:opacity-50"
        >
          Liberar unidad
        </button>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
