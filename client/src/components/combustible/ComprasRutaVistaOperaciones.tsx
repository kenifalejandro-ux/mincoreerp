// client/src/components/combustible/ComprasRutaVistaOperaciones.tsx
//
// El historial de compras en ruta como se ve en «Gestión de operaciones» (maqueta): pestañas por producto, las
// fechas y una tabla con el estado de la foto y sus acciones. Solo dibuja: los datos, la subida de la foto, la
// ventana de reemplazo y los permisos son de HistorialComprasRuta.
import { Eye, Upload } from "lucide-react";
import type { ReactNode } from "react";

import { QueSeCompro, TotalDeBoleta } from "./CeldasDeBoleta";
import { urlDeLaFoto, type Boleta, type ProductoDelHistorial } from "./comprasRutaBoleta";
import PendientesDeEnvio from "./PendientesDeEnvio";
import {
  CLASE_BOTON,
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_FILA,
  CLASE_ROTULO,
  CLASE_TARJETA,
} from "../operaciones/estilos";

const CELDA = "px-3 py-3 text-sm text-slate-700";
const ICONO =
  "flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-within:outline-2 focus-within:outline-[#84a11a]";

function EstadoDeLaFoto({ conFoto }: { conFoto: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${
        conFoto ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${conFoto ? "bg-emerald-600" : "bg-amber-600"}`} />
      {conFoto ? "Con foto" : "Sin foto"}
    </span>
  );
}

export default function ComprasRutaVistaOperaciones({
  pestanas,
  producto,
  onProducto,
  desde,
  hasta,
  onDesde,
  onHasta,
  onConsultar,
  cargando,
  boletas,
  aviso,
  error,
  puedeSubir,
  onAdjuntar,
  onReemplazar,
  ventana,
}: {
  /** Vacía para quien compra un solo producto: no hay nada que separar. */
  pestanas: { valor: ProductoDelHistorial; etiqueta: string }[];
  producto: ProductoDelHistorial;
  onProducto: (p: ProductoDelHistorial) => void;
  desde: string;
  hasta: string;
  onDesde: (v: string) => void;
  onHasta: (v: string) => void;
  onConsultar: () => void;
  cargando: boolean;
  boletas: Boleta[];
  aviso: string | null;
  error: string | null;
  puedeSubir: boolean;
  onAdjuntar: (b: Boleta, archivo: File | undefined) => void;
  onReemplazar: (b: Boleta) => void;
  ventana: ReactNode;
}) {
  return (
    <div className="space-y-3">
      {pestanas.length > 0 && (
        <div
          className="flex gap-1 border-b border-slate-200"
          role="tablist"
          aria-label="Compras por producto"
        >
          {pestanas.map((p) => (
            <button
              key={p.valor}
              type="button"
              role="tab"
              aria-selected={producto === p.valor}
              onClick={() => onProducto(p.valor)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${
                producto === p.valor
                  ? "border-[#84a11a] text-[#5c7a0d]"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              {p.etiqueta}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className={`${CLASE_ROTULO} min-w-48 flex-1`}>
          Desde
          <input
            type="date"
            value={desde}
            onChange={(e) => onDesde(e.target.value)}
            className={CLASE_CAMPO}
          />
        </label>
        <label className={`${CLASE_ROTULO} min-w-48 flex-1`}>
          Hasta
          <input
            type="date"
            value={hasta}
            onChange={(e) => onHasta(e.target.value)}
            className={CLASE_CAMPO}
          />
        </label>
        <button type="button" onClick={onConsultar} disabled={cargando} className={CLASE_BOTON}>
          Consultar
        </button>
        <span className="pb-3 text-xs text-slate-500">
          {boletas.length} {boletas.length === 1 ? "boleta" : "boletas"}
        </span>
      </div>

      {aviso && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
        >
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className={CLASE_TARJETA}>
        <PendientesDeEnvio ambito="compras" />
        <div className="overflow-x-auto">
          {cargando ? (
            <p className="py-10 text-center text-sm text-slate-500">Cargando historial...</p>
          ) : boletas.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              {producto === "todas"
                ? "Todavía no hay compras en ruta registradas."
                : `Todavía no hay compras en ruta con ${producto === "urea" ? "urea" : "combustible"}.`}
            </p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={CLASE_CABECERA}>
                  <th className="px-3 py-2">Comprobante</th>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Proveedor</th>
                  <th className="px-3 py-2">Unidad</th>
                  <th className="px-3 py-2">Qué se compró</th>
                  <th className="px-3 py-2">Total</th>
                  <th className="px-3 py-2">Foto</th>
                  <th className="px-3 py-2 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {boletas.map((b) => {
                  const nombre = `${b.comprobante_tipo === "factura" ? "Factura" : "Boleta"} ${b.comprobante_numero}`;
                  const completa = b.con_foto === b.despachos;
                  const urlFoto = urlDeLaFoto(b);
                  const verFoto = completa && urlFoto;
                  return (
                    <tr key={b.clave} className={CLASE_FILA}>
                      <td className="px-3 py-3 text-sm font-bold text-slate-900">{nombre}</td>
                      <td className={CELDA}>
                        {new Date(b.despachado_en).toLocaleString("es-PE", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className={CELDA}>
                        {b.proveedor ?? "—"}
                        {b.proveedor_no_registrado && (
                          <span className="ml-2 rounded-full border border-slate-300 px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            no registrado
                          </span>
                        )}
                      </td>
                      <td className={CELDA}>
                        {b.placa_codigo ?? "—"}
                        {b.registrado_por && (
                          <span className="block text-xs text-slate-400">{b.registrado_por}</span>
                        )}
                      </td>
                      <td className={CELDA}>
                        <QueSeCompro b={b} />
                      </td>
                      <td className={`${CELDA} whitespace-nowrap tabular-nums`}>
                        <TotalDeBoleta b={b} />
                      </td>
                      <td className={CELDA}>
                        <EstadoDeLaFoto conFoto={completa} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1">
                          {verFoto && (
                            <button
                              type="button"
                              onClick={() => window.open(urlFoto, "_blank")}
                              aria-label={`Ver comprobante de ${nombre}`}
                              title="Ver comprobante"
                              className={ICONO}
                            >
                              <Eye size={16} />
                            </button>
                          )}
                          {verFoto && puedeSubir && (
                            <button
                              type="button"
                              onClick={() => onReemplazar(b)}
                              aria-label={`Reemplazar comprobante de ${nombre}`}
                              title="Reemplazar"
                              className={ICONO}
                            >
                              <Upload size={16} />
                            </button>
                          )}
                          {!verFoto && puedeSubir && (
                            <label title="Subir foto" className={ICONO}>
                              <Upload size={16} />
                              <input
                                type="file"
                                accept="image/jpeg,image/png,application/pdf"
                                aria-label={`Subir foto de ${nombre}`}
                                className="sr-only"
                                onChange={(e) => {
                                  const archivo = e.target.files?.[0];
                                  e.target.value = "";
                                  onAdjuntar(b, archivo);
                                }}
                              />
                            </label>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {ventana}
    </div>
  );
}
