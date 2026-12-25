// client/src/components/iperc/IpercEntrada.tsx
//
// Lo que abre «IPERC» en el menú, según el perfil (#771). El conductor de mina y el líder de mina entran a SU llenado en
// el celular; el líder además tiene «Por aprobar» con la pantalla de siempre (hasta que pase a Gestión de mantenimiento,
// #777). El resto de los perfiles sigue con la pantalla de IPERC de escritorio.
import { useState } from "react";

import IpercCelular from "./IpercCelular";
import IpercView from "./IpercView";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";

export default function IpercEntrada() {
  const { usuario } = useAuth();
  const [pestana, setPestana] = useState<"mio" | "aprobar">("mio");

  if (usuario?.rol === "conductor_mina") return <IpercCelular />;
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
            </button>
          ))}
        </div>
        {pestana === "mio" ? <IpercCelular /> : <IpercView />}
      </div>
    );
  }
  return <IpercView />;
}
