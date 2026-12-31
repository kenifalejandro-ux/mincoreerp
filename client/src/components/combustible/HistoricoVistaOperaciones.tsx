// client/src/components/combustible/HistoricoVistaOperaciones.tsx
//
// El Histórico dentro de «Gestión de operaciones», con el formato de la maqueta. Los datos, los permisos por vista y la
// exportación son los de HistoricoCliente: aquí solo se dibuja. Fuera de Operaciones el Histórico se ve como siempre.
import { Download, Upload } from "lucide-react";
import type { ChangeEvent, ReactNode } from "react";

import type { Sede } from "../../services/sedesApi";
import type {
  Agrupacion,
  ConductorFila,
  DespachoFila,
  GrifoFila,
  RecepcionFila,
  VehiculoFila,
  Vista,
} from "../HistoricoCliente";
import Encabezado from "../operaciones/Encabezado";
import {
  CLASE_BOTON,
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_FILA,
  CLASE_ROTULO,
  CLASE_TARJETA,
  SOLO_PANTALLA_ANCHA,
} from "../operaciones/estilos";

const fecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" });

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-PE", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

const numero = (valor: string | number) =>
  Number(valor).toLocaleString("es-PE", { maximumFractionDigits: 2 });

const soles = (valor: string | number) =>
  `S/ ${Number(valor).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** La urea se mide en litros, la compra externa en lo que diga su boleta, la tanqueta en galones y el resto según su
 *  tanque. */
function unidadDelVale(d: DespachoFila): "gal" | "L" {
  if (d.producto === "urea") return "L";
  if (d.origen === "compra_externa") return d.cantidad_unidad === "L" ? "L" : "gal";
  return d.tanque_unidad === "L" ? "L" : "gal";
}

const unidadDeLaRecepcion = (r: RecepcionFila): "gal" | "L" =>
  r.producto === "urea" || r.tanque_unidad === "L" ? "L" : "gal";

function periodo(iso: string | undefined, agrupacion: Agrupacion): string {
  if (!agrupacion || !iso) return "Todo";
  const d = new Date(iso);
  if (agrupacion === "anio") return d.toLocaleDateString("es-PE", { year: "numeric" });
  if (agrupacion === "mes")
    return d.toLocaleDateString("es-PE", { month: "long", year: "numeric" });
  return fecha(iso);
}

interface Columna<F> {
  titulo: string;
  celda: (f: F) => ReactNode;
  /** La maqueta solo la muestra en pantallas muy anchas. */
  ancha?: boolean;
}

function Tabla<F>({
  columnas,
  filas,
  clave,
  anulada,
  cargando,
}: {
  columnas: Columna<F>[];
  filas: F[];
  clave: (f: F, i: number) => string | number;
  anulada?: (f: F) => boolean;
  cargando: boolean;
}) {
  return (
    <div className={`overflow-x-auto ${CLASE_TARJETA}`}>
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className={CLASE_CABECERA}>
            {columnas.map((c) => (
              <th key={c.titulo} className={`px-3 py-3 ${c.ancha ? SOLO_PANTALLA_ANCHA : ""}`}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-slate-700">
          {(cargando || filas.length === 0) && (
            <tr>
              <td colSpan={columnas.length} className="px-4 py-10 text-center text-slate-500">
                {cargando ? "Cargando…" : "No hay datos para el período elegido."}
              </td>
            </tr>
          )}
          {!cargando &&
            filas.map((f, i) => (
              <tr
                key={clave(f, i)}
                className={`${CLASE_FILA} ${anulada?.(f) ? "text-slate-400 line-through" : ""}`}
              >
                {columnas.map((c) => (
                  <td key={c.titulo} className={`px-3 py-3 ${c.ancha ? SOLO_PANTALLA_ANCHA : ""}`}>
                    {c.celda(f)}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

/** Las columnas que comparten los tres rankings, después de quién es. */
function columnasDeTotales<
  F extends {
    cantidad_vales: string;
    total_litros: string;
    total_galones: string;
    total_costo: string;
    ultimo_despacho: string;
  },
>(): Columna<F>[] {
  return [
    { titulo: "Vales", celda: (f) => f.cantidad_vales },
    { titulo: "Litros", celda: (f) => numero(f.total_litros), ancha: true },
    { titulo: "Galones", celda: (f) => numero(f.total_galones) },
    { titulo: "Total costo", celda: (f) => soles(f.total_costo) },
    { titulo: "Último despacho", celda: (f) => fecha(f.ultimo_despacho) },
  ];
}

interface Props {
  vista: Vista;
  vistas: { valor: Vista; etiqueta: string }[];
  cambiarVista: (v: Vista) => void;
  desde: string;
  hasta: string;
  cambiarDesde: (v: string) => void;
  cambiarHasta: (v: string) => void;
  agrupacion: Agrupacion;
  opcionesAgrupacion: { valor: Agrupacion; etiqueta: string }[];
  cambiarAgrupacion: (v: Agrupacion) => void;
  esRanking: boolean;
  /** null cuando no hay nada que elegir: un solo grifo, o una vista que no es ranking. */
  sedes: Sede[] | null;
  filtroSede: string;
  cambiarSede: (v: string) => void;
  consultar: () => void;
  cargando: boolean;
  error: string | null;
  archivo: File | null;
  elegirArchivo: (e: ChangeEvent<HTMLInputElement>) => void;
  exportar: () => void;
  hayFilas: boolean;
  totales: { totalVales: number; totalCantidad: number; totalCosto: number };
  despachos: DespachoFila[];
  compras: DespachoFila[];
  recepciones: RecepcionFila[];
  porConductor: ConductorFila[];
  porVehiculo: VehiculoFila[];
  porGrifo: GrifoFila[];
}

export default function HistoricoVistaOperaciones(p: Props) {
  // La unidad junto al total solo si todos los vales de la lista la comparten.
  const unidades = new Set(
    p.vista === "despachos"
      ? p.despachos.map(unidadDelVale)
      : p.vista === "compras_externas"
        ? p.compras.map(unidadDelVale)
        : p.vista === "recepciones"
          ? p.recepciones.map(unidadDeLaRecepcion)
          : []
  );
  const unidadDelTotal = unidades.size === 1 ? ` ${[...unidades][0]}` : "";

  const conPeriodo = <F extends { periodo?: string }>(): Columna<F> => ({
    titulo: "Período",
    celda: (f) => periodo(f.periodo, p.agrupacion),
  });

  const columnasDeVales: Columna<DespachoFila>[] = [
    {
      titulo: "Fecha",
      celda: (d) => <span title={hora(d.despachado_en)}>{fecha(d.despachado_en)}</span>,
    },
    {
      titulo: "Vale",
      celda: (d) => (d.serie_talonario && d.n_vale ? `${d.serie_talonario}-${d.n_vale}` : "—"),
    },
    { titulo: "Conductor", celda: (d) => d.conductor_nombre ?? "Sin conductor" },
    { titulo: "Unidad", celda: (d) => d.placa_codigo ?? d.placa_sin_alta ?? "—" },
    { titulo: "Cantidad", celda: (d) => `${numero(d.cantidad)} ${unidadDelVale(d)}` },
    { titulo: "Costo total", celda: (d) => soles(d.costo_total) },
  ];

  // Con un solo grifo la columna repetiría «Principal» en cada fila.
  const conGrifo = new Set(p.porGrifo.map((f) => f.grifo_interno).filter(Boolean)).size > 1;
  const litrosDe = (tipo: GrifoFila["tipo_grifo"]) =>
    p.porGrifo
      .filter((f) => f.tipo_grifo === tipo)
      .reduce((acc, f) => acc + Number(f.total_litros), 0);

  let tabla: ReactNode;
  if (p.vista === "despachos" || p.vista === "compras_externas") {
    tabla = (
      <Tabla
        cargando={p.cargando}
        columnas={columnasDeVales}
        filas={p.vista === "despachos" ? p.despachos : p.compras}
        clave={(d) => d.id}
        anulada={(d) => !!d.anulada_en}
      />
    );
  } else if (p.vista === "recepciones") {
    tabla = (
      <Tabla
        cargando={p.cargando}
        filas={p.recepciones}
        clave={(r) => r.id}
        anulada={(r) => !!r.anulada_en}
        columnas={[
          {
            titulo: "Fecha",
            celda: (r) => <span title={hora(r.recibido_en)}>{fecha(r.recibido_en)}</span>,
          },
          { titulo: "Tanque", celda: (r) => r.tanque_nombre },
          { titulo: "Proveedor", celda: (r) => r.grifo_nombre },
          {
            titulo: "Documento",
            celda: (r) =>
              r.numero_documento
                ? `${r.tipo_documento === "factura" ? "Factura" : "Guía"} ${r.numero_documento}`
                : "—",
          },
          { titulo: "Cantidad", celda: (r) => `${numero(r.cantidad)} ${unidadDeLaRecepcion(r)}` },
          { titulo: "Costo total", celda: (r) => soles(r.costo_total) },
        ]}
      />
    );
  } else if (p.vista === "por_conductor") {
    tabla = (
      <Tabla
        cargando={p.cargando}
        filas={p.porConductor}
        clave={(f, i) => `${f.periodo ?? ""}-${f.conductor_nombre}-${i}`}
        columnas={[
          conPeriodo<ConductorFila>(),
          { titulo: "Conductor", celda: (f) => <b>{f.conductor_nombre}</b> },
          { titulo: "DNI", celda: (f) => f.conductor_dni ?? "—" },
          ...columnasDeTotales<ConductorFila>(),
        ]}
      />
    );
  } else if (p.vista === "por_vehiculo") {
    tabla = (
      <Tabla
        cargando={p.cargando}
        filas={p.porVehiculo}
        clave={(f, i) => `${f.periodo ?? ""}-${f.equipo_id}-${i}`}
        columnas={[
          conPeriodo<VehiculoFila>(),
          { titulo: "Placa", celda: (f) => <b>{f.placa_codigo ?? `Equipo #${f.equipo_id}`}</b> },
          { titulo: "Tipo", celda: (f) => f.equipo_tipo ?? "—" },
          ...columnasDeTotales<VehiculoFila>(),
        ]}
      />
    );
  } else {
    tabla = (
      <Tabla
        cargando={p.cargando}
        filas={p.porGrifo}
        clave={(f, i) => `${f.periodo ?? ""}-${f.tipo_grifo}-${f.grifo_nombre}-${i}`}
        columnas={[
          conPeriodo<GrifoFila>(),
          {
            titulo: "Tipo",
            celda: (f) => (f.tipo_grifo === "interno" ? "Grifo interno" : "Proveedor"),
          },
          ...(conGrifo
            ? [{ titulo: "Grifo", celda: (f: GrifoFila) => f.grifo_interno ?? "—" }]
            : []),
          { titulo: "Origen", celda: (f) => <b>{f.grifo_nombre}</b> },
          ...columnasDeTotales<GrifoFila>(),
        ]}
      />
    );
  }

  const cifras = [
    ["Vales", p.totales.totalVales.toLocaleString("es-PE")],
    [
      p.esRanking ? "Litros" : "Cantidad total",
      `${numero(p.totales.totalCantidad)}${unidadDelTotal}`,
    ],
    ["Costo total", soles(p.totales.totalCosto)],
  ];

  return (
    <div className="space-y-4">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Histórico"
        detalle="Lo despachado, recibido y comprado, por período."
        accion={
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            <label
              className={`cursor-pointer ${CLASE_BOTON}`}
              title="Elegir el Excel con el histórico real del cliente (2025 a hoy)"
            >
              <Upload className="h-4 w-4" /> Importar Excel
              <input
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={p.elegirArchivo}
              />
            </label>
            <button
              type="button"
              onClick={p.exportar}
              disabled={!p.hayFilas}
              title="Exportar la vista actual a CSV"
              className={CLASE_BOTON}
            >
              <Download className="h-4 w-4" /> Exportar
            </button>
          </div>
        }
      />

      <div className="grid items-end gap-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        <label className={CLASE_ROTULO}>
          Vista
          <select
            value={p.vista}
            onChange={(e) => p.cambiarVista(e.target.value as Vista)}
            className={CLASE_CAMPO}
          >
            {p.vistas.map((v) => (
              <option key={v.valor} value={v.valor}>
                {v.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <label className={CLASE_ROTULO}>
          Desde
          <input
            type="date"
            value={p.desde}
            onChange={(e) => p.cambiarDesde(e.target.value)}
            className={CLASE_CAMPO}
          />
        </label>
        <label className={CLASE_ROTULO}>
          Hasta
          <input
            type="date"
            value={p.hasta}
            onChange={(e) => p.cambiarHasta(e.target.value)}
            className={CLASE_CAMPO}
          />
        </label>
        {p.esRanking && (
          <label className={CLASE_ROTULO}>
            Agrupar
            <select
              value={p.agrupacion}
              onChange={(e) => p.cambiarAgrupacion(e.target.value as Agrupacion)}
              className={CLASE_CAMPO}
            >
              {p.opcionesAgrupacion.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.etiqueta}
                </option>
              ))}
            </select>
          </label>
        )}
        {p.sedes && (
          <label className={CLASE_ROTULO}>
            Sede / grifo
            <select
              value={p.filtroSede}
              onChange={(e) => p.cambiarSede(e.target.value)}
              className={CLASE_CAMPO}
            >
              <option value="">Toda la empresa</option>
              {p.sedes
                .filter((sede) => sede.activo)
                .map((sede) => [
                  <option key={`s${sede.id}`} value={`s:${sede.id}`}>
                    {sede.nombre} (toda la sede)
                  </option>,
                  ...sede.grifos
                    .filter((g) => g.activo)
                    .map((g) => (
                      <option key={`g${g.id}`} value={`g:${g.id}`}>
                        {sede.nombre} · {g.nombre}
                      </option>
                    )),
                ])}
            </select>
          </label>
        )}
        <button type="button" onClick={p.consultar} disabled={p.cargando} className={CLASE_BOTON}>
          {p.cargando ? "Cargando…" : "Consultar"}
        </button>
      </div>

      {p.archivo && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Elegiste <strong>{p.archivo.name}</strong>. Todavía no se procesa: antes hay que revisar
          el Excel a mano (placas contra equipos, fechas contra vales vecinos) para no repetir lo
          del vale mal tipeado que generó 116 alertas falsas. Ese paso viene después.
        </div>
      )}
      {p.error && <p className="text-sm text-red-600">{p.error}</p>}

      {!p.cargando && p.hayFilas && (
        <div className="grid gap-3 sm:grid-cols-3">
          {cifras.map(([rotulo, valor]) => (
            <div key={rotulo} className={`px-5 py-4 ${CLASE_TARJETA}`}>
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                {rotulo}
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{valor}</p>
            </div>
          ))}
        </div>
      )}

      {p.vista === "por_grifo" && !p.cargando && p.porGrifo.length > 0 && (
        <p className="text-sm text-slate-600">
          Interno: <strong>{numero(litrosDe("interno"))} L</strong> · Externo:{" "}
          <strong>{numero(litrosDe("externo"))} L</strong>
        </p>
      )}

      {tabla}
    </div>
  );
}
