// client/src/components/jornada/ChecklistsEntrada.tsx
//
// La entrada «Checklists» del menú: los conductores (mina y ruta) y el líder de mina caen en «Mi jornada»; el resto
// (oficina, operador, lectura) sigue con la pantalla de Checklists de siempre.
import { usaMiJornada } from "./jornadaAcceso";
import MiJornada from "./MiJornada";
import { useAuth } from "../../context/AuthContext";
import ChecklistsView from "../checklists/ChecklistsView";

export default function ChecklistsEntrada() {
  const { usuario } = useAuth();
  return usaMiJornada(usuario?.rol) ? <MiJornada /> : <ChecklistsView />;
}
