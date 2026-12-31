// client/src/components/combustible/TanquesVistaOperaciones.tsx
//
// Los Tanques dentro de «Gestión de operaciones», con el formato de la maqueta: las acciones arriba, la tabla y el
// detalle de cada tanque en un panel. Los datos, los permisos, las ventanas y el contenido del kardex y de las lecturas
// son los de CombustiblePanel: aquí solo se dibuja. Fuera de Operaciones los Tanques se ven como siempre.
import {
  Bell,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  Eye,
  FileSpreadsheet,
  FileText,
  Fuel,
  Lock,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useState, type ChangeEvent, type ReactNode } from "react";

import BotonIcono from "../operaciones/BotonIcono";
import Encabezado from "../operaciones/Encabezado";
import {
  CLASE_BOTON,
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_ROTULO,
  CLASE_TARJETA,
} from "../operaciones/estilos";
import {
  CabeceraDeFicha,
  CLASE_ACCION_PRINCIPAL,
  CLASE_ACCION_SECUNDARIA,
} from "../operaciones/Ficha";
import Insignia from "../operaciones/Insignia";
import PanelDeDetalle from "../proveedores/PanelDeDetalle";

export interface FilaDeTanque {
  id: number;
  codigo: string;
  nombre: string;
  ubicacion: string | null;
  /** Solo cuando la empresa tiene más de un grifo. */
  grifo: string | null;
  tipo: string;
  punto: string;
  minimo: number;
  unidad: string;
  /** La última varilla; null sin lecturas. */
  nivel: number | null;
  capacidad: number;
  porcentaje: number | string | null;
  ultimaLectura: string | null;
  activo: boolean;
  vigilancia: { nivel: "sin" | "parcial" | "completa"; apagados: string[] };
  usaPrecintos: boolean;
}

export type PestaniaDeTanque = "resumen" | "kardex" | "lecturas" | "precintos";

const numero = (n: number) => n.toLocaleString("es-PE");

function Estados({ t, oscuro = false }: { t: FilaDeTanque; oscuro?: boolean }) {
  return (
    <>
      <Insignia oscuro={oscuro} tono={t.activo ? "bien" : "neutro"}>
        {t.activo ? "Activo" : "Desactivado"}
      </Insignia>
      {t.vigilancia.nivel !== "completa" && (
        <span title={t.vigilancia.apagados.join("\n")} className="cursor-help">
          <Insignia oscuro={oscuro} tono={t.vigilancia.nivel === "sin" ? "mal" : "aviso"}>
            {t.vigilancia.nivel === "sin" ? "Sin vigilancia" : "Vigilancia parcial"}
          </Insignia>
        </span>
      )}
    </>
  );
}

export default function TanquesVistaOperaciones({
  filas,
  hayTanques,
  grifos,
  filtroGrifo,
  onFiltroGrifo,
  puede,
  puedeAccion,
  importando,
  onImportar,
  onHistorialDespachos,
  talonariosNuevo,
  onTalonarios,
  onHistorialCompras,
  onAlertas,
  onSurtidores,
  onDespacho,
  onNuevo,
  cisternasPorRepartir,
  onVerCisternas,
  mensaje,
  onCerrarMensaje,
  errorDeImportacion,
  onCerrarError,
  onLectura,
  onEditar,
  onDesactivar,
  onPestania,
  onCerrarPanel,
  dibujo,
  kardex,
  lecturas,
  precintos,
}: {
  /** Los tanques que deja ver el filtro por grifo. */
  filas: FilaDeTanque[];
  hayTanques: boolean;
  /** Vacío cuando la empresa tiene un solo grifo: no hay filtro ni columna. */
  grifos: { id: number; etiqueta: string }[];
  filtroGrifo: string;
  onFiltroGrifo: (v: string) => void;
  puede: (accion: string) => boolean;
  puedeAccion: (accion: string) => boolean;
  importando: boolean;
  onImportar: (e: ChangeEvent<HTMLInputElement>) => void;
  onHistorialDespachos: () => void;
  talonariosNuevo: boolean;
  onTalonarios: () => void;
  onHistorialCompras: () => void;
  onAlertas: () => void;
  onSurtidores: () => void;
  onDespacho: () => void;
  onNuevo: () => void;
  /** Cuántas cisternas tienen saldo; 0 para quien no reparte o no las ve. */
  cisternasPorRepartir: number;
  onVerCisternas: () => void;
  mensaje: string | null;
  onCerrarMensaje: () => void;
  errorDeImportacion: string | null;
  onCerrarError: () => void;
  onLectura: (id: number) => void;
  onEditar: (id: number) => void;
  onDesactivar: (id: number) => void;
  /** Al abrir una pestaña del detalle: ahí se piden sus datos. */
  onPestania: (id: number, pestania: PestaniaDeTanque) => void;
  onCerrarPanel: () => void;
  /** El cilindro del tanque. */
  dibujo: (id: number) => ReactNode;
  kardex: ReactNode;
  lecturas: ReactNode;
  precintos: (id: number) => ReactNode;
}) {
  const [abierto, setAbierto] = useState<{ id: number; pestania: PestaniaDeTanque } | null>(null);
  const tanque = filas.find((t) => t.id === abierto?.id);
  const hayVarios = grifos.length > 0;

  const abrir = (id: number, pestania: PestaniaDeTanque = "resumen") => {
    setAbierto({ id, pestania });
    onPestania(id, pestania);
  };
  const cerrar = () => {
    setAbierto(null);
    onCerrarPanel();
  };
  // Las ventanas de lectura, edición y baja no son del panel: se cierra antes de abrirlas.
  const desdeElPanel = (accion: (id: number) => void, id: number) => {
    cerrar();
    accion(id);
  };

  const pestanias = (t: FilaDeTanque): [PestaniaDeTanque, string][] => [
    ["resumen", "Resumen"],
    ...(puedeAccion("kardex") ? [["kardex", "Kardex"] as [PestaniaDeTanque, string]] : []),
    ...(puedeAccion("historial_varilla")
      ? [["lecturas", "Lecturas"] as [PestaniaDeTanque, string]]
      : []),
    ...(t.usaPrecintos && puedeAccion("registrar_lectura_varilla")
      ? [["precintos", "Precintos"] as [PestaniaDeTanque, string]]
      : []),
  ];
  // El resumen va en oscuro, como la maqueta; las tablas (kardex, lecturas y precintos), en claro.
  const oscuro = abierto?.pestania === "resumen";

  return (
    <div className="flex flex-col gap-5">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Control de Combustible"
        detalle="Tanques y puntos de abastecimiento"
        accion={
          <div className="ml-auto flex max-w-[46rem] flex-wrap items-center justify-end gap-2">
            {puede("importar_excel") && (
              <label
                className={`${CLASE_BOTON} ${importando ? "cursor-wait opacity-50" : "cursor-pointer"}`}
              >
                <FileSpreadsheet size={16} />
                <span>{importando ? "Leyendo..." : "Importar Excel"}</span>
                <input
                  type="file"
                  accept=".xlsx, .xls"
                  className="hidden"
                  disabled={importando}
                  onChange={onImportar}
                />
              </label>
            )}
            {puede("historial_despacho") && (
              <button type="button" onClick={onHistorialDespachos} className={CLASE_BOTON}>
                <FileText size={16} /> Historial de despachos
              </button>
            )}
            {puede("talonarios") && (
              <button type="button" onClick={onTalonarios} className={`${CLASE_BOTON} relative`}>
                <FileText size={16} /> Talonarios
                {talonariosNuevo && (
                  <span
                    aria-hidden
                    className="absolute -right-2 -top-2 rounded-full bg-[#BADC1E] px-1.5 text-[9px] font-extrabold leading-4 text-[#0A1014]"
                  >
                    Nuevo
                  </span>
                )}
              </button>
            )}
            {puede("historial_compras") && (
              <button type="button" onClick={onHistorialCompras} className={CLASE_BOTON}>
                <FileText size={16} /> Historial de compras
              </button>
            )}
            {puede("alertas") && (
              <button type="button" onClick={onAlertas} className={CLASE_BOTON}>
                <Bell size={16} /> Configurar alertas
              </button>
            )}
            {puede("surtidores") && (
              <button type="button" onClick={onSurtidores} className={CLASE_BOTON}>
                <Fuel size={16} /> Surtidores
              </button>
            )}
            {puede("registrar_despacho") && (
              <button type="button" onClick={onDespacho} className={CLASE_BOTON}>
                <ClipboardCheck size={16} /> Registrar despacho
              </button>
            )}
            {puede("nuevo_tanque") && (
              <button
                type="button"
                onClick={onNuevo}
                className="flex h-10 items-center gap-2 rounded-lg bg-[#BADC1E] px-4 text-sm font-bold text-[#0A1014] hover:bg-[#c9e94a]"
              >
                <Plus size={16} /> Nuevo Tanque
              </button>
            )}
          </div>
        }
      />

      {mensaje && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <p className="flex-1">{mensaje}</p>
          <button type="button" onClick={onCerrarMensaje} aria-label="Cerrar aviso">
            <X size={16} />
          </button>
        </div>
      )}
      {errorDeImportacion && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <p className="flex-1">{errorDeImportacion}</p>
          <button type="button" onClick={onCerrarError} aria-label="Cerrar aviso de error">
            <X size={16} />
          </button>
        </div>
      )}
      {cisternasPorRepartir > 0 && (
        <div className={`${CLASE_TARJETA} flex flex-wrap items-center gap-3 px-4 py-3`}>
          <p className="flex-1 text-sm text-slate-700">
            <strong>
              {cisternasPorRepartir === 1 ? "1 cisterna" : `${cisternasPorRepartir} cisternas`}
            </strong>{" "}
            con saldo por repartir.
          </p>
          <button
            type="button"
            onClick={onVerCisternas}
            className="text-sm font-bold text-[#4d7c0f] hover:underline"
          >
            Ver
          </button>
        </div>
      )}

      {!hayTanques ? (
        <p className={`${CLASE_TARJETA} p-10 text-center text-sm text-slate-500`}>
          No hay tanques registrados todavía.
        </p>
      ) : (
        <>
          {hayVarios && (
            <label className={`${CLASE_ROTULO} max-w-md`}>
              Grifo
              <select
                className={CLASE_CAMPO}
                value={filtroGrifo}
                onChange={(e) => onFiltroGrifo(e.target.value)}
              >
                <option value="">Todos</option>
                {grifos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.etiqueta}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={`overflow-x-auto ${CLASE_TARJETA}`}>
            <table className="w-full min-w-[900px] border-collapse text-sm">
              <thead>
                <tr className={CLASE_CABECERA}>
                  <th className="px-3 py-3">Código</th>
                  <th className="px-3 py-3">Nombre</th>
                  {hayVarios && <th className="px-3 py-3">Grifo</th>}
                  <th className="px-3 py-3">Tipo</th>
                  <th className="px-3 py-3">Punto</th>
                  <th className="px-3 py-3">Humbral minimo</th>
                  <th className="px-3 py-3">Nivel</th>
                  <th className="px-3 py-3">Estado</th>
                  <th className="px-3 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="text-slate-700">
                {filas.map((t) => (
                  <tr
                    key={t.id}
                    aria-label={`Tanque ${t.codigo}`}
                    className="cursor-pointer border-t border-slate-200 align-middle hover:bg-slate-50"
                    title="Clic para ver el tanque"
                    onClick={() => abrir(t.id)}
                  >
                    <td className="px-3 py-3 font-mono text-slate-500">{t.codigo}</td>
                    <td className="px-3 py-3">
                      <b className="text-slate-900">{t.nombre}</b>
                      {t.ubicacion && (
                        <span className="block text-xs font-semibold uppercase text-slate-500">
                          {t.ubicacion}
                        </span>
                      )}
                    </td>
                    {hayVarios && <td className="px-3 py-3">{t.grifo}</td>}
                    <td className="px-3 py-3">{t.tipo}</td>
                    <td className="px-3 py-3">{t.punto}</td>
                    <td className="px-3 py-3 font-mono font-bold text-amber-700">
                      {numero(t.minimo)} {t.unidad}
                    </td>
                    <td className="px-3 py-3">
                      {t.nivel === null ? (
                        <>
                          <span className="italic text-slate-500">Sin lecturas</span>
                          <span className="block text-xs text-slate-500">
                            Capacidad: {numero(t.capacidad)} {t.unidad}
                          </span>
                        </>
                      ) : (
                        <>
                          <b
                            className={`font-mono ${t.nivel <= t.minimo ? "text-red-600" : "text-emerald-700"}`}
                          >
                            {numero(t.nivel)}
                          </b>{" "}
                          <span className="text-slate-500">
                            / {numero(t.capacidad)} {t.unidad} ({t.porcentaje}%)
                          </span>
                          <span className="block text-xs text-slate-500">
                            Última lectura: {t.ultimaLectura}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex flex-col items-start gap-1">
                        <Estados t={t} />
                      </span>
                    </td>
                    {/* Los íconos hacen lo suyo: un clic entre ellos no abre el detalle. */}
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <span className="ml-auto flex w-[116px] flex-wrap justify-end min-[1701px]:w-max min-[1701px]:flex-nowrap">
                        {puedeAccion("ver_tanque") && (
                          <BotonIcono nombre="Ver tanque" Icono={Eye} onClick={() => abrir(t.id)} />
                        )}
                        {puedeAccion("historial_varilla") && (
                          <BotonIcono
                            nombre="Ver historial de lecturas"
                            Icono={ClipboardList}
                            onClick={() => abrir(t.id, "lecturas")}
                          />
                        )}
                        {puedeAccion("registrar_lectura_varilla") && (
                          <BotonIcono
                            nombre="Registrar lectura"
                            Icono={Fuel}
                            onClick={() => onLectura(t.id)}
                          />
                        )}
                        {t.usaPrecintos && puedeAccion("registrar_lectura_varilla") && (
                          <BotonIcono
                            nombre="Precintos del tanque"
                            Icono={Lock}
                            onClick={() => abrir(t.id, "precintos")}
                          />
                        )}
                        {puedeAccion("kardex") && (
                          <BotonIcono
                            nombre="Kardex: movimiento del tanque con saldo corriente"
                            Icono={BookOpen}
                            onClick={() => abrir(t.id, "kardex")}
                          />
                        )}
                        {puedeAccion("editar") && (
                          <BotonIcono
                            nombre="Editar"
                            Icono={Pencil}
                            onClick={() => onEditar(t.id)}
                          />
                        )}
                        {puedeAccion("eliminar") && t.activo && (
                          <BotonIcono
                            nombre="Desactivar"
                            Icono={Trash2}
                            onClick={() => onDesactivar(t.id)}
                          />
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tanque && abierto && (
        <PanelDeDetalle
          oscuro={oscuro}
          etiqueta="Detalle del tanque"
          titulo="Tanque"
          onCerrar={cerrar}
        >
          <div className="flex flex-col gap-5">
            <CabeceraDeFicha
              claro={!oscuro}
              Icono={Fuel}
              titulo={tanque.nombre}
              estado={<Estados t={tanque} oscuro={oscuro} />}
              detalle={[tanque.codigo, tanque.tipo, tanque.punto, tanque.grifo, tanque.ubicacion]
                .filter(Boolean)
                .join(" · ")}
              acciones={
                <>
                  {puedeAccion("registrar_lectura_varilla") && (
                    <button
                      type="button"
                      className={CLASE_ACCION_PRINCIPAL}
                      onClick={() => desdeElPanel(onLectura, tanque.id)}
                    >
                      <Fuel size={16} /> Registrar lectura
                    </button>
                  )}
                  {puedeAccion("editar") && (
                    <button
                      type="button"
                      className={oscuro ? CLASE_ACCION_SECUNDARIA : CLASE_BOTON}
                      onClick={() => desdeElPanel(onEditar, tanque.id)}
                    >
                      <Pencil size={16} /> Editar
                    </button>
                  )}
                  {puedeAccion("eliminar") && tanque.activo && (
                    <button
                      type="button"
                      className={oscuro ? CLASE_ACCION_SECUNDARIA : CLASE_BOTON}
                      onClick={() => desdeElPanel(onDesactivar, tanque.id)}
                    >
                      <Trash2 size={16} /> Desactivar
                    </button>
                  )}
                </>
              }
            />
            <div
              role="tablist"
              className={`flex flex-wrap gap-6 border-b ${oscuro ? "border-[#2a2e37]" : "border-slate-200"}`}
            >
              {pestanias(tanque).map(([valor, texto]) => (
                <button
                  key={valor}
                  type="button"
                  role="tab"
                  aria-selected={abierto.pestania === valor}
                  onClick={() => abrir(tanque.id, valor)}
                  className={`-mb-px border-b-2 px-1 pb-2.5 text-sm ${
                    abierto.pestania === valor
                      ? oscuro
                        ? "border-[#BADC1E] font-bold text-[#BADC1E]"
                        : "border-[#84a11a] font-bold text-[#4d7c0f]"
                      : oscuro
                        ? "border-transparent text-slate-400 hover:text-white"
                        : "border-transparent text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {texto}
                </button>
              ))}
            </div>
            {abierto.pestania === "resumen" && (
              <div className="grid items-start gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
                {dibujo(tanque.id)}
                <section
                  aria-label="Datos del tanque"
                  className="rounded-lg border border-[#2a2e37] bg-[#192526] p-5"
                >
                  <h3 className="mb-4 text-base font-bold text-white">Datos del tanque</h3>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    {(
                      [
                        ["Código", tanque.codigo],
                        ["Combustible", tanque.tipo],
                        ["Grifo", tanque.grifo],
                        ["Punto", tanque.punto],
                        ["Capacidad total", `${numero(tanque.capacidad)} ${tanque.unidad}`],
                        ["Humbral minimo", `${numero(tanque.minimo)} ${tanque.unidad}`],
                        [
                          "Nivel (última varilla)",
                          tanque.nivel === null
                            ? "Sin lecturas"
                            : `${numero(tanque.nivel)} ${tanque.unidad} (${tanque.porcentaje}%)`,
                        ],
                        ["Última lectura", tanque.ultimaLectura ?? "—"],
                      ] as [string, string | null][]
                    )
                      .filter(([, valor]) => valor !== null)
                      .map(([etiqueta, valor]) => (
                        <div key={etiqueta}>
                          <dt className="text-xs text-[#94a3b8]">{etiqueta}</dt>
                          <dd className="text-sm font-semibold text-[#e2e8f0]">{valor}</dd>
                        </div>
                      ))}
                  </dl>
                </section>
              </div>
            )}
            {abierto.pestania !== "resumen" && (
              <div
                role="tabpanel"
                className="flex max-h-[70vh] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800"
              >
                {abierto.pestania === "kardex" && kardex}
                {abierto.pestania === "lecturas" && lecturas}
                {abierto.pestania === "precintos" && precintos(tanque.id)}
              </div>
            )}
          </div>
        </PanelDeDetalle>
      )}
    </div>
  );
}
