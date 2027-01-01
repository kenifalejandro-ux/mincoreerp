import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import { useEnVivo } from "../comunes/useEnVivo";
import { EVENTOS_DE_ORDENES } from "../jornada/ordenesDeMina";
import AvisoDeFirma from "./AvisoDeFirma";
import DetalleDeOrden from "./DetalleDeOrden";
import FotosDeOrden from "./FotosDeOrden";
import LiberarUnidad from "./LiberarUnidad";
import {
  estadoVisible,
  marcarOrdenesDeMiEquipoVistas,
  ordenesDeMiEquipoSonNuevas,
  quienAtiende,
  unidadVisible,
  type OrdenDeMiEquipo,
} from "./ordenesDeMiEquipo";

export default function OrdenesDeMiEquipo() {
  const { usuario } = useAuth();
  const [ordenes, setOrdenes] = useState<OrdenDeMiEquipo[]>([]);
  const [detalle, setDetalle] = useState<number | null>(null);
  /** Sube con cada lectura: los avisos de firma se vuelven a leer. */
  const [lecturas, setLecturas] = useState(0);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);
  const [esNuevo] = useState(() => ordenesDeMiEquipoSonNuevas());

  const leer = useCallback(async () => {
    const res = await apiFetch("/api/erp/ordenes_trabajo?page=1&pageSize=50");
    const datos = await res.json();
    if (!res.ok) throw new Error(datos.message || "No se pudieron cargar las órdenes.");
    setOrdenes(Array.isArray(datos.data) ? datos.data : []);
    setError("");
    setLecturas((n) => n + 1);
  }, []);
  const cargar = useCallback(async () => {
    try {
      await leer();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las órdenes.");
    } finally {
      setCargando(false);
    }
  }, [leer]);

  useEffect(() => {
    // Patrón estándar de carga al montar: evita lectura fuera del efecto.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar]);
  // Si una de estas lecturas falla queda lo último que se leyó.
  useEnVivo(EVENTOS_DE_ORDENES, leer);
  useEffect(() => {
    marcarOrdenesDeMiEquipoVistas();
  }, []);

  const conductor = usuario?.rol === "conductor_mina";

  return (
    <main className="p-3 sm:p-6 lg:p-8">
      <div className="mb-5">
        <h1 className="text-xl font-bold text-slate-800">
          Órdenes de Trabajo
          {esNuevo && (
            <span className="ml-2 rounded-full bg-[#BADC1E] px-2 py-0.5 align-middle text-[10px] text-[#0A1014]">
              Nuevo
            </span>
          )}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {conductor ? "Las órdenes que me corresponden" : "Las órdenes de mi equipo"}
        </p>
      </div>

      {cargando && <p className="p-8 text-center text-sm text-slate-500">Cargando...</p>}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {error}
        </p>
      )}
      {!cargando && !error && ordenes.length === 0 && (
        <p className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No hay órdenes para mostrar.
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {ordenes.map((orden) => (
          <article
            key={orden.id}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                  Orden #{orden.id}
                </p>
                <h2 className="mt-1 break-words font-bold text-slate-800">{orden.titulo}</h2>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                {estadoVisible[orden.estado]}
              </span>
            </div>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-400">Unidad o activo</dt>
                <dd className="text-slate-700">{unidadVisible(orden)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Quién atiende</dt>
                <dd className="text-slate-700">{quienAtiende(orden)}</dd>
              </div>
            </dl>
            {orden.espera_motivo && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
                En espera: {orden.espera_motivo}
              </p>
            )}
            {orden.origen === "checklist" && (
              <p className="mt-2 text-xs font-bold text-red-700">Generada por checklist</p>
            )}
            {orden.origen === "checklist" && orden.estado !== "cancelada" && (
              <AvisoDeFirma ordenId={orden.id} version={lecturas} />
            )}
            <div className="mt-3 empty:hidden">
              <LiberarUnidad ordenId={orden.id} orden={orden} onCambio={cargar} />
            </div>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <FotosDeOrden ordenId={orden.id} puedeEscribir={false} estado={orden.estado} />
            </div>
            <button
              type="button"
              onClick={() => setDetalle(orden.id)}
              className="mt-3 min-h-[44px] w-full rounded-lg border border-slate-300 text-sm font-bold text-slate-700 sm:w-auto sm:px-5"
            >
              Ver detalle
            </button>
          </article>
        ))}
      </div>

      {detalle !== null && (
        <DetalleDeOrden
          id={detalle}
          puedeEscribir={false}
          onCambio={cargar}
          onCerrar={() => {
            setDetalle(null);
            void cargar();
          }}
        />
      )}
    </main>
  );
}
