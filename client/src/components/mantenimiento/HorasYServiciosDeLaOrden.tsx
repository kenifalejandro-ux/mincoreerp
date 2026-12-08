// client/src/components/mantenimiento/HorasYServiciosDeLaOrden.tsx
//
// La sección «Horas y servicios» del panel de una orden (M14): las horas de taller (con o sin mecánico) y los
// servicios externos, y el costo total de la orden (repuestos + mano de obra + servicios). Se anota y se quita
// mientras la orden no esté cancelada: también completada, porque la factura de un taller llega después del cierre.
// Se lee y se guarda con señal. Sin tarifa por hora la mano de obra queda «sin valorizar» y el total es parcial.
import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  avisoDeTarifa,
  costoTotal,
  fechaCorta,
  hoyEnLima,
  leerHoras,
  leerMontoDeServicio,
  textoDelTotal,
  totalDeHoras,
  type CostosDeLaOrden,
} from "./costosDeOrden";
import {
  anotarCostoDeOrden,
  costosDeOrden,
  listarMecanicos,
  quitarCostoDeOrden,
} from "./mantenimientoApi";
import type { MecanicoConCarga } from "./ordenesMantenimiento";
import { soles, type LineaDeRepuesto } from "./repuestosDeOrden";

const caja = "rounded-xl border border-slate-200 bg-white shadow-sm";
const campo =
  "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#BADC1E] sm:min-h-10";
const botonChico =
  "flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-9";

type Tipo = "horas" | "servicios";

export default function HorasYServiciosDeLaOrden({
  ordenId,
  admite,
  puedeEscribir,
  version,
  lineasDeRepuestos,
  onRelerOrden,
}: {
  ordenId: number;
  /** La orden no está cancelada: se puede anotar y quitar. */
  admite: boolean;
  puedeEscribir: boolean;
  /** Cambia cuando la orden se vuelve a leer. */
  version: unknown;
  /** Los repuestos de la orden, para el costo total. */
  lineasDeRepuestos: LineaDeRepuesto[];
  /** El servidor rechazó un cambio (la orden pudo cancelarse): el panel vuelve a leer la orden. */
  onRelerOrden: () => void;
}) {
  const [datos, setDatos] = useState<CostosDeLaOrden | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<Tipo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [mecanicos, setMecanicos] = useState<MecanicoConCarga[]>([]);
  // Lo que se está escribiendo; un código por formulario abierto: un reintento no anota dos veces.
  const [f, setF] = useState({
    uuid: "",
    fecha: "",
    horas: "",
    mecanico: "",
    nota: "",
    descripcion: "",
    proveedor: "",
    monto: "",
  });

  const ultima = useRef(0);
  const cargar = useCallback(() => {
    const esta = ++ultima.current;
    setError(null);
    costosDeOrden(ordenId)
      .then((d) => esta === ultima.current && setDatos(d))
      .catch((e: unknown) => {
        if (esta === ultima.current) setError(e instanceof Error ? e.message : "Error");
      });
  }, [ordenId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar, version]);

  const puedeCambiar = admite && puedeEscribir;

  const abrir = (tipo: Tipo) => {
    setAviso(null);
    setF({
      uuid: crypto.randomUUID(),
      fecha: hoyEnLima(),
      horas: "",
      mecanico: "",
      nota: "",
      descripcion: "",
      proveedor: "",
      monto: "",
    });
    setFormulario(tipo);
    if (tipo === "horas" && mecanicos.length === 0) {
      listarMecanicos()
        .then(setMecanicos)
        .catch(() => undefined);
    }
  };

  const guardar = () => {
    if (!formulario || ocupado) return;
    let cuerpo: Record<string, unknown>;
    if (formulario === "horas") {
      const h = leerHoras(f.horas);
      if ("error" in h) return setAviso(h.error);
      cuerpo = {
        cliente_uuid: f.uuid,
        fecha: f.fecha,
        horas: h.valor,
        ...(f.mecanico ? { mecanico_id: f.mecanico } : {}),
        ...(f.nota.trim() ? { nota: f.nota } : {}),
      };
    } else {
      if (!f.descripcion.trim()) return setAviso("Escribe qué servicio fue.");
      const m = leerMontoDeServicio(f.monto);
      if ("error" in m) return setAviso(m.error);
      cuerpo = {
        cliente_uuid: f.uuid,
        descripcion: f.descripcion,
        monto: m.valor,
        ...(f.proveedor.trim() ? { proveedor: f.proveedor } : {}),
      };
    }
    setOcupado(true);
    setAviso(null);
    anotarCostoDeOrden(ordenId, formulario, cuerpo)
      .then(() => {
        setFormulario(null);
        cargar();
      })
      .catch((e: unknown) => {
        setAviso(e instanceof Error ? e.message : "No se pudo guardar.");
        if (navigator.onLine) onRelerOrden();
      })
      .finally(() => setOcupado(false));
  };

  const quitar = (tipo: Tipo, lineaId: number) => {
    if (ocupado) return;
    setOcupado(true);
    setAviso(null);
    quitarCostoDeOrden(ordenId, tipo, lineaId)
      .then(cargar)
      .catch((e: unknown) => {
        setAviso(e instanceof Error ? e.message : "No se pudo quitar.");
        if (navigator.onLine) {
          cargar();
          onRelerOrden();
        }
      })
      .finally(() => setOcupado(false));
  };

  const total = datos ? costoTotal(lineasDeRepuestos, datos) : null;
  const horas = datos?.horas ?? [];
  const servicios = datos?.servicios ?? [];

  const botonQuitar = (tipo: Tipo, id: number, que: string) =>
    puedeCambiar && (
      <button
        type="button"
        disabled={ocupado}
        aria-label={`Quitar ${que}`}
        onClick={() => quitar(tipo, id)}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 sm:h-9 sm:w-9"
      >
        <X size={16} />
      </button>
    );

  return (
    <section aria-label="Horas y servicios" className={`${caja} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-slate-900">
          Horas y servicios
          <span className="rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
            Nuevo
          </span>
        </h3>
        {puedeCambiar && datos && !formulario && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => abrir("horas")} className={botonChico}>
              <Plus size={14} /> Anotar horas
            </button>
            <button type="button" onClick={() => abrir("servicios")} className={botonChico}>
              <Plus size={14} /> Anotar servicio
            </button>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          No se pudieron leer las horas y servicios. {error}
          <button
            type="button"
            onClick={cargar}
            className="ml-2 min-h-[44px] rounded-lg border border-red-300 bg-white px-3 font-semibold sm:min-h-9"
          >
            Volver a leer
          </button>
        </div>
      )}
      {!datos && !error && <p className="mt-3 text-sm text-slate-500">Cargando…</p>}
      {aviso && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {aviso}
        </p>
      )}

      {datos && horas.length === 0 && servicios.length === 0 && !formulario && (
        <p className="mt-3 text-sm text-slate-500">Todavía no se anotaron horas ni servicios.</p>
      )}

      {horas.length > 0 && (
        <ul aria-label="Horas de taller" className="mt-3 divide-y divide-slate-100">
          {horas.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <div className="min-w-0 flex-1">
                <b className="block text-sm text-slate-900">
                  {h.horas.toLocaleString("es-PE")} h · {h.mecanico ?? "Sin mecánico"}
                </b>
                <span className="break-words text-xs text-slate-600">
                  {fechaCorta(h.fecha)}
                  {h.nota ? ` · ${h.nota}` : ""}
                </span>
              </div>
              {botonQuitar("horas", h.id, `${h.horas} h del ${fechaCorta(h.fecha)}`)}
            </li>
          ))}
        </ul>
      )}
      {servicios.length > 0 && (
        <ul aria-label="Servicios externos" className="mt-3 divide-y divide-slate-100">
          {servicios.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              <div className="min-w-0 flex-1">
                <b className="block break-words text-sm text-slate-900">{s.descripcion}</b>
                <span className="break-words text-xs text-slate-600">
                  {s.proveedor ?? "Proveedor sin anotar"} · {soles(s.monto)}
                </span>
              </div>
              {botonQuitar("servicios", s.id, s.descripcion)}
            </li>
          ))}
        </ul>
      )}

      {formulario && puedeCambiar && (
        <form
          aria-label={formulario === "horas" ? "Anotar horas" : "Anotar servicio"}
          onSubmit={(e) => {
            e.preventDefault();
            guardar();
          }}
          className="mt-3 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2"
        >
          {formulario === "horas" ? (
            <>
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Horas
                <input
                  autoFocus
                  inputMode="decimal"
                  className={campo}
                  value={f.horas}
                  onChange={(e) => setF({ ...f, horas: e.target.value })}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Fecha
                <input
                  type="date"
                  max={hoyEnLima()}
                  className={campo}
                  value={f.fecha}
                  onChange={(e) => setF({ ...f, fecha: e.target.value })}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Mecánico
                <select
                  className={campo}
                  value={f.mecanico}
                  onChange={(e) => setF({ ...f, mecanico: e.target.value })}
                >
                  <option value="">Sin mecánico</option>
                  {mecanicos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Nota (opcional)
                <input
                  maxLength={200}
                  className={campo}
                  value={f.nota}
                  onChange={(e) => setF({ ...f, nota: e.target.value })}
                />
              </label>
            </>
          ) : (
            <>
              <label className="grid gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">
                Servicio
                <input
                  autoFocus
                  maxLength={200}
                  className={campo}
                  value={f.descripcion}
                  onChange={(e) => setF({ ...f, descripcion: e.target.value })}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Proveedor (opcional)
                <input
                  maxLength={150}
                  className={campo}
                  value={f.proveedor}
                  onChange={(e) => setF({ ...f, proveedor: e.target.value })}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-600">
                Monto (S/)
                <input
                  inputMode="decimal"
                  className={campo}
                  value={f.monto}
                  onChange={(e) => setF({ ...f, monto: e.target.value })}
                />
              </label>
            </>
          )}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button
              type="submit"
              disabled={ocupado}
              className="min-h-[44px] rounded-lg bg-[#BADC1E] px-4 text-sm font-semibold text-[#0A1014] hover:brightness-95 disabled:opacity-50 sm:min-h-9"
            >
              {ocupado ? "Guardando…" : "Guardar"}
            </button>
            <button type="button" onClick={() => setFormulario(null)} className={botonChico}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {datos && horas.length > 0 && datos.tarifa_hora === null && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          {avisoDeTarifa(datos)}
        </p>
      )}
      {total && (
        <div aria-label="Costo de la orden" className="mt-4 border-t border-slate-100 pt-3">
          <p className="text-sm font-semibold text-slate-900">{textoDelTotal(total)}</p>
          <p className="mt-1 text-xs text-slate-600">
            Repuestos {soles(total.repuestos)} · Mano de obra{" "}
            {total.mano_de_obra === null
              ? `sin valorizar (${totalDeHoras(horas).toLocaleString("es-PE")} h)`
              : soles(total.mano_de_obra)}{" "}
            · Servicios {soles(total.servicios)}
          </p>
        </div>
      )}
    </section>
  );
}
