// client/src/components/combustible/PreciosVistaOperaciones.tsx
//
// Precios dentro de «Gestión de operaciones», con el formato de la maqueta: fondo claro y UNA fila por precio cargado
// (vigente, programado, anterior o anulado). Los datos, los permisos y las ventanas para cargar o anular son los de
// PreciosPagina: aquí solo se dibuja.
import { Ban, Pencil, Plus } from "lucide-react";

import {
  DIAS_PRECIO_VIEJO,
  UNIDAD_PRECIO,
  anterior,
  diasDesde,
  textoVariacion,
  variacionPct,
  vigente,
} from "./preciosUnificados";
import type { EntradaPrecio, FilaPrecio, ProductoPrecio, TipoPrecio } from "./preciosUnificados";
import { irAGestionDeProveedores } from "./proveedoresEnEcosistema";
import Encabezado from "../operaciones/Encabezado";

type Estado = "vigente" | "sin precio" | "programado" | "anterior" | "anulado";

/** Lo que rige va primero; la historia, al final. */
const ORDEN: Record<Estado, number> = {
  vigente: 0,
  "sin precio": 1,
  programado: 2,
  anterior: 3,
  anulado: 4,
};

const TONO: Record<Estado, string> = {
  vigente: "bg-emerald-50 text-emerald-700",
  "sin precio": "bg-amber-50 text-amber-700",
  programado: "bg-sky-50 text-sky-700",
  anterior: "bg-slate-100 text-slate-600",
  anulado: "bg-red-50 text-red-700",
};

const fmtPrecio = (n: number) => `S/ ${n.toFixed(2)}`;
const fmtFecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" });

const CLASE_CAMPO =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-[#84a11a]";

interface Props {
  /** Los tanques y proveedores que pasan los filtros. */
  filas: FilaPrecio[];
  hayFilas: boolean;
  ahora: number;
  soloVentaInterna: boolean;
  puedeCombustible: boolean;
  puedeUrea: boolean;
  hayEscritura: boolean;
  escribeFila: (f: FilaPrecio) => boolean;
  /** Lo último que puso el grifero en un vale de cada tanque. */
  ultimoGrifero: Map<number, { precio_unitario: string }>;
  fallos: string[];
  reintentar: () => void;
  aviso: string | null;
  sinPrecio: number;
  soloSin: boolean;
  verSoloSin: () => void;
  producto: "todos" | ProductoPrecio;
  elegirProducto: (p: "todos" | ProductoPrecio) => void;
  tipo: "todos" | TipoPrecio;
  elegirTipo: (t: "todos" | TipoPrecio) => void;
  busca: string;
  buscar: (texto: string) => void;
  nuevo: () => void;
  cambiar: (f: FilaPrecio) => void;
  anular: (f: FilaPrecio, e: EntradaPrecio) => void;
}

export default function PreciosVistaOperaciones(p: Props) {
  const registros = p.filas
    .flatMap((fila) => {
      const rige = vigente(fila, p.ahora);
      const cargados = fila.entradas.map((entrada) => {
        const estado: Estado = entrada.anulado
          ? "anulado"
          : rige?.id === entrada.id
            ? "vigente"
            : new Date(entrada.desde).getTime() > p.ahora
              ? "programado"
              : "anterior";
        return { fila, entrada: entrada as EntradaPrecio | null, estado };
      });
      return rige
        ? cargados
        : [{ fila, entrada: null, estado: "sin precio" as Estado }, ...cargados];
    })
    .sort(
      (a, b) =>
        ORDEN[a.estado] - ORDEN[b.estado] ||
        (a.estado === "anterior" || a.estado === "anulado"
          ? new Date(b.entrada!.desde).getTime() - new Date(a.entrada!.desde).getTime()
          : 0)
    );

  return (
    <div className="space-y-4">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Precios"
        detalle={
          p.soloVentaInterna
            ? "Venta interna: precio al que se despacha desde cada tanque hacia las flotas."
            : "Venta interna: precio al que se despacha desde cada tanque hacia las flotas. Compra a un proveedor de ruta. Urea: precio por envase de cada proveedor, para la entrada al almacén y la compra en ruta."
        }
        accion={
          p.hayEscritura && (
            <button
              type="button"
              onClick={p.nuevo}
              className="flex items-center gap-2 rounded-lg bg-[#BADC1E] px-4 py-2 text-sm font-bold text-[#0D1719] hover:brightness-105"
            >
              <Plus className="h-4 w-4" /> Nuevo precio
            </button>
          )
        }
      />

      {p.soloVentaInterna && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600"
        >
          <span>
            Los precios de proveedores se cargan en{" "}
            <b className="text-slate-800">Gestión de proveedores → Gestión comercial</b>.
          </span>
          <button
            type="button"
            onClick={() => irAGestionDeProveedores("comercial")}
            className="font-bold text-[#4d7c0f] hover:underline"
          >
            Ir a Gestión comercial
          </button>
        </div>
      )}

      {p.fallos.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <span>
            No se pudo cargar {p.fallos.join(", ")}. Hasta que cargue, no se pueden cargar ni
            cambiar precios de ese producto.
          </span>
          <button type="button" onClick={p.reintentar} className="font-bold underline">
            Reintentar
          </button>
        </div>
      )}

      {p.aviso && (
        <div
          role="status"
          className="rounded-xl bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-700"
        >
          {p.aviso}
        </div>
      )}

      {p.sinPrecio > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <span>
            <strong>{p.sinPrecio} sin precio.</strong>{" "}
            {p.soloVentaInterna
              ? "Estos tanques no tienen precio de venta interna vigente."
              : "En compras en ruta el conductor tendrá que tipear el costo sin referencia y no habrá con qué compararlo."}
          </span>
          <button type="button" onClick={p.verSoloSin} className="font-bold underline">
            {p.soloSin ? "Ver todos" : "Ver solo esos"}
          </button>
        </div>
      )}

      <div
        className={`grid gap-3 ${p.soloVentaInterna ? "max-w-md" : "sm:grid-cols-2 lg:grid-cols-3"}`}
      >
        {!p.soloVentaInterna && (
          <>
            <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Producto
              <select
                value={p.producto}
                onChange={(e) => p.elegirProducto(e.target.value as "todos" | ProductoPrecio)}
                className={`${CLASE_CAMPO} font-normal normal-case tracking-normal`}
              >
                <option value="todos">Todos</option>
                {p.puedeCombustible && <option value="combustible">Combustible</option>}
                {p.puedeUrea && <option value="urea">Urea</option>}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Tipo
              <select
                value={p.tipo}
                onChange={(e) => p.elegirTipo(e.target.value as "todos" | TipoPrecio)}
                className={`${CLASE_CAMPO} font-normal normal-case tracking-normal`}
              >
                <option value="todos">Todos</option>
                <option value="interna">Venta interna</option>
                <option value="externa">Compra a proveedor</option>
              </select>
            </label>
          </>
        )}
        <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Buscar precio
          <input
            type="text"
            value={p.busca}
            onChange={(e) => p.buscar(e.target.value)}
            placeholder="Buscar tanque, proveedor o envase"
            className={`${CLASE_CAMPO} font-normal normal-case tracking-normal`}
          />
        </label>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[820px] border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 text-left text-[10px] font-bold uppercase tracking-widest text-slate-500">
              <th className="px-3 py-3">Producto</th>
              <th className="px-3 py-3">Tanque / proveedor</th>
              <th className="px-3 py-3">Tipo</th>
              <th className="px-3 py-3">Precio</th>
              <th className="px-3 py-3">Vigente desde</th>
              <th className="px-3 py-3">Estado</th>
              <th className="px-3 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="text-slate-700">
            {registros.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  {p.hayFilas
                    ? "No hay precios con ese filtro."
                    : "Todavía no hay tanques ni proveedores para ponerles precio."}
                </td>
              </tr>
            )}
            {registros.map(({ fila, entrada, estado }) => {
              const rige = estado === "vigente" || estado === "sin precio";
              const previo = entrada && !entrada.anulado ? anterior(fila, entrada) : null;
              const delta = previo ? variacionPct(entrada!.precio, previo.precio) : null;
              const grifero =
                estado === "vigente" && fila.producto === "combustible" && fila.tipo === "interna"
                  ? p.ultimoGrifero.get(fila.destinoId)
                  : undefined;
              const dias = entrada && estado === "vigente" ? diasDesde(entrada.desde, p.ahora) : 0;
              return (
                <tr
                  key={`${fila.clave}-${entrada?.id ?? "sin"}`}
                  className="border-t border-slate-200 align-top"
                >
                  <td className="px-3 py-3">
                    {fila.producto === "combustible" ? "Combustible" : "Urea"}
                    <span className="block text-xs text-slate-400">
                      {fila.detalle}
                      {entrada?.marca ? ` · ${entrada.marca}` : ""}
                    </span>
                  </td>
                  <td className="px-3 py-3 font-bold text-slate-900">{fila.destino}</td>
                  <td className="px-3 py-3">
                    {fila.tipo === "interna" ? "Venta interna" : "Compra a proveedor"}
                  </td>
                  <td className="px-3 py-3">
                    {entrada ? (
                      <>
                        <b
                          className={
                            entrada.anulado ? "text-slate-400 line-through" : "text-slate-900"
                          }
                        >
                          {fmtPrecio(entrada.precio)}
                        </b>
                        <span className="block text-xs text-slate-400">
                          por {UNIDAD_PRECIO[fila.producto]}
                          {delta !== null && ` · ${textoVariacion(delta)}`}
                        </span>
                        {grifero && (
                          <span className="block text-xs text-slate-500">
                            Último del grifero: {fmtPrecio(Number(grifero.precio_unitario))}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {entrada ? fmtFecha(entrada.desde) : "—"}
                    {entrada && (
                      <span className="block text-xs text-slate-400">
                        {entrada.por ?? "—"}
                        {estado === "vigente" && (
                          <span
                            className={
                              dias > DIAS_PRECIO_VIEJO ? "font-semibold text-amber-600" : ""
                            }
                          >
                            {" "}
                            · hace {dias} {dias === 1 ? "día" : "días"}
                          </span>
                        )}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${TONO[estado]}`}
                    >
                      {estado === "sin precio" ? "Sin precio" : estado}
                    </span>
                    {entrada?.anulado && (
                      <span className="mt-1 block text-xs text-slate-500">
                        Motivo: {entrada.anuladaMotivo ?? "—"}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {p.escribeFila(fila) && (
                      <div className="flex items-center justify-end gap-1">
                        {rige && (
                          <button
                            type="button"
                            onClick={() => p.cambiar(fila)}
                            aria-label={entrada ? "Cambiar precio" : "Cargar precio"}
                            title={entrada ? "Cambiar precio" : "Cargar precio"}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        {entrada && !entrada.anulado && (
                          <button
                            type="button"
                            onClick={() => p.anular(fila, entrada)}
                            aria-label="Anular"
                            title="Anular"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Ban className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
