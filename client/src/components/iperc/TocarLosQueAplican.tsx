// client/src/components/iperc/TocarLosQueAplican.tsx
//
// Un bloque de verificaciones del IPERC en el celular (#771): toca los que aplican y sigue; lo que no tocó se
// guarda como No al pasar de pantalla. Salen los que SSOMA eligió para la tarea (#837); «Agregar otro riesgo» y «Agregar
// otro EPP» abren los demás por si hoy hay uno que no estaba previsto.
import { Plus } from "lucide-react";
import { useState } from "react";

import type { GrupoDeVerificacion, Verificacion } from "./formatoSic013";
import { indicacionDelGrupo } from "./llenadoPorBloques";
import { seMuestra, type Ocultos } from "./queSeMuestra";
import type { ReglasDeSalida } from "./salida";

const MARCADO = "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]";
const SIN_MARCAR = "border-slate-300 bg-white text-slate-700";
const AGREGAR: Partial<Record<GrupoDeVerificacion["id"], { boton: string; titulo: string }>> = {
  riesgos_criticos: { boton: "Agregar otro riesgo", titulo: "Otros riesgos" },
  epp: { boton: "Agregar otro EPP", titulo: "Otros EPP" },
};

export default function TocarLosQueAplican({
  grupo,
  verificacion,
  ocultos,
  reglas,
  onTocar,
}: {
  grupo: GrupoDeVerificacion;
  verificacion: Verificacion;
  ocultos?: Ocultos;
  reglas?: ReglasDeSalida;
  onTocar: (conceptoId: string) => void;
}) {
  const agregar = AGREGAR[grupo.id];
  const estaMarcado = (id: string) => verificacion[grupo.id]?.[id] === true;
  const [abierto, setAbierto] = useState(false);
  // Lo que ya venía marcado (al corregir o al volver atrás) se ve siempre, aunque SSOMA no lo muestre.
  const [veniaMarcado] = useState(
    () => new Set(grupo.conceptos.filter((c) => estaMarcado(c.id)).map((c) => c.id))
  );
  const principales = grupo.conceptos.filter(
    (c) =>
      seMuestra(grupo.id, c.id, ocultos, reglas) ||
      veniaMarcado.has(c.id) ||
      (!abierto && estaMarcado(c.id))
  );
  const otros = grupo.conceptos.filter((c) => !principales.includes(c));

  const botones = (conceptos: typeof grupo.conceptos) => (
    <div className="grid grid-cols-2 gap-1.5">
      {conceptos.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={estaMarcado(c.id)}
          onClick={() => onTocar(c.id)}
          className={`min-h-[46px] rounded-xl border-2 px-1.5 py-1 text-[13px] font-semibold leading-tight ${
            estaMarcado(c.id) ? MARCADO : SIN_MARCAR
          }`}
        >
          {c.texto}
        </button>
      ))}
    </div>
  );

  return (
    <section aria-label={grupo.titulo} className="space-y-2">
      <p className="text-sm text-slate-600">{indicacionDelGrupo(grupo.id)}</p>
      {botones(principales)}
      {agregar && !abierto && otros.length > 0 && (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="flex min-h-[46px] w-full items-center justify-center gap-1.5 text-sm font-bold text-slate-700 underline underline-offset-4"
        >
          <Plus size={16} aria-hidden />
          {agregar.boton}
        </button>
      )}
      {agregar && abierto && otros.length > 0 && (
        <>
          <p className="pt-2 text-sm font-bold text-slate-900">{agregar.titulo}</p>
          {botones(otros)}
        </>
      )}
    </section>
  );
}
