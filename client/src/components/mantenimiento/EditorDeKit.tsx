// client/src/components/mantenimiento/EditorDeKit.tsx
//
// El kit de repuestos de un nivel dentro del formulario del plan: las líneas con su cantidad, y «Agregar del catálogo»
// con buscador (no una lista larga). Solo se muestra si la empresa tiene Almacén. Las líneas viven en el formulario de
// arriba; aquí solo se piden cambios. La lógica está en kitDelPlan.ts.
import { Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { agregarAlKit, MAX_REPUESTOS_DEL_KIT, type LineaDeKit } from "./kitDelPlan";
import { buscarRepuestoDelKit } from "./mantenimientoApi";
import type { Nivel } from "./planesPreventivo";
import type { ItemDelCatalogo } from "./repuestosDeOrden";

const campo =
  "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#84cc16] sm:min-h-10";
const secundario =
  "flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-10";
/** Cuánto se espera después de la última tecla antes de buscar. */
const ESPERA_MS = 250;

export default function EditorDeKit({
  nivel,
  lineas,
  onCambiar,
}: {
  nivel: Nivel;
  lineas: LineaDeKit[];
  /** Se pide el cambio como función: así dos cambios seguidos no se pisan. */
  onCambiar: (cambio: (antes: LineaDeKit[]) => LineaDeKit[]) => void;
}) {
  const [buscando, setBuscando] = useState(false);
  const [q, setQ] = useState("");
  const [resultado, setResultado] = useState<ItemDelCatalogo[] | null>(null);
  const [errorDeBusqueda, setErrorDeBusqueda] = useState<string | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const botonAgregar = useRef<HTMLButtonElement>(null);
  const buscador = useRef<HTMLInputElement>(null);
  // A dónde va el foco cuando termina un cambio: la cantidad de lo agregado o el botón de agregar.
  const foco = useRef<string | "agregar" | null>(null);

  // El buscador: espera a que se deje de teclear y solo vale la última respuesta.
  const ultima = useRef(0);
  useEffect(() => {
    if (!buscando) return;
    const esta = ++ultima.current;
    const espera = window.setTimeout(() => {
      buscarRepuestoDelKit(q)
        .then((r) => {
          if (esta !== ultima.current) return;
          setErrorDeBusqueda(null);
          setResultado(r.items);
        })
        .catch((e: unknown) => {
          if (esta === ultima.current) setErrorDeBusqueda(e instanceof Error ? e.message : "Error");
        });
    }, ESPERA_MS);
    return () => window.clearTimeout(espera);
  }, [q, buscando]);

  useEffect(() => {
    if (buscando) buscador.current?.focus();
  }, [buscando]);

  // Devuelve el foco cuando lo que lo tenía desapareció (un clic en un resultado o en «Quitar»).
  useEffect(() => {
    const destino = foco.current;
    if (!destino) return;
    const el =
      destino === "agregar"
        ? botonAgregar.current
        : raiz.current?.querySelector<HTMLInputElement>(`[data-cantidad="${CSS.escape(destino)}"]`);
    if (el && (document.activeElement === document.body || !document.activeElement)) el.focus();
    foco.current = null;
  }, [lineas, buscando]);

  const cerrarBuscador = () => {
    // Una búsqueda que ya salió no debe dejar sus resultados al reabrir el buscador.
    ultima.current++;
    setBuscando(false);
    setQ("");
    setResultado(null);
    setErrorDeBusqueda(null);
  };
  const elegir = (item: ItemDelCatalogo) => {
    foco.current = item.codigo;
    onCambiar((antes) => agregarAlKit(antes, item));
    cerrarBuscador();
  };
  const quitar = (codigo: string) => {
    foco.current = "agregar";
    onCambiar((antes) => antes.filter((l) => l.codigo !== codigo));
  };
  const cantidad = (codigo: string, valor: string) =>
    onCambiar((antes) => antes.map((l) => (l.codigo === codigo ? { ...l, cantidad: valor } : l)));

  return (
    <div ref={raiz} role="group" aria-label={`Kit del catálogo del MP${nivel}`} className="mt-3">
      <p className="text-[11px] font-semibold text-slate-500">
        Kit del catálogo (se revisa contra el stock de Almacén)
      </p>
      {lineas.length === 0 ? (
        <p className="mt-1 text-sm text-slate-500">
          Este nivel todavía no tiene repuestos del catálogo.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {lineas.map((l) => (
            <li
              key={l.codigo}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2"
            >
              <span className="min-w-0 flex-1 break-words text-sm text-slate-800">
                <b>{l.codigo}</b> · {l.nombre ?? "ya no está en el catálogo"}
                {l.stock !== null && (
                  <span className="ml-1 text-xs text-slate-500">(stock {l.stock})</span>
                )}
              </span>
              <input
                data-cantidad={l.codigo}
                aria-label={`Cantidad de ${l.codigo} en el MP${nivel}`}
                value={l.cantidad}
                onChange={(e) => cantidad(l.codigo, e.target.value)}
                inputMode="numeric"
                className={`${campo} w-20`}
              />
              <button
                type="button"
                aria-label={`Quitar ${l.codigo} del kit del MP${nivel}`}
                onClick={() => quitar(l.codigo)}
                className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg text-slate-500 hover:bg-slate-100 sm:min-h-9 sm:min-w-9"
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {buscando ? (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500">
            Buscar en el catálogo
            <span className="relative block">
              <Search
                size={16}
                aria-hidden
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                ref={buscador}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  // Escape cierra el buscador y no el formulario entero.
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    foco.current = "agregar";
                    cerrarBuscador();
                  }
                }}
                placeholder="Código o nombre"
                autoComplete="off"
                maxLength={60}
                className={`${campo} pl-9`}
              />
            </span>
          </label>
          {errorDeBusqueda && (
            <p role="alert" className="mt-2 text-xs text-red-700">
              No se pudo buscar. {errorDeBusqueda}
            </p>
          )}
          {resultado && !errorDeBusqueda && (
            <ul
              aria-label={`Resultados del catálogo para el MP${nivel}`}
              className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white"
            >
              {resultado.length === 0 && (
                <li className="p-3 text-sm text-slate-500">Nada coincide.</li>
              )}
              {resultado.map((r) => {
                const yaEsta = lineas.some((l) => l.codigo === r.codigo);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      disabled={yaEsta}
                      onClick={() => elegir(r)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50"
                    >
                      <span className="min-w-0 break-words">
                        <b className="text-slate-900">{r.codigo}</b> · {r.nombre}
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">
                        {yaEsta
                          ? "ya está en el kit"
                          : r.stock <= 0
                            ? "sin stock"
                            : `stock ${r.stock}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => {
                foco.current = "agregar";
                cerrarBuscador();
              }}
              className={secundario}
            >
              Cerrar buscador
            </button>
          </div>
        </div>
      ) : (
        <button
          ref={botonAgregar}
          type="button"
          onClick={() => setBuscando(true)}
          disabled={lineas.length >= MAX_REPUESTOS_DEL_KIT}
          className={`${secundario} mt-2`}
        >
          <Plus size={14} /> Agregar del catálogo
        </button>
      )}
    </div>
  );
}
