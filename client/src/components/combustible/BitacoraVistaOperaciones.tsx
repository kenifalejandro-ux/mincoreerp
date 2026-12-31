// client/src/components/combustible/BitacoraVistaOperaciones.tsx
//
// La Bitácora dentro de «Gestión de operaciones», con el formato de la maqueta. Los datos, los filtros y la exportación
// son los de CombustiblePanel: aquí solo se dibuja.
import { Download } from "lucide-react";

import { ACCIONES_QUE_AFLOJAN, ETIQUETA_ACCION } from "./auditoriaDatos";
import type { EventoBitacora } from "./auditoriaDatos";
import Encabezado from "../operaciones/Encabezado";
import {
  CLASE_BOTON,
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_FILA,
  CLASE_ROTULO,
  CLASE_TARJETA,
} from "../operaciones/estilos";
import Insignia from "../operaciones/Insignia";

/** Valor de «Qué hizo» que no es una acción: todas las que aflojan un control. */
const SOLO_AFLOJAN = "solo-aflojan";

/** La pastilla ya dice que reduce la vigilancia: el «⚠» del nombre sobra en la tabla. */
const nombreDeAccion = (accion: string) => (ETIQUETA_ACCION[accion] ?? accion).replace(/^⚠ /, "");

/** «26/11 09:12»; el año solo cuando no es el actual. */
function cuando(iso: string): string {
  const fecha = new Date(iso);
  const otroAnio = fecha.getFullYear() !== new Date().getFullYear();
  return fecha
    .toLocaleString("es-PE", {
      day: "2-digit",
      month: "2-digit",
      year: otroAnio ? "numeric" : undefined,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
    .replace(",", "");
}

interface Props {
  /** Los movimientos que pasan los filtros. */
  filas: EventoBitacora[];
  total: number;
  cargando: boolean;
  usuarios: string[];
  acciones: string[];
  desde: string;
  hasta: string;
  quien: string;
  accion: string;
  soloAflojan: boolean;
  cambiarDesde: (v: string) => void;
  cambiarHasta: (v: string) => void;
  cambiarQuien: (v: string) => void;
  cambiarQueHizo: (accion: string, soloAflojan: boolean) => void;
  limpiar: () => void;
  exportar: () => void;
}

export default function BitacoraVistaOperaciones(p: Props) {
  const vacio = p.cargando
    ? "Cargando..."
    : p.total === 0
      ? "Todavía no hay movimientos."
      : p.filas.length === 0
        ? "Ningún movimiento coincide con los filtros."
        : null;

  return (
    <div className="space-y-4">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Bitácora del módulo"
        detalle="Quién cambió qué, y cuándo. Los cambios que reducen la vigilancia van marcados."
        accion={
          <button
            type="button"
            onClick={p.exportar}
            disabled={p.filas.length === 0}
            className={`ml-auto ${CLASE_BOTON}`}
          >
            <Download className="h-4 w-4" /> Exportar
          </button>
        }
      />

      <div className="grid items-end gap-3 sm:grid-cols-3 lg:grid-cols-5">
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
        <label className={CLASE_ROTULO}>
          Quién
          <select
            value={p.quien}
            onChange={(e) => p.cambiarQuien(e.target.value)}
            className={CLASE_CAMPO}
          >
            <option value="">Todos</option>
            {p.usuarios.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
        <label className={CLASE_ROTULO}>
          Qué hizo
          <select
            value={p.soloAflojan ? SOLO_AFLOJAN : p.accion}
            onChange={(e) =>
              e.target.value === SOLO_AFLOJAN
                ? p.cambiarQueHizo("", true)
                : p.cambiarQueHizo(e.target.value, false)
            }
            className={CLASE_CAMPO}
          >
            <option value="">Todo</option>
            <option value={SOLO_AFLOJAN}>Solo los que reducen la vigilancia</option>
            {p.acciones.map((a) => (
              <option key={a} value={a}>
                {ETIQUETA_ACCION[a] ?? a}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={p.limpiar} className={CLASE_BOTON}>
          Limpiar
        </button>
      </div>

      <div className={`overflow-x-auto ${CLASE_TARJETA}`}>
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className={CLASE_CABECERA}>
              <th className="px-3 py-3">Cuándo</th>
              <th className="px-3 py-3">Quién</th>
              <th className="px-3 py-3">Qué hizo</th>
              <th className="px-3 py-3">Detalle</th>
            </tr>
          </thead>
          <tbody className="text-slate-700">
            {vacio !== null && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                  {vacio}
                </td>
              </tr>
            )}
            {!p.cargando &&
              p.filas.map((e) => {
                const cambios = (e.detalle.aflojados ?? []) as Array<{
                  control: string;
                  de: string;
                  a: string;
                }>;
                const motivo = typeof e.detalle.motivo === "string" ? e.detalle.motivo : null;
                return (
                  <tr key={e.id} className={CLASE_FILA}>
                    <td className="whitespace-nowrap px-3 py-3">{cuando(e.creado_en)}</td>
                    <td className="px-3 py-3">{e.usuario}</td>
                    <td className="px-3 py-3">
                      <b className="text-slate-900">{nombreDeAccion(e.accion)}</b>
                      {ACCIONES_QUE_AFLOJAN.has(e.accion) && (
                        <span className="mt-1 block">
                          <Insignia tono="aviso">Reduce la vigilancia</Insignia>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {cambios.length > 0 ? (
                        cambios.map((c, i) => (
                          <span key={i} className="block">
                            {c.control}: {c.de} → <strong>{c.a}</strong>
                          </span>
                        ))
                      ) : typeof e.detalle.codigo === "string" ? (
                        e.detalle.codigo
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      {motivo && (
                        <span className="mt-0.5 block text-xs text-slate-500">
                          Motivo: {motivo}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {p.total > 0 && (
        <p className="text-right text-xs text-slate-500">
          {p.filas.length} de {p.total}
        </p>
      )}
    </div>
  );
}
