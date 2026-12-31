// client/src/components/combustible/RecepcionesVistaOperaciones.tsx
//
// La pestaña «Recepciones» de Cisternas dentro de «Gestión de operaciones», como en la maqueta. Los datos, los filtros y
// la anulación son los de RecepcionesCisterna: aquí solo se dibuja.
import { Ban, Eye, Truck } from "lucide-react";
import { useState } from "react";

import { fechaCorta } from "./comprasCisternaFormato";
import {
  diferenciaDeLaRecepcion,
  estadoDeRecepcion,
  ETIQUETA_ESTADO_RECEPCION,
  totalEntregadoDeLaRecepcion,
  type EstadoDeRecepcion,
  type FiltroDeEstadoRecepcion,
  type RecepcionDeLista,
} from "./recepcionesCisternaLogica";
import BotonIcono from "../operaciones/BotonIcono";
import {
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_ROTULO,
  CLASE_TARJETA,
  SOLO_PANTALLA_ANCHA,
  SOLO_SIN_PANTALLA_ANCHA,
} from "../operaciones/estilos";
import { CabeceraDeFicha, CajaDeDatos, CLASE_ACCION_SECUNDARIA } from "../operaciones/Ficha";
import Insignia, { type Tono } from "../operaciones/Insignia";
import PanelDeDetalle from "../proveedores/PanelDeDetalle";

const TONO: Record<EstadoDeRecepcion, Tono> = {
  anulada: "mal",
  validada: "bien",
  por_validar: "aviso",
  registrada: "neutro",
};

const DOCUMENTO: Record<string, string> = { factura: "Factura", guia_remision: "Guía" };

const numero = (n: string | number) =>
  Number(n).toLocaleString("es-PE", { maximumFractionDigits: 3 });

const unidadDe = (r: RecepcionDeLista) => r.tanque_unidad ?? "gal";

const documentoDe = (r: RecepcionDeLista) =>
  r.numero_documento ? `${DOCUMENTO[r.tipo_documento ?? ""] ?? "Doc."} ${r.numero_documento}` : "—";

const repartoDe = (r: RecepcionDeLista) =>
  Number(r.cantidad_derivada) > 0
    ? `${numero(r.cantidad)} al tanque · ${numero(r.cantidad_derivada)} de sobrante`
    : null;

const cuandoDe = (r: RecepcionDeLista) =>
  `${fechaCorta(r.recibido_en)}, ${new Date(r.recibido_en).toLocaleTimeString("es-PE", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })}`;

export default function RecepcionesVistaOperaciones({
  recepciones,
  visibles,
  desde,
  onDesde,
  hasta,
  onHasta,
  estado,
  onEstado,
  error,
  onAnular,
}: {
  recepciones: RecepcionDeLista[] | null;
  visibles: RecepcionDeLista[];
  desde: string;
  onDesde: (v: string) => void;
  hasta: string;
  onHasta: (v: string) => void;
  estado: FiltroDeEstadoRecepcion;
  onEstado: (v: FiltroDeEstadoRecepcion) => void;
  error: string | null;
  onAnular: (r: RecepcionDeLista) => void;
}) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const detalle = recepciones?.find((r) => r.id === abierta);
  const difDelDetalle = detalle ? diferenciaDeLaRecepcion(detalle) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={CLASE_ROTULO}>
          Desde
          <input
            type="date"
            className={CLASE_CAMPO}
            value={desde}
            onChange={(e) => onDesde(e.target.value)}
          />
        </label>
        <label className={CLASE_ROTULO}>
          Hasta
          <input
            type="date"
            className={CLASE_CAMPO}
            value={hasta}
            onChange={(e) => onHasta(e.target.value)}
          />
        </label>
        <label className={CLASE_ROTULO}>
          Estado
          <select
            className={CLASE_CAMPO}
            value={estado}
            onChange={(e) => onEstado(e.target.value as FiltroDeEstadoRecepcion)}
          >
            <option value="todas">Todas</option>
            <option value="registrada">Registradas</option>
            <option value="por_validar">Por validar</option>
            <option value="validada">Validadas</option>
            <option value="anulada">Anuladas</option>
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-amber-700">
          {error}
        </p>
      )}
      {recepciones === null ? (
        !error && <p className="text-sm text-slate-500">Cargando recepciones...</p>
      ) : visibles.length === 0 ? (
        <p className={`${CLASE_TARJETA} p-10 text-center text-sm text-slate-500`}>
          No hay recepciones en este período con ese estado.
        </p>
      ) : (
        <div className={`overflow-x-auto ${CLASE_TARJETA}`}>
          <table className="w-full min-w-[880px] border-collapse text-sm">
            <thead>
              <tr className={CLASE_CABECERA}>
                <th className="px-3 py-3">Proveedor</th>
                <th className="px-3 py-3">Recepción</th>
                <th className="px-3 py-3">Documento</th>
                <th className={`px-3 py-3 ${SOLO_PANTALLA_ANCHA}`}>Tanque</th>
                <th className="px-3 py-3">Descargado</th>
                <th className="px-3 py-3">Contra el documento</th>
                <th className="px-3 py-3">Estado</th>
                <th className="px-3 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="text-slate-700">
              {visibles.map((r) => {
                const st = estadoDeRecepcion(r);
                const dif = diferenciaDeLaRecepcion(r);
                const ver = () => setAbierta(r.id);
                return (
                  <tr
                    key={r.id}
                    aria-label={`Recepción ${r.id}`}
                    className="cursor-pointer border-t border-slate-200 align-middle hover:bg-slate-50"
                    onClick={ver}
                  >
                    <td className="px-3 py-3">
                      <b className="text-slate-900">{r.grifo_nombre}</b>
                    </td>
                    <td className="px-3 py-3">
                      #{r.id}
                      <span className="block text-xs text-slate-500">{cuandoDe(r)}</span>
                    </td>
                    <td className="px-3 py-3">
                      {documentoDe(r)}
                      <span className={`block text-xs text-slate-500 ${SOLO_SIN_PANTALLA_ANCHA}`}>
                        {r.tanque_nombre}
                      </span>
                    </td>
                    <td className={`px-3 py-3 ${SOLO_PANTALLA_ANCHA}`}>{r.tanque_nombre ?? "—"}</td>
                    <td className="px-3 py-3">
                      {numero(totalEntregadoDeLaRecepcion(r))} {unidadDe(r)}
                      {repartoDe(r) && (
                        <span className="block text-xs text-slate-500">{repartoDe(r)}</span>
                      )}
                    </td>
                    <td className={`px-3 py-3 ${dif?.fuera ? "font-bold text-red-600" : ""}`}>
                      {dif ? dif.texto : "sin compra"}
                    </td>
                    <td className="px-3 py-3">
                      <Insignia tono={TONO[st]}>{ETIQUETA_ESTADO_RECEPCION[st]}</Insignia>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <BotonIcono nombre="Ver detalle" Icono={Eye} onClick={ver} />
                      {st !== "anulada" && (
                        <BotonIcono nombre="Anular" Icono={Ban} onClick={() => onAnular(r)} />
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
        <PanelDeDetalle
          oscuro
          etiqueta="Detalle de la recepción"
          titulo="Recepción"
          onCerrar={() => setAbierta(null)}
        >
          <div className="flex flex-col gap-5">
            <CabeceraDeFicha
              Icono={Truck}
              titulo={detalle.grifo_nombre}
              estado={
                <Insignia oscuro tono={TONO[estadoDeRecepcion(detalle)]}>
                  {ETIQUETA_ESTADO_RECEPCION[estadoDeRecepcion(detalle)]}
                </Insignia>
              }
              detalle={`Recepción #${detalle.id} · ${cuandoDe(detalle)}`}
              acciones={
                !detalle.anulada_en && (
                  <button
                    type="button"
                    className={CLASE_ACCION_SECUNDARIA}
                    onClick={() => {
                      setAbierta(null);
                      onAnular(detalle);
                    }}
                  >
                    <Ban size={16} /> Anular
                  </button>
                )
              }
            />
            <CajaDeDatos
              titulo="Registro de la recepción"
              datos={[
                ["Recepción", `#${detalle.id} · ${cuandoDe(detalle)}`],
                ["Documento", documentoDe(detalle)],
                ["Tanque", detalle.tanque_nombre ?? "—"],
                [
                  "Descargado",
                  `${numero(totalEntregadoDeLaRecepcion(detalle))} ${unidadDe(detalle)}`,
                ],
                ...(repartoDe(detalle)
                  ? ([["Reparto", repartoDe(detalle)]] as [string, string][])
                  : []),
                [
                  "Contra el documento",
                  <span className={difDelDetalle?.fuera ? "font-bold text-red-400" : ""}>
                    {difDelDetalle ? difDelDetalle.texto : "sin compra"}
                  </span>,
                ],
              ]}
            />
            {detalle.anulada_en && (
              <p className="text-xs text-red-400">
                Anulada
                {detalle.anulada_por_nombre ? ` por ${detalle.anulada_por_nombre}` : ""}
                {detalle.motivo_anulacion ? `: ${detalle.motivo_anulacion}` : ""}
              </p>
            )}
          </div>
        </PanelDeDetalle>
      )}
    </div>
  );
}
