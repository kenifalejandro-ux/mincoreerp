// client/src/components/proveedores/PanelDeDetalle.tsx
//
// El panel de detalle del ecosistema «Gestión de proveedores»: una hoja grande anclada a la DERECHA que se abre
// encima de la pantalla en la que está la persona (Directorio, Gestión comercial, Compras, Historial) sin
// cambiarla: la tabla de atrás conserva su búsqueda, sus filtros y su posición. Se cierra con ✕, con Escape o
// pulsando fuera. Queda debajo de los formularios (modales) que se abran desde adentro. Es un diálogo modal: el
// teclado (Tab) se queda dentro y no llega a la página de atrás.
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

export default function PanelDeDetalle({
  etiqueta,
  titulo,
  onCerrar,
  oscuro = false,
  children,
}: {
  /** Nombre accesible del panel («Detalle del proveedor»). */
  etiqueta: string;
  /** El texto pequeño de arriba («Proveedor», «Compra»). */
  titulo: string;
  onCerrar: () => void;
  /** Para lo que ya se dibuja en oscuro, como la ficha de una cisterna en «Gestión de operaciones». */
  oscuro?: boolean;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const cerrar = useRef(onCerrar);
  useEffect(() => {
    cerrar.current = onCerrar;
  }, [onCerrar]);

  // Al abrir: el foco entra al panel y la página de atrás deja de moverse; al cerrar, todo vuelve a su lugar.
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = overflow;
      anterior?.focus?.();
    };
  }, []);

  // ¿Hay un formulario (otro diálogo) abierto encima del panel? El panel mismo también es `role="dialog"`, así
  // que no cuenta.
  const hayOtroDialogo = () =>
    Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some(
      (el) => el !== panel.current
    );

  // Escape cierra el panel, salvo que haya un formulario abierto encima: ese se cierra primero. Tab da la vuelta
  // dentro del panel (con un formulario encima, el foco lo maneja el formulario).
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.defaultPrevented || hayOtroDialogo()) return;
      if (e.key === "Escape") return cerrar.current();
      if (e.key !== "Tab") return;
      const hoja = panel.current;
      if (!hoja) return;
      const enfocables = Array.from(
        hoja.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      const primero = enfocables[0];
      const ultimo = enfocables[enfocables.length - 1];
      const actual = document.activeElement;
      if (!primero || !ultimo) {
        e.preventDefault();
        hoja.focus();
      } else if (!hoja.contains(actual)) {
        // El foco se fue a la página de atrás: vuelve.
        e.preventDefault();
        primero.focus();
      } else if (e.shiftKey && (actual === primero || actual === hoja)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && actual === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, []);

  return (
    <div className="fixed inset-x-0 bottom-0 top-16 z-[45]">
      {/* La sombra de atrás: pulsarla cierra el panel (el teclado usa Escape o el ✕). */}
      <div aria-hidden onClick={onCerrar} className="absolute inset-0 bg-slate-900/30" />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={etiqueta}
        className={`absolute inset-y-0 right-0 flex w-full flex-col border-l shadow-2xl outline-none lg:w-[min(1040px,calc(100vw-16rem-1.5rem))] ${
          oscuro ? "border-[#2a2e37] bg-[#0d1719] text-slate-200" : "border-slate-200 bg-[#f4f6f9]"
        }`}
      >
        <div
          className={`flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5 sm:px-6 ${
            oscuro ? "border-[#2a2e37]" : "border-slate-200 bg-white"
          }`}
        >
          <span
            className={`text-[10px] font-bold uppercase tracking-[0.13em] ${oscuro ? "text-slate-400" : "text-slate-500"}`}
          >
            {titulo}
          </span>
          <button
            onClick={onCerrar}
            aria-label="Cerrar el panel"
            className={`rounded-md p-2 ${
              oscuro
                ? "text-slate-400 hover:bg-white/10 hover:text-white"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
      </aside>
    </div>
  );
}
