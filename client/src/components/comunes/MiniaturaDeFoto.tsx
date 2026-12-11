// client/src/components/comunes/MiniaturaDeFoto.tsx
//
// Una foto guardada en el servidor: se pide con la sesión, se muestra en miniatura y se abre en grande. La usan las
// fotos de la orden y las de las fallas de un checklist.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { apiFetch } from "../../services/apiClient";

/** Como texto `data:`: la política de contenido del ERP no permite direcciones `blob:` en imágenes. */
const comoDataUrl = (blob: Blob) =>
  new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result));
    lector.onerror = () => rechazar(new Error("No se pudo leer la foto."));
    lector.readAsDataURL(blob);
  });

export default function MiniaturaDeFoto({
  url,
  alt,
  etiqueta,
  pie,
}: {
  url: string;
  alt: string;
  /** Nombre del botón que la abre. */
  etiqueta: string;
  pie?: string;
}) {
  const [imagen, setImagen] = useState<string | null>(null);
  const [fallo, setFallo] = useState(false);
  const [grande, setGrande] = useState(false);

  useEffect(() => {
    let vigente = true;
    apiFetch(url)
      .then((res) => {
        if (!res.ok) throw new Error("sin foto");
        return res.blob();
      })
      .then(comoDataUrl)
      .then((datos) => {
        if (!vigente) return;
        setImagen(datos);
        setFallo(false);
      })
      .catch(() => {
        if (vigente) setFallo(true);
      });
    return () => {
      vigente = false;
    };
  }, [url]);

  useEffect(() => {
    if (!grande) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setGrande(false);
    };
    // En captura: cierra la foto antes que el panel de atrás.
    document.addEventListener("keydown", alTeclear, true);
    return () => document.removeEventListener("keydown", alTeclear, true);
  }, [grande]);

  return (
    <>
      <button
        type="button"
        onClick={() => setGrande(true)}
        disabled={!imagen}
        aria-label={etiqueta}
        className="block h-24 w-24 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 text-[11px] text-slate-500"
      >
        {imagen ? (
          <img src={imagen} alt={alt} className="h-full w-full object-cover" />
        ) : fallo ? (
          "Sin señal"
        ) : (
          "Cargando…"
        )}
      </button>
      {grande &&
        imagen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Foto en grande"
            className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-black/90 p-3"
          >
            <img
              src={imagen}
              alt={`${alt} en grande`}
              className="max-h-[80vh] max-w-full object-contain"
            />
            {pie && <p className="text-center text-sm text-white">{pie}</p>}
            <button
              type="button"
              autoFocus
              onClick={() => setGrande(false)}
              className="min-h-[44px] rounded-lg bg-white px-6 text-sm font-bold text-slate-900"
            >
              Cerrar
            </button>
          </div>,
          document.body
        )}
    </>
  );
}
