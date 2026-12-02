// client/src/components/mantenimiento/AgregarRepuesto.tsx
//
// «Agregar repuesto» a una orden abierta: del catálogo de Almacén (con buscador, no una lista larga) o escrito a mano,
// con su cantidad y, si se quiere, su precio. El identificador se fija al abrir: con doble clic no se anota dos veces.
// Se guarda con señal. La lógica está en repuestosDeOrden.ts.
import { Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { anotarRepuestoDeOrden, buscarEnElCatalogo } from "./mantenimientoApi";
import {
  cuerpoDelRepuesto,
  formularioDeRepuesto,
  problemaDelRepuesto,
  soles,
  type FormularioDeRepuesto,
  type ItemDelCatalogo,
} from "./repuestosDeOrden";

const campo =
  "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#84cc16] sm:min-h-10";
const etiqueta = "flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500";
const pestana = (activa: boolean) =>
  `min-h-[44px] flex-1 rounded-lg border px-3 text-sm font-semibold sm:min-h-10 ${
    activa
      ? "border-[#84cc16] bg-[#f7fbe4] text-slate-900"
      : "border-slate-300 bg-white text-slate-600"
  }`;

/** Cuánto se espera después de la última tecla antes de buscar en el catálogo. */
const ESPERA_MS = 250;

export default function AgregarRepuesto({
  ordenId,
  conAlmacen,
  onAnotado,
  onRechazado,
  onCancelar,
}: {
  ordenId: number;
  conAlmacen: boolean;
  onAnotado: () => void;
  /** El servidor no aceptó (con su mensaje): la lista se relee, y la orden pudo cerrarse o cambiar. */
  onRechazado: (mensaje: string) => void;
  onCancelar: () => void;
}) {
  const [form, setForm] = useState<FormularioDeRepuesto>(() => formularioDeRepuesto(conAlmacen));
  const [elegido, setElegido] = useState<ItemDelCatalogo | null>(null);
  const [q, setQ] = useState("");
  const [resultado, setResultado] = useState<ItemDelCatalogo[] | null>(null);
  const [errorDeBusqueda, setErrorDeBusqueda] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const enviando = useRef(false);
  // Fijo al abrir: un reenvío del mismo formulario es la misma línea para el servidor.
  const clienteUuid = useRef(crypto.randomUUID());
  const primero = useRef<HTMLInputElement>(null);

  useEffect(() => {
    primero.current?.focus();
  }, [form.modo]);

  // El buscador: espera a que se deje de teclear y solo vale la última respuesta.
  const ultima = useRef(0);
  const buscando = form.modo === "catalogo" && elegido === null;
  useEffect(() => {
    if (!buscando) return;
    const esta = ++ultima.current;
    const espera = window.setTimeout(() => {
      buscarEnElCatalogo(q)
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

  const cambiar = <K extends keyof FormularioDeRepuesto>(c: K, valor: FormularioDeRepuesto[K]) =>
    setForm((f) => ({ ...f, [c]: valor }));
  const elegir = (item: ItemDelCatalogo | null) => {
    setElegido(item);
    setForm((f) => ({ ...f, repuestoId: item ? String(item.id) : "" }));
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando.current) return;
    const problema = problemaDelRepuesto(form);
    if (problema) return setError(problema);
    setError(null);
    enviando.current = true;
    setGuardando(true);
    try {
      await anotarRepuestoDeOrden(ordenId, cuerpoDelRepuesto(clienteUuid.current, form));
      onAnotado();
    } catch (err) {
      const mensaje = err instanceof Error ? err.message : "No se pudo anotar el repuesto.";
      setError(mensaje);
      // Sin señal no hay nada que releer.
      if (!(err instanceof Error && err.cause instanceof TypeError)) onRechazado(mensaje);
    } finally {
      enviando.current = false;
      setGuardando(false);
    }
  };

  const sinStock = elegido !== null && elegido.stock <= 0;
  return (
    <form
      onSubmit={enviar}
      noValidate
      aria-label="Agregar repuesto"
      className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
    >
      {conAlmacen ? (
        <div className="flex gap-2" role="group" aria-label="De dónde sale el repuesto">
          <button
            type="button"
            aria-pressed={form.modo === "catalogo"}
            onClick={() => cambiar("modo", "catalogo")}
            className={pestana(form.modo === "catalogo")}
          >
            Del catálogo
          </button>
          <button
            type="button"
            aria-pressed={form.modo === "libre"}
            onClick={() => cambiar("modo", "libre")}
            className={pestana(form.modo === "libre")}
          >
            Escribirlo
          </button>
        </div>
      ) : (
        <p className="text-xs text-slate-600">
          Esta empresa no tiene Almacén: el repuesto se anota escrito y no mueve ningún stock.
        </p>
      )}

      {form.modo === "catalogo" ? (
        elegido ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white p-3">
            <div className="min-w-0 text-sm">
              <b className="block break-words text-slate-900">
                {elegido.codigo} · {elegido.nombre}
              </b>
              <span className="text-xs text-slate-600">
                Stock {elegido.stock}
                {elegido.precio > 0
                  ? ` · ${soles(elegido.precio)} c/u`
                  : " · sin precio en el catálogo"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => elegir(null)}
              className="min-h-[44px] shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 sm:min-h-9"
            >
              Cambiar
            </button>
          </div>
        ) : (
          <div>
            <label className={etiqueta}>
              Buscar en el catálogo
              <span className="relative block">
                <Search
                  size={16}
                  aria-hidden
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  ref={primero}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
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
                aria-label="Resultados del catálogo"
                className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white"
              >
                {resultado.length === 0 && (
                  <li className="p-3 text-sm text-slate-500">
                    Nada coincide.{" "}
                    <button
                      type="button"
                      onClick={() => cambiar("modo", "libre")}
                      className="font-semibold underline"
                    >
                      Escribirlo
                    </button>
                  </li>
                )}
                {resultado.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => elegir(r)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                    >
                      <span className="min-w-0 break-words">
                        <b className="text-slate-900">{r.codigo}</b> · {r.nombre}
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">
                        {r.stock <= 0 ? "sin stock" : `stock ${r.stock}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      ) : (
        <label className={etiqueta}>
          Repuesto
          <input
            ref={primero}
            value={form.descripcion}
            onChange={(e) => cambiar("descripcion", e.target.value)}
            maxLength={200}
            placeholder="Ej. Filtro de aire grande"
            className={campo}
          />
        </label>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={etiqueta}>
          Cantidad
          <input
            value={form.cantidad}
            onChange={(e) => cambiar("cantidad", e.target.value)}
            inputMode="numeric"
            className={campo}
          />
        </label>
        <label className={etiqueta}>
          Precio por unidad (opcional)
          <input
            value={form.precio}
            onChange={(e) => cambiar("precio", e.target.value)}
            inputMode="decimal"
            placeholder="S/"
            className={campo}
          />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        {form.modo === "catalogo"
          ? "Sin precio, se usa el del catálogo al cerrar la orden (si lo tiene). El stock se descuenta al cerrarla."
          : "Sin precio queda «sin precio» en el costo de la orden."}
      </p>
      {sinStock && (
        <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          Este repuesto figura sin stock. Se anota igual y, al cerrar la orden, quedará «usado sin
          stock»: es normal mientras no se cargue el inventario.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancelar}
          className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 sm:min-h-10"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={guardando}
          className="min-h-[44px] rounded-lg bg-[#a3e635] px-4 text-sm font-semibold text-black hover:bg-[#bef264] disabled:opacity-60 sm:min-h-10"
        >
          {guardando ? "Anotando…" : "Anotar repuesto"}
        </button>
      </div>
    </form>
  );
}
