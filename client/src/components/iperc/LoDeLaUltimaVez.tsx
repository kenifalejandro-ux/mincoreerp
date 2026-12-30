// client/src/components/iperc/LoDeLaUltimaVez.tsx
//
// Lo que la persona registró la última vez (#836), por bloques y en el mismo orden en que se llena. En dos columnas para
// que se lea de un vistazo en el celular: ✓ lo que marcó o está bien, y resaltado lo que quedó en No. Un bloque con
// todo en Sí ocupa una sola línea.
import { Check, X } from "lucide-react";
import type { ReactNode } from "react";

import { gruposAResponder } from "./formatoSic013";
import type { UltimoRegistro } from "./ipercCelular";
import { indicacionDelGrupo } from "./llenadoPorBloques";
import { seMuestra, type Ocultos } from "./queSeMuestra";
import type { ReglasDeSalida } from "./salida";

export default function LoDeLaUltimaVez({
  ultimo,
  unidad,
  ocultos,
  reglas,
}: {
  ultimo: UltimoRegistro;
  /** La de hoy, si tiene una asignada; si no, la de la última vez. */
  unidad: string;
  /** Lo que SSOMA no muestra en la tarea (#837): no se cuenta ni se lista como «sin marcar». */
  ocultos?: Ocultos;
  reglas?: ReglasDeSalida;
}) {
  const { datos, verificacion, otros } = ultimo;
  return (
    <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
      <Bloque titulo="Datos del trabajo">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          <Dato nombre="Lugar" valor={datos.lugar} />
          <Dato nombre="Unidad" valor={unidad || "Sin unidad"} />
          <Dato nombre="Clasificación" valor="Rutinaria" />
          <Dato nombre="PETAR" valor={datos.requierePetar ? "Sí requiere" : "No requiere"} />
        </dl>
      </Bloque>
      {gruposAResponder(datos.requierePetar).map((g) => {
        const respuestas = verificacion[g.id] ?? {};
        const nombre = (c: (typeof g.conceptos)[number]) =>
          c.abierto ? `Otros: ${(otros[g.id] ?? "").trim()}` : c.texto;
        const enSi = g.conceptos.filter((c) => respuestas[c.id] === true);
        const enNo = g.conceptos.filter(
          (c) => respuestas[c.id] === false && seMuestra(g.id, c.id, ocultos, reglas)
        );
        // En riesgos, EPP y PETAR se marca lo que aplica: que lo demás esté en No es lo normal y no se resalta.
        const seMarca = indicacionDelGrupo(g.id) !== undefined || g.id === "petar";
        return (
          <Bloque
            key={g.id}
            titulo={g.titulo}
            detalle={
              seMarca
                ? `${enSi.length} de ${enSi.length + enNo.length} marcados`
                : enNo.length === 0
                  ? "Todo en Sí"
                  : `${enNo.length} en No`
            }
          >
            {(seMarca || enNo.length > 0) && (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px] leading-tight md:grid-cols-4">
                {!seMarca &&
                  enNo.map((c) => (
                    <li key={c.id} className="flex gap-1.5 font-semibold text-amber-700">
                      <X size={14} className="mt-px shrink-0" aria-hidden />
                      <span>{nombre(c)}: No</span>
                    </li>
                  ))}
                {enSi.map((c) => (
                  <li key={c.id} className="flex gap-1.5 text-slate-700">
                    <Check size={14} className="mt-px shrink-0 text-emerald-600" aria-hidden />
                    <span>{nombre(c)}</span>
                  </li>
                ))}
                {enSi.length === 0 && seMarca && (
                  <li className="col-span-2 text-slate-600">No marcaste ninguno</li>
                )}
              </ul>
            )}
            {g.id === "epp" && enNo.length > 0 && (
              <p className="mt-1.5 text-[13px] leading-tight text-slate-500">
                Sin marcar: {enNo.map(nombre).join(", ")}
              </p>
            )}
          </Bloque>
        );
      })}
    </div>
  );
}

function Bloque({
  titulo,
  detalle,
  children,
}: {
  titulo: string;
  detalle?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={titulo} className="px-3 py-2">
      <h3 className="mb-1 flex items-baseline justify-between gap-2 text-sm font-bold text-slate-900">
        {titulo}
        {detalle && <span className="text-xs font-semibold text-slate-500">{detalle}</span>}
      </h3>
      {children}
    </section>
  );
}

function Dato({ nombre, valor }: { nombre: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="inline text-slate-500">{nombre}: </dt>
      <dd className="inline break-words font-semibold text-slate-800">{valor}</dd>
    </div>
  );
}
