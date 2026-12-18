// client/src/components/jornada/AbrirChecklist.tsx
//
// Lee los formatos y las unidades y abre el formulario de siempre (NuevoChecklist), con la unidad de la
// última vez ya elegida. Es lo que «Mi jornada» abre al tocar «Empezar checklist».
import { useEffect, useState } from "react";

import { useAuth } from "../../context/AuthContext";
import { tieneUnidades } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import { formatosParaLlenar, type Plantilla } from "../checklists/formatos";
import NuevoChecklist, {
  type BorradorDeChecklist,
  type UnidadParaChecklist,
} from "../checklists/NuevoChecklist";

async function lista<T>(ruta: string): Promise<T[]> {
  const res = await apiFetch(ruta);
  const cuerpo = await res.json();
  if (!res.ok) throw new Error(cuerpo.message || "No se pudo leer.");
  return Array.isArray(cuerpo.data) ? cuerpo.data : [];
}

export default function AbrirChecklist({
  equipoIdInicial,
  onCerrar,
  onRegistrado,
}: {
  /** La unidad de la última vez: si sigue en la lista, el formulario abre con ella elegida. */
  equipoIdInicial: number | null;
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
          alert("Todavía no hay un formato de checklist activo. Avisa a SSOMA.");
          onCerrar();
          return;
        }
        setDatos({ plantillas, equipos });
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

  const propuesta: BorradorDeChecklist | null =
    equipoIdInicial !== null && datos.equipos.some((e) => e.id === equipoIdInicial)
      ? {
          equipo_id: String(equipoIdInicial),
          activo_texto: "",
          plantilla_id: "",
          turno: "",
          lectura: "",
          observaciones_generales: "",
        }
      : null;

  return (
    <NuevoChecklist
      {...datos}
      borrador={propuesta}
      onCerrar={onCerrar}
      onRegistrado={onRegistrado}
    />
  );
}
