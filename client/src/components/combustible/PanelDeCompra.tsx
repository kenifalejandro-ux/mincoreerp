// El detalle de una compra de cisterna en «Gestión de operaciones»: mientras viene en camino, el dibujo de la cisterna
// con lo que dice el documento; siempre, lo que se anotó al registrarla.
import { Ban, Check, Play, Truck } from "lucide-react";

import { cantidadDe, fechaDeDia, TONO_DE_COMPRA } from "./comprasCisternaFormato";
import {
  diasParaLaLlegada,
  ETIQUETA_COMBUSTIBLE,
  ETIQUETA_DOCUMENTO,
  ETIQUETA_ESTADO,
  hoyEnLima,
  textoDeLosDias,
} from "./comprasCisternaLogica";
import type { CompraDeCisterna } from "./comprasCisternaTipos";
import TarjetaCompraPorLlegar from "./TarjetaCompraPorLlegar";
import {
  CabeceraDeFicha,
  CajaDeDatos,
  CLASE_ACCION_PRINCIPAL,
  CLASE_ACCION_SECUNDARIA,
} from "../operaciones/Ficha";
import Insignia from "../operaciones/Insignia";
import PanelDeDetalle from "../proveedores/PanelDeDetalle";

export default function PanelDeCompra({
  c,
  puedeRecibir,
  puedeGestionar,
  trabajando,
  error,
  onRecibir,
  onHabilitar,
  onAnular,
  onCerrar,
}: {
  c: CompraDeCisterna;
  puedeRecibir: boolean;
  puedeGestionar: boolean;
  trabajando: boolean;
  error: string | null;
  onRecibir: (c: CompraDeCisterna) => void;
  onHabilitar: (c: CompraDeCisterna) => void;
  onAnular: (c: CompraDeCisterna) => void;
  onCerrar: () => void;
}) {
  const pendiente = c.estado === "registrada" || c.estado === "por_llegar";
  const dias = diasParaLaLlegada(c.llegada_estimada, hoyEnLima());
  const documento = `${ETIQUETA_DOCUMENTO[c.tipo_documento]} ${c.numero_documento}`;
  const transporte = c.transportista
    ? `${c.transportista}${c.transportista_ruc ? ` · RUC ${c.transportista_ruc}` : ""}`
    : null;

  return (
    <PanelDeDetalle
      oscuro
      etiqueta="Detalle de la compra"
      titulo="Compra de cisterna"
      onCerrar={onCerrar}
    >
      <div className="flex flex-col gap-5">
        <CabeceraDeFicha
          Icono={Truck}
          titulo={c.proveedor}
          estado={
            <Insignia oscuro tono={TONO_DE_COMPRA[c.estado]}>
              {ETIQUETA_ESTADO[c.estado]}
            </Insignia>
          }
          detalle={`${documento} · ${ETIQUETA_COMBUSTIBLE[c.tipo_combustible]}`}
          acciones={
            pendiente && (
              <>
                {c.estado === "por_llegar" && puedeRecibir && (
                  <button
                    type="button"
                    className={CLASE_ACCION_PRINCIPAL}
                    onClick={() => onRecibir(c)}
                  >
                    <Check size={16} /> Registrar recepción
                  </button>
                )}
                {c.estado === "registrada" && puedeGestionar && (
                  <button
                    type="button"
                    disabled={trabajando}
                    className={CLASE_ACCION_PRINCIPAL}
                    onClick={() => onHabilitar(c)}
                  >
                    <Play size={16} /> Habilitar a la cancha
                  </button>
                )}
                {puedeGestionar && (
                  <button
                    type="button"
                    disabled={trabajando}
                    className={CLASE_ACCION_SECUNDARIA}
                    onClick={() => onAnular(c)}
                  >
                    <Ban size={16} /> Anular
                  </button>
                )}
              </>
            )
          }
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-amber-300">
            {error}
          </p>
        )}
        {pendiente && (
          <TarjetaCompraPorLlegar
            c={c}
            sinCabecera
            puedeRecibir={false}
            puedeGestionar={false}
            onRecibir={onRecibir}
            onCambio={() => {}}
          />
        )}
        <CajaDeDatos
          titulo="Registro de la compra"
          datos={[
            ["Documento", documento],
            [
              "Cantidad",
              `${cantidadDe(c.cantidad_facturada)} ${c.unidad} · ${ETIQUETA_COMBUSTIBLE[c.tipo_combustible]}`,
            ],
            [
              "Llegada a planta",
              `${fechaDeDia(c.llegada_estimada)}${pendiente ? ` · ${textoDeLosDias(dias)}` : ""}`,
            ],
            // Mientras viene en camino, la emisión y el transporte ya están en la tarjeta de arriba.
            ...(pendiente ? [] : ([["Emisión", fechaDeDia(c.fecha_compra)]] as [string, string][])),
            ...(!pendiente && transporte
              ? ([["Empresa de transporte", transporte]] as [string, string][])
              : []),
          ]}
        />
        {c.estado === "anulada" && c.motivo_anulacion && (
          <p className="text-xs text-red-400">Motivo: {c.motivo_anulacion}</p>
        )}
        {c.estado === "recibida" && c.recepcion_id && (
          <p className="text-xs text-[#bef264]">Se descargó en la recepción #{c.recepcion_id}.</p>
        )}
      </div>
    </PanelDeDetalle>
  );
}
