// client/src/components/mantenimiento/LlenarChecklist.tsx
//
// «Llenar checklist» dentro del ecosistema: lee los formatos y las unidades y abre la misma ventana que usa el
// módulo Checklists.
import { useEffect, useState } from "react";

import { useAuth } from "../../context/AuthContext";
import { tieneUnidades } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import { formatosParaLlenar, type Plantilla } from "../checklists/formatos";
import NuevoChecklist, { type UnidadParaChecklist } from "../checklists/NuevoChecklist";

async function lista<T>(ruta: string): Promise<T[]> {
  const res = await apiFetch(ruta);
  const cuerpo = await res.json();
  if (!res.ok) throw new Error(cuerpo.message || "No se pudo leer.");
  return Array.isArray(cuerpo.data) ? cuerpo.data : [];
}

export default function LlenarChecklist({
  onCerrar,
  onRegistrado,
}: {
  onCerrar: () => void;
  onRegistrado: () => void;
}) {
  const { usuario } = useAuth();
  const conUnidades = tieneUnidades(usuario);
  const [datos, setDatos] = useState<{
    plantillas: Plantilla[];
    equipos: UnidadParaChecklist[];
  } | null>(null);

  useEffect(() => {
    let vigente = true;
    Promise.all([
      lista<Plantilla>("/api/erp/checklists/plantillas?page=1&pageSize=50"),
      conUnidades ? lista<UnidadParaChecklist>("/api/erp/checklists/unidades") : [],
    ])
      .then(([plantillas, equipos]) => {
        if (!vigente) return;
        if (formatosParaLlenar(plantillas).length === 0) {
          alert("No hay un formato activo: créalo o actívalo en la pestaña «Formatos».");
          onCerrar();
          return;
        }
        setDatos({ plantillas, equipos });
      })
      .catch(() => {
        if (!vigente) return;
        alert("No se pudo abrir el checklist: revisa la señal.");
        onCerrar();
      });
    return () => {
      vigente = false;
    };
    // Solo al abrir: quien lo muestra pasa funciones nuevas en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conUnidades]);

  return datos ? (
    <NuevoChecklist {...datos} onCerrar={onCerrar} onRegistrado={onRegistrado} />
  ) : null;
}
