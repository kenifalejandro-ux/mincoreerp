// client/src/components/jornada/AbrirChecklist.tsx
//
// Lee los formatos y las unidades y abre el checklist por pasos del celular, con la unidad de la última vez
// ya elegida. Es lo que «Mi jornada» abre al tocar «Empezar checklist».
import { useCallback, useEffect, useState } from "react";

import ChecklistPorPasos from "./ChecklistPorPasos";
import type { UnidadAsignada } from "./unidadAsignada";
import { useAuth } from "../../context/AuthContext";
import { tieneUnidades } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import {
  EVENTOS_DE_FORMATOS,
  formatosDelPerfil,
  formatosParaLlenar,
  leerAreas,
  SIN_AREAS,
  type AreasDeChecklist,
  type Plantilla,
} from "../checklists/formatos";
import type { UnidadParaChecklist } from "../checklists/NuevoChecklist";
import { useEnVivo } from "../comunes/useEnVivo";

const RUTA_DE_FORMATOS = "/api/erp/checklists/plantillas?page=1&pageSize=50";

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
      lista<Plantilla>(RUTA_DE_FORMATOS),
      conUnidades ? lista<UnidadParaChecklist>("/api/erp/checklists/unidades") : [],
      // Las áreas son un extra: sin ellas (o sin señal) el formato se elige a mano, como siempre.
      conUnidades ? leerAreas().catch(() => SIN_AREAS) : SIN_AREAS,
    ])
      .then(([plantillas, equipos, areas]) => {
        if (!vigente) return;
        const activos = formatosParaLlenar(plantillas);
        if (formatosDelPerfil(activos, usuario?.rol).length === 0) {
          alert(
            activos.length === 0
              ? "Todavía no hay un formato de checklist activo. Avisa a SSOMA."
              : "Todavía no hay un formato de checklist para tu perfil. Avisa a oficina."
          );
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

  // Si oficina cambia los formatos o a quién se asignan, se ve sin cerrar (#833).
  const releer = useCallback(async () => {
    const plantillas = await lista<Plantilla>(RUTA_DE_FORMATOS);
    setDatos((d) => d && { ...d, plantillas });
  }, []);
  useEnVivo(EVENTOS_DE_FORMATOS, releer);

  if (!datos) return null;

  return (
    <ChecklistPorPasos
      {...datos}
      plantillas={formatosDelPerfil(datos.plantillas, usuario?.rol)}
      equipoIdInicial={equipoIdInicial}
      asignada={asignada}
      onCerrar={onCerrar}
      onRegistrado={onRegistrado}
    />
  );
}
