// client/src/components/checklists/AsignarFormato.tsx
//
// «Asignado a» de los formatos de checklist (#833), con las mismas piezas que las tareas del IPERC: los chips de la
// lista y la ventana para cambiarlos.
import { aspectoDelPerfil } from "../iperc/aspectoDeChips";
import ElegirQuienLaHace from "../iperc/ElegirQuienLaHace";
import { CeldaDeChips, Chip } from "../iperc/PiezasIperc";
import { asignados } from "../iperc/quienLaHace";

export interface FormatoAsignable {
  id: number;
  nombre: string;
  perfiles?: string[];
}

export const NOTA_DE_FORMATO =
  "Solo los perfiles asignados lo ven en su celular. Hoy llenan el checklist el conductor y el líder de mina; a los demás les servirá cuando se les active.";

export function PerfilesDelFormato({
  formato,
  onEditar,
}: {
  formato: FormatoAsignable;
  /** Sin él, solo se ven. */
  onEditar?: () => void;
}) {
  return (
    <CeldaDeChips etiqueta={`Asignar: ${formato.nombre}`} onEditar={onEditar}>
      {asignados(formato.perfiles).map((p) => (
        <Chip key={p.id} aspecto={aspectoDelPerfil(p.id)}>
          {p.texto}
        </Chip>
      ))}
    </CeldaDeChips>
  );
}

export default function AsignarFormato({
  formato,
  onCerrar,
  onGuardado,
}: {
  formato: FormatoAsignable;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  return (
    <ElegirQuienLaHace
      titulo="Asignar formato"
      ruta={`/api/erp/checklists/plantillas/${formato.id}/perfiles`}
      nombre={formato.nombre}
      nota={NOTA_DE_FORMATO}
      actuales={formato.perfiles ?? []}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
    />
  );
}
