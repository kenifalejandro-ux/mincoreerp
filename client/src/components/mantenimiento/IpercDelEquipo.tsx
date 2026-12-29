// client/src/components/mantenimiento/IpercDelEquipo.tsx
//
// «Seguridad · IPERC» del líder y del supervisor SSOMA (#777): la pantalla de IPERC de escritorio (lista, líneas base,
// aprobación y PDF), la misma del módulo, dentro de Gestión de mantenimiento. Qué IPERC llegan y quién aprueba cuál lo
// decide el servidor. El supervisor con Órdenes de trabajo tiene además «Por orden de trabajo».
import { lazy, Suspense, useState } from "react";

import IpercMantenimiento from "./IpercMantenimiento";

const IpercView = lazy(() => import("../iperc/IpercView"));

const PESTANAS = [
  ["iperc", "IPERC y líneas base"],
  ["ordenes", "Por orden de trabajo"],
] as const;

export default function IpercDelEquipo({ conOrdenes }: { conOrdenes: boolean }) {
  const [pestana, setPestana] = useState<"iperc" | "ordenes">("iperc");
  const pantalla = (
    <Suspense fallback={<p className="py-10 text-center text-sm text-slate-500">Cargando…</p>}>
      <IpercView incrustado />
    </Suspense>
  );
  if (!conOrdenes) return pantalla;
  return (
    <div className="grid min-w-0 gap-4">
      <div role="tablist" aria-label="Seguridad · IPERC" className="flex flex-wrap gap-2">
        {PESTANAS.map(([id, texto]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={pestana === id}
            onClick={() => setPestana(id)}
            className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold sm:min-h-10 ${
              pestana === id
                ? "bg-[#BADC1E] text-[#0A1014]"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {texto}
          </button>
        ))}
      </div>
      {pestana === "iperc" ? pantalla : <IpercMantenimiento enElEcosistema />}
    </div>
  );
}
