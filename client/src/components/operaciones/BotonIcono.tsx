// client/src/components/operaciones/BotonIcono.tsx
//
// El botón de solo ícono de las filas de una tabla. Su nombre va en `aria-label` y en el globo al pasar el cursor. No
// deja que el clic llegue a la fila, que abre el detalle.
import type { LucideIcon } from "lucide-react";

export default function BotonIcono({
  nombre,
  Icono,
  onClick,
  disabled,
}: {
  nombre: string;
  Icono: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={nombre}
      title={nombre}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
    >
      <Icono size={16} />
    </button>
  );
}
