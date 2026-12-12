// client/src/components/mantenimiento/BloquesDeIndicadores.tsx
//
// Los bloques de abajo de «Indicadores» (M11): fallas más frecuentes, unidades con más fallas, órdenes abiertas
// por antigüedad, correctivo contra preventivo, carga por mecánico, disponibilidad por área, horas perdidas y los
// costos del periodo contra el presupuesto (M14).
// Solo dibuja lo que manda el servidor.
//
// Autonomía: cada grupo llega en null si la empresa no tiene su módulo (Órdenes de trabajo o Checklists); ese
// grupo simplemente no se dibuja, sin error ni hueco.
import type { ReactNode } from "react";

import {
  altoDeBarra,
  notaDeCostos,
  porcentajeDe,
  textoDeDias,
  textoDeValor,
  type Indicadores,
} from "./indicadoresMantenimiento";
import { soles } from "./repuestosDeOrden";

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section
      aria-label={titulo}
      className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <h3 className="text-sm font-semibold text-slate-700">{titulo}</h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

const Vacio = ({ texto }: { texto: string }) => <p className="text-sm text-slate-500">{texto}</p>;

/** Una fila: etiqueta a la izquierda, cifra a la derecha y una barra proporcional al máximo de su lista. */
function Fila({
  etiqueta,
  cifra,
  valor,
  maximo,
}: {
  etiqueta: string;
  cifra: string;
  valor: number | null;
  maximo: number;
}) {
  return (
    <li className="py-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate text-slate-700" title={etiqueta}>
          {etiqueta}
        </span>
        <span className="shrink-0 font-semibold text-slate-900">{cifra}</span>
      </div>
      <div className="mt-1 h-1.5 rounded bg-slate-100" aria-hidden="true">
        <div
          className="h-full rounded bg-[#84cc16]"
          style={{ width: `${valor === null ? 0 : altoDeBarra(valor, maximo)}%` }}
        />
      </div>
    </li>
  );
}

const maximoDe = (valores: number[]) => Math.max(0, ...valores);

export default function BloquesDeIndicadores({ datos }: { datos: Indicadores }) {
  const { ordenes, checklists, disponibilidad_por_area: porArea, costos } = datos;
  const cvp = ordenes?.correctivo_vs_preventivo;
  const antiguedad = ordenes?.antiguedad ?? null;
  const unidadesConFallas = ordenes?.unidades_con_mas_fallas ?? null;
  const cargaPorMecanico = ordenes?.carga_por_mecanico ?? null;
  const totalCvp = cvp ? cvp.correctivo + cvp.preventivo : 0;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {costos && (
        <Bloque titulo="Costos del periodo">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-3xl font-bold text-slate-900">{soles(costos.total)}</p>
            {costos.cumple !== null && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  costos.cumple ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                }`}
              >
                {costos.cumple ? "✓ Dentro del presupuesto" : "✗ Sobre el presupuesto"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {costos.presupuesto === null
              ? "Sin presupuesto: se define en Configuración."
              : `Presupuesto del periodo: ${soles(costos.presupuesto)} (${soles(costos.presupuesto_mensual ?? 0)} al mes).`}{" "}
            {costos.ordenes === 1 ? "1 orden cerrada" : `${costos.ordenes} órdenes cerradas`} en el
            periodo.
          </p>
          {notaDeCostos(costos) && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
              {notaDeCostos(costos)}
            </p>
          )}
          <ul aria-label="Reparto del costo" className="mt-2">
            {(
              [
                ["Repuestos", costos.repuestos],
                ["Mano de obra", costos.mano_de_obra],
                ["Servicios externos", costos.servicios],
              ] as const
            ).map(([etiqueta, valor]) => (
              <Fila
                key={etiqueta}
                etiqueta={etiqueta}
                cifra={valor === null ? "Sin valorizar" : soles(valor)}
                valor={valor}
                maximo={maximoDe([costos.repuestos, costos.mano_de_obra ?? 0, costos.servicios])}
              />
            ))}
          </ul>
        </Bloque>
      )}
      {costos && (
        <Bloque titulo="Unidades más caras">
          {costos.unidades_mas_caras.length === 0 ? (
            <Vacio texto="Ninguna orden cerrada con costo en el periodo." />
          ) : (
            <ul>
              {costos.unidades_mas_caras.map((u) => (
                <Fila
                  key={u.equipo_id}
                  etiqueta={`${u.placa} · ${u.ordenes === 1 ? "1 orden" : `${u.ordenes} órdenes`}`}
                  cifra={soles(u.total)}
                  valor={u.total}
                  maximo={maximoDe(costos.unidades_mas_caras.map((x) => x.total))}
                />
              ))}
            </ul>
          )}
        </Bloque>
      )}
      {datos.horas_perdidas !== undefined && datos.horas_perdidas !== null && (
        <Bloque titulo="Horas perdidas por fallas">
          <p className="text-3xl font-bold text-slate-900">
            {textoDeValor(datos.horas_perdidas, "h")}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Desde que se abre la orden correctiva hasta que se cierra, dentro del periodo.
          </p>
        </Bloque>
      )}

      {cvp && (
        <Bloque titulo="Correctivo vs preventivo">
          {totalCvp === 0 ? (
            <Vacio texto="No hubo órdenes en el periodo." />
          ) : (
            <ul>
              <Fila
                etiqueta="Correctivo"
                cifra={`${cvp.correctivo} (${porcentajeDe(cvp.correctivo, totalCvp)} %)`}
                valor={cvp.correctivo}
                maximo={totalCvp}
              />
              <Fila
                etiqueta="Preventivo"
                cifra={`${cvp.preventivo} (${porcentajeDe(cvp.preventivo, totalCvp)} %)`}
                valor={cvp.preventivo}
                maximo={totalCvp}
              />
            </ul>
          )}
        </Bloque>
      )}

      {antiguedad && (
        <Bloque titulo="Órdenes abiertas por antigüedad">
          {antiguedad.total === 0 ? (
            <Vacio texto="No hay órdenes abiertas." />
          ) : (
            <>
              <ul>
                {(
                  [
                    ["0 a 1 día", antiguedad.de_0_a_1_dias],
                    ["2 a 3 días", antiguedad.de_2_a_3_dias],
                    ["Más de 3 días", antiguedad.mas_de_3_dias],
                  ] as const
                ).map(([etiqueta, n]) => (
                  <Fila
                    key={etiqueta}
                    etiqueta={etiqueta}
                    cifra={String(n)}
                    valor={n}
                    maximo={antiguedad.total}
                  />
                ))}
              </ul>
              <p className="mt-3 text-xs font-semibold text-slate-500">Las más viejas</p>
              <ul className="mt-1 text-sm text-slate-700">
                {antiguedad.mas_viejas.map((o) => (
                  <li key={o.id} className="flex justify-between gap-3 py-0.5">
                    <span className="min-w-0 truncate">
                      {o.placa ? `${o.placa} · ` : ""}
                      {o.titulo}
                    </span>
                    <span className="shrink-0 text-slate-500">{textoDeDias(o.dias)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Bloque>
      )}

      {unidadesConFallas && (
        <Bloque titulo="Unidades con más fallas">
          {unidadesConFallas.length === 0 ? (
            <Vacio texto="Ninguna unidad tuvo fallas en el periodo." />
          ) : (
            <ul>
              {unidadesConFallas.map((u) => (
                <Fila
                  key={u.equipo_id}
                  etiqueta={u.placa}
                  cifra={`${u.fallas} ${u.fallas === 1 ? "falla" : "fallas"} · ${textoDeValor(u.horas_perdidas, "h")}`}
                  valor={u.fallas}
                  maximo={maximoDe(unidadesConFallas.map((x) => x.fallas))}
                />
              ))}
            </ul>
          )}
        </Bloque>
      )}

      {cargaPorMecanico && (
        <Bloque titulo="Carga por mecánico">
          {cargaPorMecanico.length === 0 ? (
            <Vacio texto="No hay órdenes abiertas." />
          ) : (
            <ul>
              {cargaPorMecanico.map((m) => (
                <Fila
                  key={m.asignado_a ?? "sin_asignar"}
                  etiqueta={m.asignado_a === null ? "Sin asignar" : (m.mecanico ?? "Sin nombre")}
                  cifra={`${m.ordenes} ${m.ordenes === 1 ? "orden" : "órdenes"}`}
                  valor={m.ordenes}
                  maximo={maximoDe(cargaPorMecanico.map((x) => x.ordenes))}
                />
              ))}
            </ul>
          )}
        </Bloque>
      )}

      {porArea && (
        <Bloque titulo="Disponibilidad por área">
          {porArea.length === 0 ? (
            <Vacio texto="No hay unidades con estos filtros." />
          ) : (
            <ul>
              {porArea.map((a) => (
                <Fila
                  key={a.area_id ?? "sin_area"}
                  etiqueta={`${a.area ?? "Sin área"} (${a.unidades})`}
                  cifra={textoDeValor(a.disponibilidad, "%")}
                  valor={a.disponibilidad}
                  maximo={100}
                />
              ))}
            </ul>
          )}
        </Bloque>
      )}

      {checklists && (
        <Bloque titulo="Fallas más frecuentes (Checklists)">
          {checklists.fallas_frecuentes.length === 0 ? (
            <Vacio texto="Ningún ítem se marcó en mal estado en el periodo." />
          ) : (
            <ul>
              {checklists.fallas_frecuentes.map((f) => (
                <Fila
                  key={f.descripcion}
                  etiqueta={f.descripcion}
                  cifra={`${f.veces} ${f.veces === 1 ? "vez" : "veces"}${f.criticas ? ` · ${f.criticas} crít.` : ""}`}
                  valor={f.veces}
                  maximo={maximoDe(checklists.fallas_frecuentes.map((x) => x.veces))}
                />
              ))}
            </ul>
          )}
        </Bloque>
      )}
    </div>
  );
}
