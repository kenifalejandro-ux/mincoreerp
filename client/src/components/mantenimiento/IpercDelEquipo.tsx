// client/src/components/mantenimiento/IpercDelEquipo.tsx
//
// «Seguridad · IPERC» del líder y del supervisor SSOMA (#777): la pantalla de IPERC de escritorio, la misma del módulo,
// dentro de Gestión de mantenimiento. Qué IPERC llegan y quién aprueba cuál lo decide el servidor. El supervisor con
// Órdenes de trabajo tiene además la pestaña «Por orden de trabajo».
import { lazy, Suspense } from "react";

import IpercMantenimiento from "./IpercMantenimiento";

const IpercView = lazy(() => import("../iperc/IpercView"));

export default function IpercDelEquipo({ conOrdenes }: { conOrdenes: boolean }) {
  return (
    <Suspense fallback={<p className="py-10 text-center text-sm text-slate-500">Cargando…</p>}>
      <IpercView porOrden={conOrdenes ? <IpercMantenimiento enElEcosistema /> : undefined} />
    </Suspense>
  );
}
