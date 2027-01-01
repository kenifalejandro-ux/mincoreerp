// client/src/components/iperc/IpercEntrada.tsx
//
// Lo que abre «IPERC» en el menú, según el perfil (#771). El conductor de mina y el líder de mina entran a SU llenado en
// el celular. Lo de su gente, el líder lo responde en «Mi jornada» → «Por confirmar» (#778) y lo consulta en Gestión de
// mantenimiento (#777). Si la empresa no tiene alguno de esos dos módulos le queda aquí la pestaña «Por aprobar»: sin ella
// no tendría dónde aprobar o consultar. El resto de los perfiles sigue con la pantalla de IPERC de escritorio.
import { useEffect, useState } from "react";

import { EVENTOS_DE_IPERC, leerPorResponder } from "./ipercCelular";
import IpercCelular from "./IpercCelular";
import IpercView from "./IpercView";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo } from "../../modules/tieneModulo";
import { useEnVivo } from "../comunes/useEnVivo";

/** Cuántos conductores esperan la respuesta del líder para empezar (#803): se ve en la pestaña, sin entrar a ella. */
function CuantosEsperan() {
  const [cuantos, setCuantos] = useState(0);
  const leer = async () => {
    const lista = await leerPorResponder();
    if (lista) setCuantos(lista.length);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void leer();
  }, []);
  useEnVivo(EVENTOS_DE_IPERC, leer);
  if (cuantos === 0) return null;
  return (
    <span className="ml-1.5 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
      {cuantos}
    </span>
  );
}

export default function IpercEntrada() {
  const { usuario } = useAuth();
  const [pestana, setPestana] = useState<"mio" | "aprobar">("mio");

  const respondeEnOtraPantalla =
    esLider(usuario?.rol) &&
    tieneModulo(usuario, "checklists") &&
    tieneModulo(usuario, "mantenimiento");
  if (usuario?.rol === "conductor_mina" || respondeEnOtraPantalla) return <IpercCelular />;
  if (esLider(usuario?.rol)) {
    return (
      <div className="space-y-4">
        <div role="tablist" aria-label="IPERC" className="flex gap-2">
          {(
            [
              ["mio", "Mi IPERC"],
              ["aprobar", "Por aprobar"],
            ] as const
          ).map(([id, texto]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pestana === id}
              onClick={() => setPestana(id)}
              className={`min-h-[44px] rounded-xl px-4 text-sm font-bold ${
                pestana === id
                  ? "bg-[#BADC1E] text-[#0A1014]"
                  : "border border-slate-300 text-slate-700"
              }`}
            >
              {texto}
              {id === "aprobar" && <CuantosEsperan />}
            </button>
          ))}
        </div>
        {pestana === "mio" ? <IpercCelular /> : <IpercView />}
      </div>
    );
  }
  // El resto lo ve en claro, con el formato de los ecosistemas, aunque el menú del ERP sea oscuro (#860). La zona clara
  // tapa el margen del Layout y llega hasta abajo (57 y 81 px: la barra de arriba, en celular y en pantalla grande).
  return (
    <div className="tema-claro -m-3 min-h-[calc(100dvh-57px)] bg-[#f4f6f9] p-4 sm:-m-4 sm:min-h-[calc(100dvh-81px)] sm:p-6 lg:-m-6 lg:p-8">
      <div className="max-w-[1500px]">
        <IpercView />
      </div>
    </div>
  );
}
