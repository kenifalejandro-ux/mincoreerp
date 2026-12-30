// client/src/components/iperc/ElegirQueSeMuestra.tsx
//
// «Qué se muestra» (#837): SSOMA (o el administrador) elige, para una tarea, qué riesgos críticos y qué EPP ve quien
// llena el IPERC. Un bloque por pantalla, como el llenado: primero los riesgos, «Siguiente», después el EPP.
import { Check, Lock, X } from "lucide-react";
import { useState } from "react";

import { GRUPOS_QUE_SE_ELIGEN, seMuestra, vaSiempre, type Ocultos } from "./queSeMuestra";
import type { ReglasDeSalida } from "./salida";
import { apiFetch } from "../../services/apiClient";

const botonSecundario =
  "min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700";

export default function ElegirQueSeMuestra({
  lineaBaseId,
  tarea,
  ocultos,
  reglas,
  onCerrar,
  onGuardado,
}: {
  lineaBaseId: number;
  tarea: string;
  ocultos?: Ocultos;
  reglas: ReglasDeSalida;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [paso, setPaso] = useState(0);
  // Lo que se ve, como «grupo.concepto».
  const [elegidos, setElegidos] = useState(
    () =>
      new Set(
        GRUPOS_QUE_SE_ELIGEN.flatMap((g) =>
          g.conceptos.filter((c) => seMuestra(g.id, c.id, ocultos)).map((c) => `${g.id}.${c.id}`)
        )
      )
  );
  const [problema, setProblema] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const grupo = GRUPOS_QUE_SE_ELIGEN[paso];
  const ultimo = paso === GRUPOS_QUE_SE_ELIGEN.length - 1;
  const va = (grupoId: string, conceptoId: string) =>
    vaSiempre(grupoId, conceptoId, reglas) || elegidos.has(`${grupoId}.${conceptoId}`);
  const cuantos = grupo.conceptos.filter((c) => va(grupo.id, c.id)).length;
  const todos = cuantos === grupo.conceptos.length;
  const hayFijos = grupo.conceptos.some((c) => vaSiempre(grupo.id, c.id, reglas));

  const poner = (ids: string[], sí: boolean) => {
    setProblema(null);
    setElegidos((antes) => {
      const nuevo = new Set(antes);
      for (const id of ids) {
        if (sí) nuevo.add(`${grupo.id}.${id}`);
        else nuevo.delete(`${grupo.id}.${id}`);
      }
      return nuevo;
    });
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const res = await apiFetch(`/api/erp/iperc/lineas-base/${lineaBaseId}/que-se-muestra`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ocultos: Object.fromEntries(
            GRUPOS_QUE_SE_ELIGEN.map((g) => [
              g.id,
              g.conceptos.filter((c) => !va(g.id, c.id)).map((c) => c.id),
            ])
          ),
        }),
      });
      if (!res.ok) {
        const cuerpo = await res.json().catch(() => null);
        setProblema(cuerpo?.message ?? "No se pudo guardar. Intenta otra vez.");
        return;
      }
      onGuardado();
    } catch {
      setProblema("No se pudo guardar. Revisa tu conexión.");
    } finally {
      setGuardando(false);
    }
  };

  const adelante = () => {
    if (cuantos === 0) return setProblema("Deja al menos uno marcado.");
    setProblema(null);
    if (ultimo) return void guardar();
    setPaso(paso + 1);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Qué se muestra: ${tarea}`}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-3xl bg-white text-slate-900 shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-bold">Qué se muestra al llenar</h3>
            <p className="break-words text-sm text-slate-500">{tarea}</p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-50"
          >
            <X size={20} aria-hidden />
          </button>
        </header>

        <div key={grupo.id} className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-base font-bold">
              {grupo.titulo}{" "}
              <span className="text-sm font-semibold text-slate-500">
                {cuantos} de {grupo.conceptos.length}
              </span>
            </h4>
            <button
              type="button"
              onClick={() =>
                poner(
                  grupo.conceptos.map((c) => c.id),
                  !todos
                )
              }
              className="min-h-[44px] px-2 text-sm font-bold text-slate-700 underline underline-offset-4"
            >
              {todos ? "Quitar todos" : "Marcar todos"}
            </button>
          </div>
          <p className="text-sm text-slate-600">
            Deja marcados los que corresponden a esta tarea: solo esos verá el trabajador en su
            IPERC continuo. Los demás salen como No en el PDF.
          </p>
          <div className="grid grid-cols-2 gap-1.5 md:grid-cols-3">
            {grupo.conceptos.map((c) => {
              const fijo = vaSiempre(grupo.id, c.id, reglas);
              const marcado = va(grupo.id, c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={marcado}
                  disabled={fijo}
                  onClick={() => poner([c.id], !marcado)}
                  className={`flex min-h-[46px] items-center gap-2 rounded-xl border-2 px-2.5 py-1 text-left text-[13px] font-semibold leading-tight ${
                    marcado
                      ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
                      : "border-slate-300 bg-white text-slate-600"
                  }`}
                >
                  <span className="grid w-4 shrink-0 place-items-center">
                    {fijo ? (
                      <Lock size={14} aria-label="Va siempre" />
                    ) : (
                      marcado && <Check size={16} aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 break-words">{c.texto}</span>
                </button>
              );
            })}
          </div>
          {hayFijos && (
            <p className="text-sm text-slate-600">
              Los que tienen candado van siempre: sin ellos el conductor no sale o espera, según
              «Salida del conductor».
            </p>
          )}
          {problema && (
            <p role="alert" className="rounded-xl border-l-4 border-red-500 bg-red-50 p-3 text-sm">
              {problema}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-3 border-t border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={() => (paso === 0 ? onCerrar() : (setProblema(null), setPaso(paso - 1)))}
            className={botonSecundario}
          >
            {paso === 0 ? "Cancelar" : "Atrás"}
          </button>
          <button
            type="button"
            onClick={adelante}
            disabled={guardando}
            className="min-h-[44px] rounded-xl bg-[#BADC1E] px-6 text-sm font-bold text-[#0A1014] disabled:opacity-50"
          >
            {ultimo ? "Guardar" : "Siguiente"}
          </button>
        </footer>
      </div>
    </div>
  );
}
