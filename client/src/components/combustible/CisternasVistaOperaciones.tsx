// client/src/components/combustible/CisternasVistaOperaciones.tsx
//
// Las Cisternas dentro de «Gestión de operaciones», con el formato de la maqueta: una tabla y el detalle en un panel.
// Los datos, los filtros, los permisos y las ventanas son los de CisternasPestana: aquí solo se dibuja. Fuera de
// Operaciones las Cisternas se ven como siempre.
import { ArrowRight, Check, ClipboardCheck, Eye, Play, Truck } from "lucide-react";
import { useState, type ReactNode } from "react";

import AnularCompraCisterna from "./AnularCompraCisterna";
import BotonRegistrarCompra from "./BotonRegistrarCompra";
import CisternaCapsula from "./CisternaCapsula";
import type { CisternaConSaldo, CisternaDeLista } from "./cisternasTipos";
import { habilitarCompra } from "./comprasCisternaApi";
import { cantidadDe, fechaCorta, fechaDeDia, TONO_DE_COMPRA } from "./comprasCisternaFormato";
import {
  diasParaLaLlegada,
  ETIQUETA_COMBUSTIBLE,
  ETIQUETA_DOCUMENTO,
  ETIQUETA_ESTADO,
  hoyEnLima,
  textoDeLosDias,
} from "./comprasCisternaLogica";
import type { CompraDeCisterna } from "./comprasCisternaTipos";
import { textoDelCierre, type FiltroEstado } from "./historialCisternas";
import {
  coloresDeLaCisterna,
  diasConSaldo,
  estadoDelPlazo,
  porcentajeDelNivel,
  textoDelPlazo,
  type EstadoDelPlazo,
} from "./nivelCisterna";
import PanelDeCompra from "./PanelDeCompra";
import TarjetaCisterna from "./TarjetaCisterna";
import BotonIcono from "../operaciones/BotonIcono";
import Encabezado from "../operaciones/Encabezado";
import {
  CLASE_BOTON,
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_ROTULO,
  CLASE_TARJETA,
} from "../operaciones/estilos";
import { CabeceraDeFicha, CLASE_ACCION_PRINCIPAL } from "../operaciones/Ficha";
import Insignia from "../operaciones/Insignia";
import PanelDeDetalle from "../proveedores/PanelDeDetalle";

export type VistaDeCisternas = "saldo" | "historial" | "compras" | "recepciones";

const DETALLE_DE_VISTA: Record<VistaDeCisternas, string> = {
  saldo: "Las cisternas que vienen en camino y las que tienen combustible por repartir",
  historial: "Las cisternas que ya se vaciaron y las de una recepción anulada",
  compras: "Lo que compraste y viene en camino: registra la compra y habilítala a la cancha",
  recepciones:
    "Las descargas de combustible, también las anuladas, contra lo que decía el documento",
};

const referenciaDe = (c: CisternaDeLista) =>
  `${fechaCorta(c.recibido_en)} · tanque ${c.tanque_codigo}`;

function estadoDeLaCisterna(c: CisternaDeLista, plazo: EstadoDelPlazo, oscuro = false) {
  if (c.estado !== "con_saldo") {
    return (
      <Insignia oscuro={oscuro} tono={c.estado === "anulada" ? "neutro" : "info"}>
        {c.estado === "anulada" ? "Anulada" : "Vaciada"}
      </Insignia>
    );
  }
  return (
    <Insignia
      oscuro={oscuro}
      tono={plazo === "vencido" ? "mal" : plazo === "por_vencer" ? "aviso" : "info"}
    >
      {plazo === "vencido" ? "Plazo vencido" : "Con saldo"}
    </Insignia>
  );
}

function Tabla({ columnas, children }: { columnas: string[]; children: ReactNode }) {
  return (
    <div className={`overflow-x-auto ${CLASE_TARJETA}`}>
      <table className="w-full min-w-[820px] border-collapse text-sm">
        <thead>
          <tr className={CLASE_CABECERA}>
            {columnas.map((c) => (
              <th key={c} className={`px-3 py-3 ${c === "Acciones" ? "text-right" : ""}`}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-slate-700">{children}</tbody>
      </table>
    </div>
  );
}

const FILA = "cursor-pointer border-t border-slate-200 align-middle hover:bg-slate-50";
const CELDA = "px-3 py-3";
const CHICO = "block text-xs text-slate-500";

const Vacio = ({ children }: { children: ReactNode }) => (
  <p className={`${CLASE_TARJETA} p-10 text-center text-sm text-slate-500`}>{children}</p>
);

type Abierto = { tipo: "compra" | "cisterna"; id: string } | null;

export default function CisternasVistaOperaciones({
  vista,
  onVista,
  cisternas,
  historial,
  visibles,
  pendientes,
  error,
  proveedores,
  proveedor,
  onProveedor,
  estado,
  onEstado,
  puedeRepartir,
  onRepartir,
  puedeGestionarCompras,
  puedeRecibir,
  puedeGestionarRecepciones,
  onRecibirCompra,
  onRecepcionSinCompra,
  onCambioCompras,
  onMensaje,
  otraVista,
}: {
  vista: VistaDeCisternas;
  onVista: (v: VistaDeCisternas) => void;
  cisternas: CisternaDeLista[] | null;
  historial: CisternaDeLista[] | null;
  /** El historial después de los filtros. */
  visibles: CisternaDeLista[];
  pendientes: CompraDeCisterna[];
  error: string | null;
  proveedores: { valor: string; nombre: string }[];
  proveedor: string;
  onProveedor: (v: string) => void;
  estado: FiltroEstado;
  onEstado: (v: FiltroEstado) => void;
  puedeRepartir: boolean;
  onRepartir: (c: CisternaConSaldo) => void;
  puedeGestionarCompras: boolean;
  puedeRecibir: boolean;
  puedeGestionarRecepciones: boolean;
  onRecibirCompra: (c: CompraDeCisterna) => void;
  onRecepcionSinCompra: () => void;
  onCambioCompras: () => void;
  onMensaje: (mensaje: string) => void;
  /** Las pestañas «Compras» y «Recepciones», que traen sus propios datos. */
  otraVista: ReactNode;
}) {
  const [abierto, setAbierto] = useState<Abierto>(null);
  const [anulando, setAnulando] = useState<CompraDeCisterna | null>(null);
  const [habilitando, setHabilitando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cerrar = () => {
    setAbierto(null);
    setAviso(null);
  };
  // Las ventanas de recepción, reparto y anulación no son del panel: se cierra antes de abrirlas.
  const repartir = (c: CisternaConSaldo) => {
    cerrar();
    onRepartir(c);
  };
  const recibir = (c: CompraDeCisterna) => {
    cerrar();
    onRecibirCompra(c);
  };
  const habilitar = async (c: CompraDeCisterna) => {
    setHabilitando(c.id);
    setAviso(null);
    const fallo = await habilitarCompra(c.id);
    setHabilitando(null);
    if (fallo) setAviso(fallo);
    else onCambioCompras();
  };

  const compraAbierta =
    abierto?.tipo === "compra" ? pendientes.find((c) => c.id === abierto.id) : undefined;
  const cisternaAbierta =
    abierto?.tipo === "cisterna"
      ? [...(cisternas ?? []), ...(historial ?? [])].find((c) => c.id === abierto.id)
      : undefined;

  const pestanias: [VistaDeCisternas, string][] = [
    ["saldo", `Cisternas${cisternas ? ` (${cisternas.length + pendientes.length})` : ""}`],
    ["historial", `Historial${historial ? ` (${historial.length})` : ""}`],
    ...(puedeGestionarCompras ? [["compras", "Compras"] as [VistaDeCisternas, string]] : []),
    ...(puedeGestionarRecepciones
      ? [["recepciones", "Recepciones"] as [VistaDeCisternas, string]]
      : []),
  ];
  const lista = vista === "saldo" ? cisternas : historial;

  return (
    <div className="flex flex-col gap-5">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Cisternas"
        detalle={DETALLE_DE_VISTA[vista]}
        accion={
          (puedeGestionarCompras || puedeRecibir) && (
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {puedeGestionarCompras && (
                <BotonRegistrarCompra
                  sobreClaro
                  onRegistrado={(mensaje) => {
                    onMensaje(mensaje);
                    onCambioCompras();
                  }}
                />
              )}
              {puedeRecibir && (
                <button type="button" onClick={onRecepcionSinCompra} className={CLASE_BOTON}>
                  <ClipboardCheck size={16} /> Recepción sin compra registrada
                </button>
              )}
            </div>
          )
        }
      />

      <div
        role="group"
        aria-label="Vista de cisternas"
        className="flex flex-wrap gap-6 border-b border-slate-200"
      >
        {pestanias.map(([valor, texto]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={vista === valor}
            onClick={() => onVista(valor)}
            className={`-mb-px border-b-2 px-1 pb-2.5 text-sm ${
              vista === valor
                ? "border-[#84a11a] font-bold text-[#4d7c0f]"
                : "border-transparent font-medium text-slate-500 hover:text-slate-900"
            }`}
          >
            {texto}
          </button>
        ))}
      </div>

      {otraVista ?? (
        <>
          {error && (
            <p role="alert" className="text-sm font-medium text-amber-700">
              {error}
              {lista ? " Lo que se ve es lo último que se supo." : ""}
            </p>
          )}
          {aviso && !abierto && (
            <p role="alert" className="text-sm font-medium text-amber-700">
              {aviso}
            </p>
          )}
          {vista === "historial" && historial && historial.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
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
              <label className={CLASE_ROTULO}>
                Estado
                <select
                  className={CLASE_CAMPO}
                  value={estado}
                  onChange={(e) => onEstado(e.target.value as FiltroEstado)}
                >
                  <option value="todas">Todas</option>
                  <option value="vaciada">Vaciadas</option>
                  <option value="anulada">Anuladas</option>
                </select>
              </label>
            </div>
          )}
          {lista === null ? (
            !error && <p className="text-sm text-slate-500">Cargando cisternas...</p>
          ) : vista === "saldo" ? (
            lista.length === 0 && pendientes.length === 0 ? (
              <Vacio>No hay cisternas con saldo ni por llegar.</Vacio>
            ) : (
              <Tabla
                columnas={[
                  "Proveedor",
                  "Referencia",
                  "Estado",
                  "Cantidad",
                  "Plazo / llegada",
                  "Acciones",
                ]}
              >
                {pendientes.map((c) => {
                  const dias = diasParaLaLlegada(c.llegada_estimada, hoyEnLima());
                  const ver = () => setAbierto({ tipo: "compra", id: c.id });
                  return (
                    <tr
                      key={`compra-${c.id}`}
                      aria-label={`Cisterna por llegar ${c.numero_documento}`}
                      className={FILA}
                      onClick={ver}
                    >
                      <td className={CELDA}>
                        <b className="text-slate-900">{c.proveedor}</b>
                        <span className={CHICO}>{ETIQUETA_COMBUSTIBLE[c.tipo_combustible]}</span>
                      </td>
                      <td className={CELDA}>
                        {ETIQUETA_DOCUMENTO[c.tipo_documento]} {c.numero_documento}
                      </td>
                      <td className={CELDA}>
                        <Insignia tono={TONO_DE_COMPRA[c.estado]}>
                          {ETIQUETA_ESTADO[c.estado]}
                        </Insignia>
                        <span className={CHICO}>
                          {c.estado === "por_llegar"
                            ? "según el documento"
                            : "aún no la ve la cancha"}
                        </span>
                      </td>
                      <td className={CELDA}>
                        <b>
                          {cantidadDe(c.cantidad_facturada)} {c.unidad}
                        </b>
                      </td>
                      <td className={CELDA}>
                        Llegada a planta: {fechaDeDia(c.llegada_estimada)}
                        <span className={CHICO}>{textoDeLosDias(dias)}</span>
                      </td>
                      <td className={`${CELDA} whitespace-nowrap text-right`}>
                        <BotonIcono nombre="Ver detalle" Icono={Eye} onClick={ver} />
                        {c.estado === "por_llegar" && puedeRecibir && (
                          <BotonIcono
                            nombre="Registrar recepción"
                            Icono={Check}
                            onClick={() => recibir(c)}
                          />
                        )}
                        {c.estado === "registrada" && puedeGestionarCompras && (
                          <BotonIcono
                            nombre="Habilitar a la cancha"
                            Icono={Play}
                            disabled={habilitando === c.id}
                            onClick={() => void habilitar(c)}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
                {lista.map((c) => {
                  const saldo = Number(c.saldo);
                  const inicial = Number(c.cantidad);
                  const pct = porcentajeDelNivel(saldo, inicial);
                  const dias = diasConSaldo(c.recibido_en);
                  const plazo = estadoDelPlazo(dias, c.plazo_dias);
                  const ver = () => setAbierto({ tipo: "cisterna", id: c.id });
                  return (
                    <tr
                      key={c.id}
                      aria-label={`Recepción #${c.recepcion_id}`}
                      className={FILA}
                      onClick={ver}
                    >
                      <td className={CELDA}>
                        <b className="text-slate-900">{c.proveedor ?? "Sin proveedor"}</b>
                        <span className={CHICO}>{ETIQUETA_COMBUSTIBLE[c.tipo_combustible]}</span>
                      </td>
                      <td className={CELDA}>
                        Recepción #{c.recepcion_id}
                        <span className={CHICO}>{referenciaDe(c)}</span>
                      </td>
                      <td className={CELDA}>{estadoDeLaCisterna(c, plazo)}</td>
                      <td className={CELDA}>
                        <b>{cantidadDe(saldo)}</b>{" "}
                        <span className="text-slate-500">
                          / {cantidadDe(inicial)} {c.unidad} · {pct.toFixed(0)} %
                        </span>
                        <span className="mt-1.5 block h-1.5 w-40 overflow-hidden rounded-full bg-slate-100">
                          <span
                            className="block h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              background: coloresDeLaCisterna(plazo)[0],
                            }}
                          />
                        </span>
                      </td>
                      <td className={CELDA}>{textoDelPlazo(dias, c.plazo_dias, plazo)}</td>
                      <td className={`${CELDA} whitespace-nowrap text-right`}>
                        <BotonIcono nombre="Ver detalle" Icono={Eye} onClick={ver} />
                        {puedeRepartir && (
                          <BotonIcono
                            nombre="Repartir"
                            Icono={ArrowRight}
                            onClick={() => repartir(c)}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Tabla>
            )
          ) : visibles.length === 0 ? (
            <Vacio>
              {lista.length === 0
                ? "Todavía no hay cisternas en el historial."
                : "Ninguna cisterna coincide con el filtro."}
            </Vacio>
          ) : (
            <Tabla
              columnas={["Proveedor", "Recepción", "Estado", "Qué pasó", "Salidas", "Acciones"]}
            >
              {visibles.map((c) => {
                const ver = () => setAbierto({ tipo: "cisterna", id: c.id });
                return (
                  <tr
                    key={c.id}
                    aria-label={`Recepción #${c.recepcion_id}`}
                    className={FILA}
                    onClick={ver}
                  >
                    <td className={CELDA}>
                      <b className="text-slate-900">{c.proveedor ?? "Sin proveedor"}</b>
                    </td>
                    <td className={CELDA}>
                      Recepción #{c.recepcion_id}
                      <span className={CHICO}>{referenciaDe(c)}</span>
                    </td>
                    <td className={CELDA}>{estadoDeLaCisterna(c, "sin_plazo")}</td>
                    <td className={CELDA}>{textoDelCierre(c)}</td>
                    <td className={CELDA}>{(c.salidas ?? []).length}</td>
                    <td className={`${CELDA} text-right`}>
                      <BotonIcono nombre="Ver detalle" Icono={Eye} onClick={ver} />
                    </td>
                  </tr>
                );
              })}
            </Tabla>
          )}
        </>
      )}

      {cisternaAbierta && (
        <PanelDeDetalle
          oscuro
          etiqueta="Detalle de la cisterna"
          titulo="Cisterna"
          onCerrar={cerrar}
        >
          <div className="flex flex-col gap-5">
            <CabeceraDeFicha
              Icono={Truck}
              titulo={cisternaAbierta.proveedor ?? "Sin proveedor"}
              estado={estadoDeLaCisterna(
                cisternaAbierta,
                estadoDelPlazo(
                  diasConSaldo(cisternaAbierta.recibido_en),
                  cisternaAbierta.plazo_dias
                ),
                true
              )}
              detalle={`Recepción #${cisternaAbierta.recepcion_id} · ${referenciaDe(cisternaAbierta)}`}
              acciones={
                cisternaAbierta.estado === "con_saldo" &&
                puedeRepartir && (
                  <button
                    type="button"
                    className={CLASE_ACCION_PRINCIPAL}
                    onClick={() => repartir(cisternaAbierta)}
                  >
                    <ArrowRight size={16} /> Repartir
                  </button>
                )
              }
            />
            {cisternaAbierta.estado === "con_saldo" ? (
              <TarjetaCisterna
                c={cisternaAbierta}
                sinCabecera
                puedeRepartir={false}
                onRepartir={repartir}
              />
            ) : (
              <CisternaCapsula c={cisternaAbierta} enPanel />
            )}
          </div>
        </PanelDeDetalle>
      )}
      {compraAbierta && (
        <PanelDeCompra
          c={compraAbierta}
          puedeRecibir={puedeRecibir}
          puedeGestionar={puedeGestionarCompras}
          trabajando={habilitando === compraAbierta.id}
          error={aviso}
          onRecibir={recibir}
          onHabilitar={(c) => void habilitar(c)}
          onAnular={(c) => {
            cerrar();
            setAnulando(c);
          }}
          onCerrar={cerrar}
        />
      )}
      {anulando && (
        <AnularCompraCisterna
          compra={anulando}
          onCerrar={() => setAnulando(null)}
          onAnulada={(mensaje) => {
            setAnulando(null);
            onMensaje(mensaje);
            onCambioCompras();
          }}
        />
      )}
    </div>
  );
}
