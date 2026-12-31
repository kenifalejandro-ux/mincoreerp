// client/src/components/combustible/TanquetasVistaOperaciones.tsx
//
// Las tanquetas como se ven en «Gestión de operaciones» (maqueta): el filtro por sede, tres cifras y una tarjeta por
// tanqueta con su nivel y sus botones. Solo dibuja: los datos, las ventanas y los permisos son de Tanquetas.tsx.
import { ArrowRight, Check, History, Pencil, Plus, Truck } from "lucide-react";

import type { Tanqueta } from "./Tanquetas";
import Encabezado from "../operaciones/Encabezado";
import { CLASE_BOTON, CLASE_CAMPO, CLASE_ROTULO, CLASE_TARJETA } from "../operaciones/estilos";
import { CLASE_ACCION_PRINCIPAL } from "../operaciones/Ficha";
import Insignia from "../operaciones/Insignia";

const formatear = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 3 });

const BOTON = `${CLASE_BOTON} !h-9 !px-3 !text-xs`;
const BOTON_PRINCIPAL = `${CLASE_ACCION_PRINCIPAL} !h-9 !px-3 !text-xs`;

function Cifra({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className={`${CLASE_TARJETA} px-4 py-3`}>
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{rotulo}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{valor}</p>
    </div>
  );
}

export default function TanquetasVistaOperaciones({
  tanquetas,
  cargando,
  error,
  sedes,
  filtro,
  onFiltro,
  nombreDeSede,
  puedeCrear,
  puedeEditar,
  puedeAsignar,
  puedeRetornar,
  onNueva,
  onEditar,
  onHistorial,
  onAsignar,
  onRecibir,
  onRetornar,
}: {
  /** Las que pasan el filtro de sede. */
  tanquetas: Tanqueta[];
  cargando: boolean;
  error: string | null;
  /** Vacío cuando la empresa tiene una sola sede: ahí no hay qué filtrar. */
  sedes: { id: number; etiqueta: string }[];
  filtro: string;
  onFiltro: (v: string) => void;
  nombreDeSede: (t: Tanqueta) => string;
  puedeCrear: boolean;
  puedeEditar: boolean;
  puedeAsignar: boolean;
  puedeRetornar: boolean;
  onNueva: () => void;
  onEditar: (t: Tanqueta) => void;
  onHistorial: (t: Tanqueta) => void;
  onAsignar: (t: Tanqueta) => void;
  onRecibir: (t: Tanqueta) => void;
  onRetornar: (t: Tanqueta) => void;
}) {
  const activas = tanquetas.filter((t) => t.activa);
  const saldoTotal = activas.reduce((s, t) => s + Number(t.saldo), 0);
  const capacidadTotal = activas.reduce((s, t) => s + Number(t.capacidad), 0);

  return (
    <div className="space-y-4">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Tanquetas"
        detalleAngosto
        detalle="Depósitos de 280 gal: se llenan con el excedente de una recepción o como previsión desde el tanque, y salen a ruta. El saldo es lo que entró menos lo que se cargó en ruta."
        accion={
          puedeCrear && (
            <button type="button" onClick={onNueva} className={CLASE_ACCION_PRINCIPAL}>
              <Plus size={16} /> Nueva tanqueta
            </button>
          )
        }
      />

      {sedes.length > 0 && (
        <label className={`${CLASE_ROTULO} max-w-md`}>
          Filtrar por sede
          <select value={filtro} onChange={(e) => onFiltro(e.target.value)} className={CLASE_CAMPO}>
            <option value="">Todas las sedes</option>
            {sedes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.etiqueta}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <Cifra rotulo="Activas" valor={String(activas.length)} />
        <Cifra rotulo="Combustible en tanquetas" valor={`${formatear(saldoTotal)} gal`} />
        <Cifra rotulo="Espacio libre" valor={`${formatear(capacidadTotal - saldoTotal)} gal`} />
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {cargando && tanquetas.length === 0 && <p className="text-sm text-slate-500">Cargando…</p>}
      {!cargando && !error && tanquetas.length === 0 && (
        <p className={`${CLASE_TARJETA} p-10 text-center text-sm text-slate-500`}>
          Todavía no hay tanquetas registradas.
          {puedeCrear && " Dalas de alta con su código para poder llenarlas con excedentes."}
        </p>
      )}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3.5">
        {tanquetas.map((t) => {
          const capacidad = Number(t.capacidad);
          const saldo = Number(t.saldo);
          const pct = capacidad > 0 ? Math.min(100, Math.max(0, (saldo / capacidad) * 100)) : 0;
          return (
            <article
              key={t.id}
              aria-label={`Tanqueta ${t.codigo}`}
              className={`${CLASE_TARJETA} flex flex-col gap-3 p-4 ${t.activa ? "" : "opacity-60"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    {nombreDeSede(t)}
                  </p>
                  <p className="truncate text-sm font-bold text-slate-900">{t.codigo}</p>
                </div>
                <Insignia tono={!t.activa ? "mal" : t.asignada_vigente ? "info" : "neutro"}>
                  {!t.activa ? "De baja" : t.asignada_vigente ? "En ruta" : "En planta"}
                </Insignia>
              </div>

              <div className="relative grid h-[84px] place-items-center overflow-hidden rounded-xl border-2 border-slate-200 bg-slate-50">
                <span
                  className="absolute inset-x-0 bottom-0 bg-[#84cc16]/45"
                  style={{ height: `${pct}%` }}
                />
                <b className="relative text-xl font-extrabold text-slate-900">
                  {formatear(saldo)} gal
                </b>
              </div>

              <div className="text-xs text-slate-500">
                <p>
                  {t.asignada_vigente ? (
                    <>
                      Va con la unidad <b className="text-slate-700">{t.equipo_asignado}</b>
                    </>
                  ) : (
                    "Sin unidad asignada"
                  )}
                </p>
                <p className="mt-0.5">
                  {pct.toFixed(0)}% de {formatear(capacidad)} gal · libre{" "}
                  {formatear(Number(t.libre))} gal
                </p>
                {(Number(t.entradas_cisterna) > 0 ||
                  Number(t.entradas_prevision) > 0 ||
                  Number(t.entradas_traslado) > 0) && (
                  <p className="mt-0.5">
                    Entró: {formatear(Number(t.entradas_prevision))} del tanque ·{" "}
                    {formatear(Number(t.entradas_cisterna))} de la cisterna
                    {Number(t.entradas_traslado) > 0 &&
                      ` · ${formatear(Number(t.entradas_traslado))} de otra tanqueta`}{" "}
                    · salió {formatear(Number(t.salidas))}
                  </p>
                )}
                {!t.activa && <p className="mt-0.5 text-red-700">De baja: {t.motivo_baja}</p>}
              </div>

              <div className="mt-auto flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onHistorial(t)}
                  aria-label={`Historial de ${t.codigo}`}
                  className={BOTON}
                >
                  <History size={14} /> Historial
                </button>
                {puedeAsignar && t.activa && !t.asignada_vigente && (
                  <button
                    type="button"
                    onClick={() => onAsignar(t)}
                    aria-label={`Asignar ${t.codigo} a una unidad`}
                    className={BOTON_PRINCIPAL}
                  >
                    <Truck size={14} /> Asignar a una unidad
                  </button>
                )}
                {puedeRetornar && t.asignada_vigente && (
                  <button
                    type="button"
                    onClick={() => onRecibir(t)}
                    aria-label={`Recibir ${t.codigo} de vuelta`}
                    className={BOTON}
                  >
                    <Check size={14} /> Recibir de vuelta
                  </button>
                )}
                {puedeRetornar && !t.asignada_vigente && saldo > 0.0005 && (
                  <button
                    type="button"
                    onClick={() => onRetornar(t)}
                    aria-label={`Retornar ${t.codigo} al tanque`}
                    className={BOTON}
                  >
                    <ArrowRight size={14} /> Retornar al tanque
                  </button>
                )}
                {puedeEditar && (
                  <button
                    type="button"
                    onClick={() => onEditar(t)}
                    aria-label={`Editar ${t.codigo}`}
                    className={BOTON}
                  >
                    <Pencil size={14} /> Editar
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
