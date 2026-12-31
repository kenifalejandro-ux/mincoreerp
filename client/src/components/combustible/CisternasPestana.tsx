// La pestaña "Cisternas": lo que quedó en la cisterna del proveedor, con su nivel dibujado, su
// antigüedad frente al plazo y lo que ya salió de ella; y su Historial (las vaciadas y las de una
// recepción anulada), con filtros por proveedor y estado. Repartir y pasar al tanque se hacen desde
// acá (el modal es RepartirCisterna). Lectura la ve sin botones. El servidor ya filtra por sede y
// por permiso: acá solo se muestra.
import { useState } from "react";

import BotonRegistrarCompra from "./BotonRegistrarCompra";
import CisternaCapsula from "./CisternaCapsula";
import type { CisternaConSaldo, CisternaDeLista } from "./cisternasTipos";
import CisternasVistaOperaciones, { type VistaDeCisternas } from "./CisternasVistaOperaciones";
import ComprasCisterna from "./ComprasCisterna";
import type { CompraDeCisterna } from "./comprasCisternaTipos";
import { filtrarHistorial, proveedoresDe, type FiltroEstado } from "./historialCisternas";
import RecepcionesCisterna from "./RecepcionesCisterna";
import TarjetaCisterna from "./TarjetaCisterna";
import TarjetaCompraPorLlegar from "./TarjetaCompraPorLlegar";

const BOTON_VISTA =
  "px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-all active:scale-95 border";
const CAMPO_FILTRO =
  "bg-[#0D1719] border border-[#334155] rounded px-3 py-2 text-sm font-semibold text-white";

export default function CisternasPestana({
  cisternas,
  historial,
  error,
  puedeRepartir,
  onRepartir,
  puedeGestionarCompras = false,
  puedeFijarTolerancia = false,
  compras = null,
  puedeRecibir = false,
  puedeGestionarRecepciones = false,
  onRecibirCompra = () => {},
  onRecepcionSinCompra = () => {},
  onCambioRecepciones = () => {},
  onCambioCompras = () => {},
  onMensaje = () => {},
  enOperaciones = false,
}: {
  /** Las que tienen saldo. null: todavía no llegó la primera respuesta. */
  cisternas: CisternaDeLista[] | null;
  /** Las vaciadas y las de una recepción anulada. null: todavía no llegó. */
  historial: CisternaDeLista[] | null;
  error: string | null;
  puedeRepartir: boolean;
  onRepartir: (c: CisternaConSaldo) => void;
  /** Quien registra las compras de cisterna ve además la vista "Compras" (0171). */
  puedeGestionarCompras?: boolean;
  puedeFijarTolerancia?: boolean;
  /** Las compras de cisterna que el usuario puede ver (la cancha, solo las por llegar). */
  compras?: CompraDeCisterna[] | null;
  /** Puede registrar la recepción de una cisterna (el grifero, el operador y el admin). */
  puedeRecibir?: boolean;
  /** Puede ver el historial de recepciones y anularlas (admin y operador). */
  puedeGestionarRecepciones?: boolean;
  onRecibirCompra?: (c: CompraDeCisterna) => void;
  /** Una descarga sin compra registrada: la cancha no se frena si la encargada no la anotó. */
  onRecepcionSinCompra?: () => void;
  /** Una recepción se anuló: las cisternas, los tanques y las compras cambian. */
  onCambioRecepciones?: () => void;
  onCambioCompras?: () => void;
  onMensaje?: (mensaje: string) => void;
  /** En «Gestión de operaciones» se dibuja como la maqueta; los datos y los permisos son los mismos. */
  enOperaciones?: boolean;
}) {
  const [vista, setVista] = useState<VistaDeCisternas>("saldo");
  const [proveedor, setProveedor] = useState("");
  const [estado, setEstado] = useState<FiltroEstado>("todas");
  const proveedores = proveedoresDe(historial ?? []);
  // Un proveedor que ya no está en la lista (se recargó el historial) no deja el filtro "pegado"
  // en algo que no existe: se trata como "todos".
  const proveedorVigente = proveedores.some((p) => p.valor === proveedor) ? proveedor : "";
  const visibles = filtrarHistorial(historial ?? [], proveedorVigente, estado);
  const lista = vista === "saldo" ? cisternas : historial;
  const cuenta = (l: CisternaDeLista[] | null) => (l ? ` (${l.length})` : "");
  // Las cisternas que vienen en camino: la cancha ve las "por llegar"; quien registra compras ve
  // también las registradas que todavía no se habilitaron. Las que llegan antes, primero.
  const pendientes = (compras ?? [])
    .filter(
      (c) => c.estado === "por_llegar" || (puedeGestionarCompras && c.estado === "registrada")
    )
    .sort(
      (a, b) => a.llegada_estimada.localeCompare(b.llegada_estimada) || Number(a.id) - Number(b.id)
    );
  if (enOperaciones) {
    return (
      <CisternasVistaOperaciones
        vista={vista}
        onVista={setVista}
        cisternas={cisternas}
        historial={historial}
        visibles={visibles}
        pendientes={pendientes}
        error={error}
        proveedores={proveedores}
        proveedor={proveedorVigente}
        onProveedor={setProveedor}
        estado={estado}
        onEstado={setEstado}
        puedeRepartir={puedeRepartir}
        onRepartir={onRepartir}
        puedeGestionarCompras={puedeGestionarCompras}
        puedeRecibir={puedeRecibir}
        puedeGestionarRecepciones={puedeGestionarRecepciones}
        onRecibirCompra={onRecibirCompra}
        onRecepcionSinCompra={onRecepcionSinCompra}
        onCambioCompras={onCambioCompras}
        onMensaje={onMensaje}
        otraVista={
          vista === "compras" && puedeGestionarCompras ? (
            <ComprasCisterna
              enOperaciones
              puedeFijarTolerancia={puedeFijarTolerancia}
              puedeRecibir={puedeRecibir}
              onRecibir={onRecibirCompra}
            />
          ) : vista === "recepciones" && puedeGestionarRecepciones ? (
            <RecepcionesCisterna enOperaciones onCambio={onCambioRecepciones} />
          ) : null
        }
      />
    );
  }

  return (
    <div>
      <div className="mb-6 lg:mb-10">
        <h1 className="text-lg sm:text-xl lg:text-2xl font-extrabold text-white tracking-tight">
          Cisternas
        </h1>
        <p className="text-xs sm:text-sm text-[#94a3b8]">
          {vista === "saldo"
            ? "Las cisternas que vienen en camino y las que tienen combustible por repartir"
            : vista === "historial"
              ? "Las cisternas que ya se vaciaron y las de una recepción anulada"
              : vista === "compras"
                ? "Lo que compraste y viene en camino: registra la compra y habilítala a la cancha"
                : "Las descargas de combustible, también las anuladas, contra lo que decía el documento"}
        </p>
      </div>
      {(puedeGestionarCompras || puedeRecibir) && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {puedeGestionarCompras && (
            <BotonRegistrarCompra
              onRegistrado={(mensaje) => {
                onMensaje(mensaje);
                onCambioCompras();
              }}
            />
          )}
          {puedeRecibir && (
            <button
              type="button"
              onClick={onRecepcionSinCompra}
              className="px-4 py-2 rounded-lg text-sm font-semibold transition-all active:scale-95 bg-transparent text-[#e2e8f0] border border-[#334155] hover:bg-[#2a2e37]"
            >
              Recepción sin compra registrada
            </button>
          )}
        </div>
      )}
      <div role="group" aria-label="Vista de cisternas" className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ["saldo", "Cisternas", cisternas],
            ["historial", "Historial", historial],
            ...(puedeGestionarCompras ? [["compras", "Compras", null] as const] : []),
            ...(puedeGestionarRecepciones ? [["recepciones", "Recepciones", null] as const] : []),
          ] as const
        ).map(([valor, texto, datos]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={vista === valor}
            onClick={() => setVista(valor)}
            className={`${BOTON_VISTA} ${
              vista === valor
                ? "bg-[#192526] text-white border-[#a3e635]"
                : "bg-transparent text-[#e2e8f0] border-[#334155] hover:bg-[#2a2e37]"
            }`}
          >
            {texto}
            {/* "Cisternas" cuenta las que vienen en camino y las que tienen saldo. */}
            {valor === "saldo" && cisternas
              ? ` (${cisternas.length + pendientes.length})`
              : cuenta(datos)}
          </button>
        ))}
      </div>
      {vista === "historial" && historial && historial.length > 0 && (
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label
              htmlFor="cisternas-filtro-proveedor"
              className="block text-[10px] text-[#94a3b8] font-bold uppercase"
            >
              Proveedor
            </label>
            <select
              id="cisternas-filtro-proveedor"
              className={CAMPO_FILTRO}
              value={proveedorVigente}
              onChange={(e) => setProveedor(e.target.value)}
            >
              <option value="">Todos</option>
              {proveedores.map((p) => (
                <option key={p.valor} value={p.valor}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="cisternas-filtro-estado"
              className="block text-[10px] text-[#94a3b8] font-bold uppercase"
            >
              Estado
            </label>
            <select
              id="cisternas-filtro-estado"
              className={CAMPO_FILTRO}
              value={estado}
              onChange={(e) => setEstado(e.target.value as FiltroEstado)}
            >
              <option value="todas">Todas</option>
              <option value="vaciada">Vaciadas</option>
              <option value="anulada">Anuladas</option>
            </select>
          </div>
        </div>
      )}
      {vista === "compras" && puedeGestionarCompras ? (
        <ComprasCisterna puedeFijarTolerancia={puedeFijarTolerancia} />
      ) : vista === "recepciones" && puedeGestionarRecepciones ? (
        <RecepcionesCisterna onCambio={onCambioRecepciones} />
      ) : (
        <>
          {error && (
            <p role="alert" className="mb-4 text-sm font-medium text-amber-300">
              {error}
              {lista ? " Lo que se ve es lo último que se supo." : ""}
            </p>
          )}
          {lista === null ? (
            !error && <p className="text-sm text-[#94a3b8]">Cargando cisternas...</p>
          ) : vista === "saldo" ? (
            lista.length === 0 && pendientes.length === 0 ? (
              <div className="bg-[#192526] border border-dashed border-[#334155] rounded-xl p-10 text-center text-[#94a3b8]">
                No hay cisternas con saldo ni por llegar.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {pendientes.map((c) => (
                  <TarjetaCompraPorLlegar
                    key={`compra-${c.id}`}
                    c={c}
                    puedeRecibir={puedeRecibir}
                    puedeGestionar={puedeGestionarCompras}
                    onRecibir={onRecibirCompra}
                    onCambio={onCambioCompras}
                  />
                ))}
                {lista.map((c) => (
                  <TarjetaCisterna
                    key={c.id}
                    c={c}
                    puedeRepartir={puedeRepartir}
                    onRepartir={onRepartir}
                  />
                ))}
              </div>
            )
          ) : visibles.length === 0 ? (
            <div className="bg-[#192526] border border-dashed border-[#334155] rounded-xl p-10 text-center text-[#94a3b8]">
              {lista.length === 0
                ? "Todavía no hay cisternas en el historial."
                : "Ninguna cisterna coincide con el filtro."}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {visibles.map((c) => (
                <CisternaCapsula key={c.id} c={c} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** El aviso corto de Tanques: lleva a la pestaña, donde se ve y se reparte. */
export function AvisoCisternas({ cantidad, onVer }: { cantidad: number; onVer: () => void }) {
  if (cantidad === 0) return null;
  return (
    <div className="mb-6 bg-sky-50 border border-sky-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
      <p className="text-sm text-sky-900 font-light flex-1">
        <strong>{cantidad === 1 ? "1 cisterna" : `${cantidad} cisternas`}</strong> con saldo por
        repartir.
      </p>
      <button type="button" onClick={onVer} className="text-sm font-bold text-sky-900 underline">
        Ver
      </button>
    </div>
  );
}
