// client/src/components/ordenes_trabajo/FotosDeOrden.tsx
//
// Las fotos de una orden (F8): miniaturas, «Tomar o subir foto», ver en grande y quitar. La foto se achica en el
// equipo antes de subirla. Necesita señal. Se usa en «Mi trabajo» y en los dos detalles de la orden.
import { Camera, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { apiFetch } from "../../services/apiClient";
import { comprimirImagen } from "../combustible/comprimirImagen";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

const NOVEDAD = "ot-fotos-2026-12";

interface Foto {
  id: number;
  creado_en: string;
  subido_por_nombre: string | null;
  puede_borrar: boolean;
}
interface Lista {
  maximo: number;
  abierta: boolean;
  fotos: Foto[];
}

const mensaje = (e: unknown) =>
  e instanceof TypeError
    ? "Sin conexión: las fotos necesitan señal."
    : e instanceof Error
      ? e.message
      : "Error";

async function exigirBien(res: Response) {
  if (res.ok) return res;
  const cuerpo = await res.json().catch(() => ({}));
  throw new Error(cuerpo.message || "No se pudo completar la acción.");
}

/** Como texto `data:`: la política de contenido del ERP no permite direcciones `blob:` en imágenes. */
const comoDataUrl = (blob: Blob) =>
  new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result));
    lector.onerror = () => rechazar(new Error("No se pudo leer la foto."));
    lector.readAsDataURL(blob);
  });

export default function FotosDeOrden({
  ordenId,
  puedeEscribir,
  estado,
}: {
  ordenId: number;
  puedeEscribir: boolean;
  /** Al cambiar el estado de la orden se vuelve a leer: cerrada ya no admite cambios. */
  estado: string;
}) {
  const base = `/api/erp/ordenes_trabajo/${ordenId}/fotos`;
  const [lista, setLista] = useState<Lista | null>(null);
  const [imagenes, setImagenes] = useState<Record<number, string>>({});
  const [grande, setGrande] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [esNuevo] = useState(() => novedadVigente(Date.now(), undefined, NOVEDAD));

  const cargar = useCallback(
    () =>
      apiFetch(base)
        .then(exigirBien)
        .then((res) => res.json() as Promise<Lista>)
        .then(async (l) => {
          setLista(l);
          // Si antes falló (por ejemplo sin señal), el aviso viejo ya no vale.
          setError(null);
          await Promise.all(
            l.fotos.map(async (f) => {
              const url = await apiFetch(`${base}/${f.id}`)
                .then(exigirBien)
                .then((res) => res.blob())
                .then(comoDataUrl);
              setImagenes((i) => ({ ...i, [f.id]: url }));
            })
          );
        })
        .catch((e: unknown) => setError(mensaje(e))),
    [base]
  );
  useEffect(() => {
    void estado;
    cargar();
  }, [cargar, estado]);
  useEffect(() => {
    marcarNovedadVista(Date.now(), undefined, NOVEDAD);
  }, []);

  useEffect(() => {
    if (grande === null) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setGrande(null);
    };
    // En captura: cierra la foto antes que el panel de atrás.
    document.addEventListener("keydown", alTeclear, true);
    return () => document.removeEventListener("keydown", alTeclear, true);
  }, [grande]);

  const hacer = async (accion: () => Promise<unknown>) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      await accion();
      await cargar();
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setOcupado(false);
    }
  };

  const subir = (archivo: File) =>
    hacer(async () => {
      const datos = new FormData();
      datos.append("archivo", await comprimirImagen(archivo));
      await apiFetch(base, { method: "POST", body: datos }).then(exigirBien);
    });

  const quitar = (id: number) => {
    if (!window.confirm("¿Quitar esta foto?")) return;
    hacer(() => apiFetch(`${base}/${id}`, { method: "DELETE" }).then(exigirBien));
  };

  const puedeSubir =
    puedeEscribir && !!lista?.abierta && (lista?.fotos.length ?? 0) < (lista?.maximo ?? 0);

  return (
    <section aria-label="Fotos" className="space-y-2">
      <h3 className="text-sm font-bold text-slate-800">
        Fotos{lista && lista.fotos.length > 0 ? ` · ${lista.fotos.length}` : ""}
        {esNuevo && (
          <span className="ml-2 rounded-full bg-[#BADC1E] px-1.5 py-0.5 align-middle text-[9px] font-extrabold text-[#0A1014]">
            Nuevo
          </span>
        )}
      </h3>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {lista && lista.fotos.length === 0 && !puedeSubir && (
        <p className="text-sm text-slate-500">Sin fotos.</p>
      )}
      <ul className="flex flex-wrap gap-2">
        {lista?.fotos.map((f, n) => (
          <li key={f.id} className="relative">
            <button
              type="button"
              onClick={() => setGrande(f.id)}
              aria-label={`Ver la foto ${n + 1}`}
              className="block h-24 w-24 overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
            >
              {imagenes[f.id] && (
                <img
                  src={imagenes[f.id]}
                  alt={`Foto ${n + 1} de la orden ${ordenId}`}
                  className="h-full w-full object-cover"
                />
              )}
            </button>
            {puedeEscribir && f.puede_borrar && (
              <button
                type="button"
                disabled={ocupado}
                onClick={() => quitar(f.id)}
                aria-label={`Quitar la foto ${n + 1}`}
                className="absolute right-0 top-0 grid h-8 w-8 place-items-center rounded-bl-lg rounded-tr-lg bg-slate-900/70 text-white"
              >
                <X size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {puedeSubir && (
        <label className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:w-auto">
          <Camera size={16} />
          {ocupado ? "Subiendo…" : "Tomar o subir foto"}
          <input
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            disabled={ocupado}
            onChange={(e) => {
              const archivo = e.target.files?.[0];
              e.target.value = "";
              if (archivo) subir(archivo);
            }}
          />
        </label>
      )}

      {grande !== null &&
        imagenes[grande] &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Foto de la orden"
            className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-black/90 p-3"
          >
            <img
              src={imagenes[grande]}
              alt="Foto de la orden en grande"
              className="max-h-[80vh] max-w-full object-contain"
            />
            <p className="text-xs text-white">
              {lista?.fotos.find((f) => f.id === grande)?.subido_por_nombre ?? ""}
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => setGrande(null)}
              className="min-h-[44px] rounded-lg bg-white px-6 text-sm font-bold text-slate-900"
            >
              Cerrar
            </button>
          </div>,
          document.body
        )}
    </section>
  );
}
