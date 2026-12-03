// client/src/components/mantenimiento/KitConStock.tsx
//
// Los repuestos del catálogo que lleva un servicio, cada uno con lo que hay hoy en Almacén («Hay 8» o «Hay 1, se
// necesitan 2»). Solo lectura. Sin Almacén no se revisa el stock y se dice. Lo usan el panel del nivel y el del equipo.
import { AlertTriangle, Check } from "lucide-react";

import { estadoDelItem } from "./kitDelPlan";
import type { ItemDelKit } from "./planesPreventivo";

export default function KitConStock({
  items,
  conAlmacen,
}: {
  items: ItemDelKit[];
  conAlmacen: boolean;
}) {
  return (
    <ul aria-label="Repuestos del catálogo" className="mt-3 divide-y divide-slate-100">
      {items.map((i) => {
        const estado = estadoDelItem(i, conAlmacen);
        return (
          <li key={i.codigo} className="flex items-start justify-between gap-3 py-2">
            <span className="min-w-0 break-words text-sm text-slate-800">
              <b>{i.codigo}</b> · {i.repuesto?.nombre ?? "sin datos del catálogo"}{" "}
              <span className="text-xs text-slate-500">× {i.cantidad}</span>
            </span>
            <span
              className={`flex shrink-0 items-center gap-1 text-xs font-semibold ${
                estado.falta ? "text-amber-700" : "text-slate-500"
              }`}
            >
              {conAlmacen &&
                (estado.falta ? (
                  <AlertTriangle size={13} aria-hidden />
                ) : (
                  <Check size={13} aria-hidden className="text-emerald-600" />
                ))}
              {estado.texto}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
