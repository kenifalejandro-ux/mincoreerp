// client/src/components/iperc/ReglasDeSalida.tsx
//
// «Salida del conductor» (#817): qué pasa cuando el conductor de mina firma su IPERC. El administrador elige el resultado
// de cada ítem del formato; SSOMA lo mira. Lo que no se cambia queda como viene de fábrica.
import { Lock } from "lucide-react";
import { useState } from "react";

import {
  CATALOGO_DE_SALIDA,
  SALIDAS,
  resultadoDelItem,
  soloLoCambiado,
  type ItemDeSalida,
  type Salida,
} from "./salida";
import { useReglasDeSalida } from "./useReglasDeSalida";
import { apiFetch } from "../../services/apiClient";

const NOMBRE: Record<Salida, string> = { sale: "Sale", espera: "Espera", no_sale: "No sale" };
/** Solo el texto: lo que frena se distingue al recorrer la lista. */
const COLOR: Record<Salida, string> = {
  sale: "text-slate-700",
  espera: "text-amber-700",
  no_sale: "text-red-700",
};

export default function ReglasDeSalida({ puedeEditar }: { puedeEditar: boolean }) {
  const { reglas, recargar } = useReglasDeSalida();
  // Lo elegido y todavía sin guardar, encima de lo guardado.
  const [cambios, setCambios] = useState<Record<string, Salida>>({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);

  if (!reglas) return <p className="text-sm text-slate-500">Cargando…</p>;

  const elegidas = { ...reglas, ...cambios };
  const items = CATALOGO_DE_SALIDA.flatMap((g) => g.items);
  const sinGuardar = items.some(
    (i) => resultadoDelItem(i, elegidas) !== resultadoDelItem(i, reglas)
  );
  const hayCambiados = Object.keys(soloLoCambiado(elegidas)).length > 0;

  const elegir = (item: ItemDeSalida, resultado: Salida) => {
    setGuardado(false);
    setCambios((c) => ({ ...c, [item.clave]: resultado }));
  };
  const volverALoDeFabrica = () => {
    setGuardado(false);
    setCambios(Object.fromEntries(items.filter((i) => !i.fijo).map((i) => [i.clave, i.deFabrica])));
  };
  const guardar = async () => {
    setError(null);
    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/iperc/reglas-salida", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reglas: soloLoCambiado(elegidas) }),
      });
      if (!res.ok) {
        const cuerpo = await res.json().catch(() => null);
        throw new Error(cuerpo?.message ?? "No se pudieron guardar las reglas.");
      }
      await recargar();
      setCambios({});
      setGuardado(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron guardar las reglas.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-slate-600">
        Qué pasa cuando el conductor de mina firma su IPERC. <b>Sale</b>: empieza al firmar.{" "}
        <b>Espera</b>: lo confirma antes su líder o SSOMA. <b>No sale</b>: no empieza la tarea. Si
        hay varias cosas, manda la más estricta. Los IPERC ya llenados no cambian.
      </p>

      <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {CATALOGO_DE_SALIDA.map((grupo) => (
          <section key={grupo.id} aria-label={grupo.titulo}>
            <header className="flex flex-wrap items-baseline gap-x-2 bg-slate-50 px-4 py-2">
              <h2 className="text-sm font-bold text-slate-800">{grupo.titulo}</h2>
              <p className="text-xs text-slate-500">{grupo.cuando}</p>
            </header>
            <ul className="divide-y divide-slate-100">
              {grupo.items.map((item) => {
                const valor = resultadoDelItem(item, elegidas);
                return (
                  <li
                    key={item.clave}
                    className="flex min-h-[44px] items-center justify-between gap-3 px-4 py-1"
                  >
                    <span className="min-w-0 text-sm text-slate-800">
                      {item.texto}
                      {valor !== item.deFabrica && (
                        <small className="ml-2 text-xs font-semibold text-slate-500">
                          Cambiado
                        </small>
                      )}
                    </span>
                    {puedeEditar && !item.fijo ? (
                      <select
                        aria-label={`${grupo.titulo}: ${item.texto}`}
                        value={valor}
                        onChange={(e) => elegir(item, e.target.value as Salida)}
                        className={`h-9 w-28 shrink-0 rounded-md border border-slate-300 bg-white px-2 text-sm ${COLOR[valor]}`}
                      >
                        {SALIDAS.map((s) => (
                          <option key={s} value={s}>
                            {NOMBRE[s]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span
                        title={item.fijo ? "Igual para todas las empresas" : undefined}
                        className={`flex w-28 shrink-0 items-center gap-1.5 px-2 text-sm ${COLOR[valor]}`}
                      >
                        {NOMBRE[valor]}
                        {item.fijo && <Lock size={12} aria-label="Fijo" />}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {puedeEditar && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {error && (
            <p role="alert" className="mr-auto text-sm text-red-700">
              {error}
            </p>
          )}
          {guardado && !sinGuardar && (
            <p role="status" className="mr-auto text-sm font-semibold text-emerald-700">
              Reglas guardadas.
            </p>
          )}
          <button
            type="button"
            onClick={volverALoDeFabrica}
            disabled={!hayCambiados || guardando}
            className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 disabled:opacity-40"
          >
            Volver a lo de fábrica
          </button>
          <button
            type="button"
            onClick={guardar}
            disabled={!sinGuardar || guardando}
            className="h-10 rounded-xl bg-[#BADC1E] px-5 text-sm font-semibold text-[#0A1014] disabled:opacity-40"
          >
            Guardar cambios
          </button>
        </div>
      )}
    </div>
  );
}
