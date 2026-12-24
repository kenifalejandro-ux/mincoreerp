// client/src/components/jornada/AbrirChecklist.tsx
//
// Lee los formatos y las unidades y abre el checklist por pasos del celular, con la unidad de la última vez
// ya elegida. Es lo que «Mi jornada» abre al tocar «Empezar checklist».
import { useEffect, useState } from "react";

import ChecklistPorPasos from "./ChecklistPorPasos";
import type { UnidadAsignada } from "./unidadAsignada";
import { useAuth } from "../../context/AuthContext";
import { tieneUnidades } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import {
  formatosParaLlenar,
  leerAreas,
  SIN_AREAS,
  type AreasDeChecklist,
  type Plantilla,
} from "../checklists/formatos";
import type { UnidadParaChecklist } from "../checklists/NuevoChecklist";

async function lista<T>(ruta: string): Promise<T[]> {
  const res = await apiFetch(ruta);
  const cuerpo = await res.json();
  if (!res.ok) throw new Error(cuerpo.message || "No se pudo leer.");
  return Array.isArray(cuerpo.data) ? cuerpo.data : [];
}

export default function AbrirChecklist({
  equipoIdInicial,
  asignada,
  onCerrar,
  onRegistrado,
}: {
  /** La unidad con la que abre: la que eligió en la fatiga o, si no, la asignada. */
  equipoIdInicial: number | null;
  /** La unidad asignada a quien llena (null = no tiene). */
  asignada: UnidadAsignada | null;
  onCerrar: () => void;
  onRegistrado: () => void;
}) {
  const { usuario } = useAuth();
  const conUnidades = tieneUnidades(usuario);
  const [datos, setDatos] = useState<{
    plantillas: Plantilla[];
    equipos: UnidadParaChecklist[];
    areas: AreasDeChecklist;
  } | null>(null);

  useEffect(() => {
    let vigente = true;
    Promise.all([
      lista<Plantilla>("/api/erp/checklists/plantillas?page=1&pageSize=50"),
      conUnidades ? lista<UnidadParaChecklist>("/api/erp/checklists/unidades") : [],
      // Las áreas son un extra: sin ellas (o sin señal) el formato se elige a mano, como siempre.
      conUnidades ? leerAreas().catch(() => SIN_AREAS) : SIN_AREAS,
    ])
      .then(([plantillas, equipos, areas]) => {
        if (!vigente) return;
        if (formatosParaLlenar(plantillas).length === 0) {
          alert("Todavía no hay un formato de checklist activo. Avisa a SSOMA.");
          onCerrar();
          return;
        }
        setDatos({ plantillas, equipos, areas });
      })
      .catch(() => {
        if (!vigente) return;
        alert("No se pudo abrir el checklist: revisa la señal y vuelve a intentar.");
        onCerrar();
      });
    return () => {
      vigente = false;
    };
    // Solo al abrir: quien lo muestra pasa funciones nuevas en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conUnidades]);

  if (!datos) return null;

  return (
    <ChecklistPorPasos
      {...datos}
      equipoIdInicial={equipoIdInicial}
      asignada={asignada}
      onCerrar={onCerrar}
      onRegistrado={onRegistrado}
    />
  );
}
