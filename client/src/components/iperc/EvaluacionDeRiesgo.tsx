// client/src/components/iperc/EvaluacionDeRiesgo.tsx
//
// La evaluación de un peligro con la matriz 5×5 del formato de la mina: el riesgo INICIAL (sin controles) y el RESIDUAL
// (el que queda con las medidas de control). La persona marca probabilidad (A-E) y severidad (1-5); el ranking y la
// banda salen de la tabla de la mina (`matrizRiesgo.ts`), y el servidor los vuelve a calcular.
import type { EvaluacionMarcada } from "./evaluacionMarcada";
import {
  BANDAS,
  NOMBRE_DE_PROBABILIDAD,
  NOMBRE_DE_SEVERIDAD,
  PROBABILIDADES,
  SEVERIDADES,
  bandaDe,
  rankingDe,
  type Banda,
  type Probabilidad,
  type Severidad,
} from "./matrizRiesgo";

const ESTILO_DE_BANDA: Record<Banda, string> = {
  A: "bg-red-100 text-red-800 border-red-300",
  M: "bg-amber-100 text-amber-800 border-amber-300",
  B: "bg-emerald-100 text-emerald-800 border-emerald-300",
};

/** La banda con su ranking: «ALTO · 5». No depende solo del color (lleva el nombre). */
export function BandaDeRiesgo({
  banda,
  ranking,
  etiqueta,
}: {
  banda: string | null | undefined;
  ranking?: number | null;
  etiqueta?: string;
}) {
  if (!banda || !(banda in BANDAS)) return null;
  const b = banda as Banda;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${ESTILO_DE_BANDA[b]}`}
      title={`${BANDAS[b].descripcion} Plazo de la medida correctiva: ${BANDAS[b].plazo}.`}
    >
      {etiqueta ? <span className="font-medium">{etiqueta} </span> : null}
      {BANDAS[b].nombre.toUpperCase()}
      {ranking != null ? ` · ${ranking}` : ""}
    </span>
  );
}

/** El par inicial → residual de un peligro ya evaluado, en una línea (celular y listas). */
export function RiesgoInicialYResidual({
  banda_inicial,
  ranking_inicial,
  banda_residual,
  ranking_residual,
}: {
  banda_inicial?: string | null;
  ranking_inicial?: number | null;
  banda_residual?: string | null;
  ranking_residual?: number | null;
}) {
  if (!banda_inicial) return null;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <BandaDeRiesgo banda={banda_inicial} ranking={ranking_inicial} etiqueta="Inicial" />
      <span aria-hidden="true">→</span>
      <BandaDeRiesgo banda={banda_residual} ranking={ranking_residual} etiqueta="Residual" />
    </span>
  );
}

function Cruce({
  titulo,
  ayuda,
  prob,
  sev,
  onProb,
  onSev,
}: {
  titulo: string;
  ayuda: string;
  prob: Probabilidad | "";
  sev: Severidad | 0;
  onProb: (v: Probabilidad | "") => void;
  onSev: (v: Severidad | 0) => void;
}) {
  const marcado = prob !== "" && sev !== 0;
  const ranking = marcado ? rankingDe(prob, sev) : null;
  return (
    <fieldset className="space-y-1 rounded-lg border border-slate-200 bg-white p-2">
      <legend className="px-1 text-xs font-bold text-slate-600">
        {titulo} <span className="font-normal text-slate-400">· {ayuda}</span>
      </legend>
      <label className="flex items-center gap-2 text-xs text-slate-500">
        <span className="w-24 shrink-0">Probabilidad</span>
        <select
          required
          aria-label={`${titulo}: probabilidad`}
          className="min-w-0 flex-1 rounded-lg border border-slate-200 p-1 text-sm"
          value={prob}
          onChange={(e) => onProb(e.target.value as Probabilidad | "")}
        >
          <option value="">Elegir…</option>
          {PROBABILIDADES.map((p) => (
            <option key={p} value={p}>
              {p} · {NOMBRE_DE_PROBABILIDAD[p]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs text-slate-500">
        <span className="w-24 shrink-0">Severidad</span>
        <select
          required
          aria-label={`${titulo}: severidad`}
          className="min-w-0 flex-1 rounded-lg border border-slate-200 p-1 text-sm"
          value={sev === 0 ? "" : sev}
          onChange={(e) => onSev(e.target.value === "" ? 0 : (Number(e.target.value) as Severidad))}
        >
          <option value="">Elegir…</option>
          {SEVERIDADES.map((s) => (
            <option key={s} value={s}>
              {s} · {NOMBRE_DE_SEVERIDAD[s]}
            </option>
          ))}
        </select>
      </label>
      {ranking !== null ? (
        <div className="pt-1">
          <BandaDeRiesgo banda={bandaDe(ranking)} ranking={ranking} />
        </div>
      ) : null}
    </fieldset>
  );
}

/** Las dos casillas del formato: riesgo inicial y riesgo residual, con su banda al elegir. */
export default function EvaluacionDeRiesgo({
  valor,
  onChange,
  apilado = false,
}: {
  valor: EvaluacionMarcada;
  onChange: (v: EvaluacionMarcada) => void;
  /** Un bloque debajo del otro: para ventanas angostas, donde lado a lado se cortan los nombres. */
  apilado?: boolean;
}) {
  return (
    <div className={`grid grid-cols-1 gap-2 ${apilado ? "" : "sm:grid-cols-2"}`}>
      <Cruce
        titulo="Riesgo inicial"
        ayuda="sin controles"
        prob={valor.prob_inicial}
        sev={valor.sev_inicial}
        onProb={(prob_inicial) => onChange({ ...valor, prob_inicial })}
        onSev={(sev_inicial) => onChange({ ...valor, sev_inicial })}
      />
      <Cruce
        titulo="Riesgo residual"
        ayuda="con las medidas de control"
        prob={valor.prob_residual}
        sev={valor.sev_residual}
        onProb={(prob_residual) => onChange({ ...valor, prob_residual })}
        onSev={(sev_residual) => onChange({ ...valor, sev_residual })}
      />
    </div>
  );
}
