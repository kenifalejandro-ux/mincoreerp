// client/src/components/combustible/UreaVistaOperaciones.tsx
//
// El control de urea como se ve en «Gestión de operaciones» (maqueta): las acciones en el encabezado, las
// herramientas debajo y el historial con una lista para elegir qué mirar. Entre medio van los avisos, el almacén y
// los movimientos. Solo acomoda: los datos, las tablas, las ventanas y los permisos son de UreaPanel.
import {
  BookOpen,
  ClipboardCheck,
  Download,
  Package,
  Plus,
  Receipt,
  Settings,
  Upload,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import Encabezado from "../operaciones/Encabezado";
import { CLASE_BOTON, CLASE_CAMPO, CLASE_ROTULO, CLASE_TARJETA } from "../operaciones/estilos";
import { CLASE_ACCION_PRINCIPAL } from "../operaciones/Ficha";

/** Una acción que solo existe si la persona tiene permiso: sin `onClick`, no se dibuja. */
type Accion = (() => void) | null;

function Boton({
  nombre,
  Icono,
  onClick,
  clase = CLASE_BOTON,
}: {
  nombre: string;
  Icono: LucideIcon;
  onClick: Accion;
  clase?: string;
}) {
  if (!onClick) return null;
  return (
    <button type="button" onClick={onClick} className={clase}>
      <Icono size={16} /> {nombre}
    </button>
  );
}

const HERRAMIENTA = `${CLASE_BOTON} !h-9 !px-3 !text-xs`;

export default function UreaVistaOperaciones<V extends string>({
  onVale,
  onCompra,
  onEntrada,
  onConteo,
  onKardex,
  onEnvases,
  onConfiguracion,
  avisos,
  almacen,
  movimientos,
  historial,
  ventanas,
}: {
  onVale: Accion;
  onCompra: Accion;
  onEntrada: Accion;
  onConteo: Accion;
  onKardex: Accion;
  onEnvases: Accion;
  onConfiguracion: Accion;
  avisos: ReactNode;
  almacen: ReactNode;
  movimientos: ReactNode;
  /** `null` para quien no puede ver ningún historial. */
  historial: {
    detalle: string;
    vistas: { valor: V; etiqueta: string }[];
    vista: V;
    onVista: (v: V) => void;
    /** Sin período (conteos) no hay fechas que consultar. */
    periodo: {
      desde: string;
      hasta: string;
      onDesde: (v: string) => void;
      onHasta: (v: string) => void;
      onConsultar: () => void;
      cargando: boolean;
    } | null;
    exportar: { onClick: () => void; deshabilitado: boolean } | null;
    contenido: ReactNode;
  } | null;
  ventanas: ReactNode;
}) {
  return (
    <div className="space-y-4">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Control de Urea"
        detalle="Almacén, compras en ruta y consumo por unidad"
        accion={
          <div className="flex flex-wrap gap-2">
            <Boton
              nombre="Vale del almacén"
              Icono={Plus}
              onClick={onVale}
              clase={CLASE_ACCION_PRINCIPAL}
            />
            <Boton nombre="Compra de urea" Icono={Receipt} onClick={onCompra} />
            <Boton nombre="Entrada" Icono={Upload} onClick={onEntrada} />
            <Boton nombre="Conteo físico" Icono={ClipboardCheck} onClick={onConteo} />
          </div>
        }
      />

      {(onKardex || onEnvases || onConfiguracion) && (
        <div className="flex flex-wrap gap-2">
          <Boton nombre="Kardex" Icono={BookOpen} onClick={onKardex} clase={HERRAMIENTA} />
          <Boton nombre="Envases" Icono={Package} onClick={onEnvases} clase={HERRAMIENTA} />
          <Boton
            nombre="Configuración"
            Icono={Settings}
            onClick={onConfiguracion}
            clase={HERRAMIENTA}
          />
        </div>
      )}

      {avisos}
      {almacen}
      {movimientos}

      {historial && (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Historial de urea</h2>
            <p className="text-xs text-slate-500">{historial.detalle}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className={`${CLASE_ROTULO} min-w-56 flex-1`}>
              Vista
              <select
                value={historial.vista}
                onChange={(e) => historial.onVista(e.target.value as V)}
                className={CLASE_CAMPO}
              >
                {historial.vistas.map((v) => (
                  <option key={v.valor} value={v.valor}>
                    {v.etiqueta}
                  </option>
                ))}
              </select>
            </label>
            {historial.periodo && (
              <>
                <label className={`${CLASE_ROTULO} min-w-40 flex-1`}>
                  Desde
                  <input
                    type="date"
                    value={historial.periodo.desde}
                    onChange={(e) => historial.periodo!.onDesde(e.target.value)}
                    className={CLASE_CAMPO}
                  />
                </label>
                <label className={`${CLASE_ROTULO} min-w-40 flex-1`}>
                  Hasta
                  <input
                    type="date"
                    value={historial.periodo.hasta}
                    onChange={(e) => historial.periodo!.onHasta(e.target.value)}
                    className={CLASE_CAMPO}
                  />
                </label>
                <button
                  type="button"
                  onClick={historial.periodo.onConsultar}
                  disabled={historial.periodo.cargando}
                  className={CLASE_BOTON}
                >
                  {historial.periodo.cargando ? "Cargando…" : "Consultar"}
                </button>
              </>
            )}
            {historial.exportar && (
              <button
                type="button"
                onClick={historial.exportar.onClick}
                disabled={historial.exportar.deshabilitado}
                title="Exportar este historial a CSV"
                className={CLASE_BOTON}
              >
                <Download size={16} /> Exportar
              </button>
            )}
          </div>
          <div className={CLASE_TARJETA}>{historial.contenido}</div>
        </section>
      )}

      {ventanas}
    </div>
  );
}
