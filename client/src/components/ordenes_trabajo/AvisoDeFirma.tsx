// client/src/components/ordenes_trabajo/AvisoDeFirma.tsx
//
// En la tarjeta de «Órdenes de mi equipo»: avisa qué firma le toca a quien mira, sin abrir el detalle. Solo
// habla de lo suyo (la firma de quien llenó el checklist y, para el líder, pasarla al jefe). Sin pasos o sin
// nada pendiente para esta persona, no muestra nada. Es un aviso: no detiene a nadie.
import { useEffect, useState } from "react";

import { faltaParaCompletar, pendienteDe, type PasosParaAviso } from "./pendienteDeFirma";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";

export default function AvisoDeFirma({
  ordenId,
  version,
  paraCompletar = false,
}: {
  ordenId: number;
  /** Para quien trabaja la orden y no firma (el mecánico): qué falta para completarla. */
  paraCompletar?: boolean;
  /** Cambia cuando hay que volver a leer (por ejemplo, al cerrar el detalle). */
  version?: unknown;
}) {
  const { usuario } = useAuth();
  const [pasos, setPasos] = useState<PasosParaAviso | null>(null);

  useEffect(() => {
    let vigente = true;
    apiFetch(`/api/erp/ordenes_trabajo/${ordenId}/pasos`)
      .then((res) => (res.ok ? res.json() : null))
      .then((datos) => vigente && setPasos(datos?.pasos ?? null))
      // Sin señal o con error no se avisa: el detalle sigue diciendo lo que falta.
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [ordenId, version]);

  const texto = !pasos
    ? null
    : paraCompletar
      ? faltaParaCompletar(pasos)
      : pendienteDe(pasos, usuario);
  if (!texto) return null;
  return (
    <p
      role="status"
      className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800"
    >
      {texto}
    </p>
  );
}
