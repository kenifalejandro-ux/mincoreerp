// client/src/components/combustible/ComprasVistaOperaciones.tsx
//
// La pestaña «Compras» de Cisternas dentro de «Gestión de operaciones», como en la maqueta. Los datos y las acciones
// son los de ComprasCisterna: aquí solo se dibuja.
import { Ban, Eye, Play } from "lucide-react";
import { useState } from "react";

import { cantidadDe, fechaDeDia, TONO_DE_COMPRA } from "./comprasCisternaFormato";
import {
  diasParaLaLlegada,
  ETIQUETA_COMBUSTIBLE,
  ETIQUETA_DOCUMENTO,
  ETIQUETA_ESTADO,
  hoyEnLima,
  textoDeLosDias,
  type FiltroDeEstado,
} from "./comprasCisternaLogica";
import type { CompraDeCisterna } from "./comprasCisternaTipos";
import PanelDeCompra from "./PanelDeCompra";
import BotonIcono from "../operaciones/BotonIcono";
import {
  CLASE_BOTON,
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_ROTULO,
  CLASE_TARJETA,
  SOLO_PANTALLA_ANCHA,
} from "../operaciones/estilos";
import Insignia from "../operaciones/Insignia";

export default function ComprasVistaOperaciones({
  compras,
  visibles,
  estado,
  onEstado,
  proveedores,
  proveedor,
  onProveedor,
  tolerancia,
  onTolerancia,
  onGuardarTolerancia,
  puedeFijarTolerancia,
  mensaje,
  error,
  trabajando,
  puedeRecibir,
  onRecibir,
  onHabilitar,
  onAnular,
}: {
  compras: CompraDeCisterna[] | null;
  visibles: CompraDeCisterna[];
  estado: FiltroDeEstado;
  onEstado: (v: FiltroDeEstado) => void;
  proveedores: { valor: string; nombre: string }[];
  proveedor: string;
  onProveedor: (v: string) => void;
  tolerancia: string;
  onTolerancia: (v: string) => void;
  onGuardarTolerancia: () => void;
  puedeFijarTolerancia: boolean;
  mensaje: string | null;
  error: string | null;
  trabajando: string | null;
  puedeRecibir: boolean;
  onRecibir: (c: CompraDeCisterna) => void;
  onHabilitar: (c: CompraDeCisterna) => void;
  onAnular: (c: CompraDeCisterna) => void;
}) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const hoy = hoyEnLima();
  const detalle = compras?.find((c) => c.id === abierta);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={CLASE_ROTULO}>
          Estado
          <select
            className={CLASE_CAMPO}
            value={estado}
            onChange={(e) => onEstado(e.target.value as FiltroDeEstado)}
          >
            <option value="pendientes">Por recibir</option>
            <option value="recibidas">Recibidas</option>
            <option value="anuladas">Anuladas</option>
            <option value="todas">Todas</option>
          </select>
        </label>
        <label className={CLASE_ROTULO}>
          Proveedor
          <select
            className={CLASE_CAMPO}
            value={proveedor}
            onChange={(e) => onProveedor(e.target.value)}
          >
            <option value="">Todos</option>
            {proveedores.map((p) => (
              <option key={p.valor} value={p.valor}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <div className={CLASE_ROTULO}>
          <label htmlFor="compras-tolerancia">Tolerancia de diferencia (gal)</label>
          <div className="flex gap-2">
            <input
              id="compras-tolerancia"
              type="number"
              min={0}
              step="0.5"
              disabled={!puedeFijarTolerancia}
              className={`${CLASE_CAMPO} disabled:bg-slate-50`}
              value={tolerancia}
              onChange={(e) => onTolerancia(e.target.value)}
            />
            {puedeFijarTolerancia && (
              <button
                type="button"
                onClick={onGuardarTolerancia}
                className={`${CLASE_BOTON} normal-case tracking-normal`}
              >
                Guardar
              </button>
            )}
          </div>
        </div>
      </div>
      {mensaje && (
        <p role="status" className="text-sm font-medium text-emerald-700">
          {mensaje}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-amber-700">
          {error}
        </p>
      )}
      {compras === null ? (
        !error && <p className="text-sm text-slate-500">Cargando compras...</p>
      ) : visibles.length === 0 ? (
        <p className={`${CLASE_TARJETA} p-10 text-center text-sm text-slate-500`}>
          {compras.length === 0
            ? "Todavía no registraste ninguna compra de cisterna."
            : "Ninguna compra coincide con el filtro."}
        </p>
      ) : (
        <div className={`overflow-x-auto ${CLASE_TARJETA}`}>
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead>
              <tr className={CLASE_CABECERA}>
                <th className="px-3 py-3">Proveedor</th>
                <th className="px-3 py-3">Documento</th>
                <th className="px-3 py-3">Cantidad</th>
                <th className={`px-3 py-3 ${SOLO_PANTALLA_ANCHA}`}>Emisión</th>
                <th className="px-3 py-3">Llegada a planta</th>
                <th className="px-3 py-3">Estado</th>
                <th className="px-3 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="text-slate-700">
              {visibles.map((c) => {
                const pendiente = c.estado === "registrada" || c.estado === "por_llegar";
                const ver = () => setAbierta(c.id);
                return (
                  <tr
                    key={c.id}
                    aria-label={`Compra ${c.numero_documento}`}
                    className="cursor-pointer border-t border-slate-200 align-middle hover:bg-slate-50"
                    onClick={ver}
                  >
                    <td className="px-3 py-3">
                      <b className="text-slate-900">{c.proveedor}</b>
                    </td>
                    <td className="px-3 py-3">
                      {ETIQUETA_DOCUMENTO[c.tipo_documento]} {c.numero_documento}
                    </td>
                    <td className="px-3 py-3">
                      {cantidadDe(c.cantidad_facturada)} {c.unidad}
                      <span className="block text-xs text-slate-500">
                        {ETIQUETA_COMBUSTIBLE[c.tipo_combustible]}
                      </span>
                    </td>
                    <td className={`px-3 py-3 ${SOLO_PANTALLA_ANCHA}`}>
                      {fechaDeDia(c.fecha_compra)}
                    </td>
                    <td className="px-3 py-3">
                      {fechaDeDia(c.llegada_estimada)}
                      {pendiente && (
                        <span className="block text-xs text-slate-500">
                          {textoDeLosDias(diasParaLaLlegada(c.llegada_estimada, hoy))}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Insignia tono={TONO_DE_COMPRA[c.estado]}>
                        {ETIQUETA_ESTADO[c.estado]}
                      </Insignia>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <BotonIcono nombre="Ver detalle" Icono={Eye} onClick={ver} />
                      {c.estado === "registrada" && (
                        <BotonIcono
                          nombre="Habilitar a la cancha"
                          Icono={Play}
                          disabled={trabajando === c.id}
                          onClick={() => onHabilitar(c)}
                        />
                      )}
                      {pendiente && (
                        <BotonIcono
                          nombre="Anular"
                          Icono={Ban}
                          disabled={trabajando === c.id}
                          onClick={() => onAnular(c)}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {detalle && (
        <PanelDeCompra
          c={detalle}
          puedeRecibir={puedeRecibir}
          puedeGestionar
          trabajando={trabajando === detalle.id}
          error={error}
          onRecibir={(c) => {
            setAbierta(null);
            onRecibir(c);
          }}
          onHabilitar={onHabilitar}
          onAnular={(c) => {
            setAbierta(null);
            onAnular(c);
          }}
          onCerrar={() => setAbierta(null)}
        />
      )}
    </div>
  );
}
