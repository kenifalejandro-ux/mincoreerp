// client/src/components/comunes/VistaPreviaPdf.tsx
//
// La vista previa de un PDF antes de descargarlo (#771, PR 2c). Se dibuja con pdf.js y no con el visor del navegador:
// en el celular los navegadores no muestran un PDF incrustado de forma confiable (Android suele no mostrarlo y el iPhone
// enseña solo la primera hoja), y el IPERC tiene dos hojas. Aquí cada hoja se pinta en su lienzo, una debajo de otra,
// con zoom para leer el formato en la pantalla del teléfono.
//
// pdf.js pesa cientos de KB: se carga SOLO al abrir la vista previa (import dinámico), no al entrar a la app. Se usa su
// build «legacy», que corre en los celulares más viejos. La descarga usa el MISMO archivo que se está viendo: no se
// pide otra vez.
import { Download, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../services/apiClient";

interface Props {
  /** La ruta del PDF en el servidor (ej. `/api/erp/iperc/7/pdf`). */
  ruta: string;
  /** El nombre con que se descarga. */
  nombre: string;
  /** Qué es, para el título de la ventana. */
  titulo: string;
  onCerrar: () => void;
}

/** Los pasos de zoom: 1 = la hoja entera a lo ancho de la ventana. */
const ZOOMS = [1, 1.5, 2, 3, 4] as const;
/** Un lienzo no pasa de este ancho en píxeles reales (memoria del teléfono). */
const MAX_PIXELES = 4096;

type Documento = import("pdfjs-dist").PDFDocumentProxy;
type RenderTask = import("pdfjs-dist").RenderTask;

export default function VistaPreviaPdf({ ruta, nombre, titulo, onCerrar }: Props) {
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [mensaje, setMensaje] = useState("");
  const [paginas, setPaginas] = useState(0);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(1);
  const [archivo, setArchivo] = useState<Blob | null>(null);
  const [ancho, setAncho] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  const lienzos = useRef<(HTMLCanvasElement | null)[]>([]);
  const documento = useRef<Documento | null>(null);
  // La pasada de dibujo en curso: la siguiente espera a que termine (ver el efecto que dibuja).
  const pasada = useRef<Promise<void>>(Promise.resolve());

  // 1. Trae el PDF y lo abre con pdf.js.
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await apiFetch(ruta);
        if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
        const blob = await res.blob();
        if (!vivo) return;
        setArchivo(blob);
        const [pdfjs, worker] = await Promise.all([
          import("pdfjs-dist/legacy/build/pdf.mjs"),
          import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
        ]);
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const abierto = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
          .promise;
        if (!vivo) {
          void abierto.destroy();
          return;
        }
        documento.current = abierto;
        setPaginas(abierto.numPages);
        setEstado("listo");
      } catch (e) {
        if (!vivo) return;
        setMensaje(e instanceof Error ? e.message : "");
        setEstado("error");
      }
    })();
    return () => {
      vivo = false;
      void documento.current?.destroy();
      documento.current = null;
    };
  }, [ruta]);

  // 2. El ancho disponible, para ajustar la hoja a la ventana (y volver a ajustarla si gira el teléfono).
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const medir = () => setAncho(el.clientWidth);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [estado]);

  // 3. Pinta cada hoja en su lienzo, al ancho de la ventana por el zoom.
  //
  // pdf.js NO deja dibujar dos veces a la vez en el mismo lienzo (falla con «Cannot use the same canvas during multiple
  // render() operations»). Eso pasa cuando el efecto corre otra vez antes de terminar (el modo estricto de React en
  // desarrollo lo corre dos veces; el zoom o el giro del teléfono, también). Por eso cada pasada CANCELA el dibujo en
  // curso de la anterior y espera a que termine antes de empezar el suyo.
  useEffect(() => {
    const doc = documento.current;
    if (estado !== "listo" || !doc || ancho === 0) return;
    let vivo = true;
    let enCurso: RenderTask | null = null;
    const anterior = pasada.current;
    pasada.current = (async () => {
      await anterior;
      for (let n = 1; n <= doc.numPages; n++) {
        if (!vivo) return;
        const pagina = await doc.getPage(n);
        const lienzo = lienzos.current[n - 1];
        if (!vivo || !lienzo) return;
        const cssAncho = Math.max(1, ancho - 16) * zoom;
        const base = pagina.getViewport({ scale: 1 });
        const escala = Math.min(
          (cssAncho * (window.devicePixelRatio || 1)) / base.width,
          MAX_PIXELES / base.width
        );
        const vista = pagina.getViewport({ scale: escala });
        lienzo.width = Math.floor(vista.width);
        lienzo.height = Math.floor(vista.height);
        lienzo.style.width = `${cssAncho}px`;
        lienzo.style.height = `${(cssAncho * base.height) / base.width}px`;
        const contexto = lienzo.getContext("2d");
        if (!contexto) return;
        enCurso = pagina.render({ canvasContext: contexto, viewport: vista, canvas: lienzo });
        await enCurso.promise;
      }
    })().catch((e: unknown) => {
      // Cancelar a propósito (otra pasada toma el relevo) no es un error.
      if (e instanceof Error && e.name === "RenderingCancelledException") return;
      if (vivo) {
        setMensaje(
          `No se pudo dibujar la vista previa${e instanceof Error ? ` (${e.message})` : ""}.`
        );
        setEstado("error");
      }
    });
    return () => {
      vivo = false;
      enCurso?.cancel();
    };
  }, [estado, ancho, zoom, paginas]);

  const descargar = useCallback(() => {
    if (!archivo) return;
    const url = URL.createObjectURL(archivo);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    a.click();
    URL.revokeObjectURL(url);
  }, [archivo, nombre]);

  const posicion = ZOOMS.indexOf(zoom);

  return (
    <div
      role="dialog"
      aria-label={`Vista previa: ${titulo}`}
      className="fixed inset-0 z-[60] flex flex-col bg-slate-900/70 backdrop-blur-sm"
    >
      <header className="flex items-center gap-2 bg-white px-3 py-2 text-slate-900">
        <h2 className="min-w-0 flex-1 truncate text-base font-bold">{titulo}</h2>
        <button
          type="button"
          aria-label="Alejar"
          disabled={estado !== "listo" || posicion === 0}
          onClick={() => setZoom(ZOOMS[posicion - 1])}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 disabled:opacity-40"
        >
          <ZoomOut size={20} aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Acercar"
          disabled={estado !== "listo" || posicion === ZOOMS.length - 1}
          onClick={() => setZoom(ZOOMS[posicion + 1])}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 disabled:opacity-40"
        >
          <ZoomIn size={20} aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Descargar PDF"
          title="Descargar PDF"
          disabled={!archivo}
          onClick={descargar}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#BADC1E] text-[#0A1014] disabled:opacity-40"
        >
          <Download size={20} aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Cerrar la vista previa"
          onClick={onCerrar}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300"
        >
          <X size={20} aria-hidden />
        </button>
      </header>

      <div
        ref={area}
        className="min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto bg-slate-300 p-2"
      >
        {estado === "cargando" && (
          <p role="status" className="p-6 text-center text-sm text-slate-700">
            Preparando la vista previa…
          </p>
        )}
        {estado === "error" && (
          <div
            role="alert"
            className="mx-auto max-w-sm space-y-2 p-6 text-center text-sm text-slate-800"
          >
            <p className="font-bold">No se pudo mostrar la vista previa.</p>
            {mensaje && <p className="text-slate-600">{mensaje}</p>}
            {archivo && <p>Aún puedes descargar el PDF con el botón de arriba.</p>}
          </div>
        )}
        {estado === "listo" && (
          <div className="space-y-3" style={{ width: `${Math.max(1, ancho - 16) * zoom}px` }}>
            {Array.from({ length: paginas }, (_, k) => (
              <canvas
                key={k}
                ref={(el) => {
                  lienzos.current[k] = el;
                }}
                aria-label={`Hoja ${k + 1} de ${paginas}`}
                className="block bg-white shadow-md"
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
