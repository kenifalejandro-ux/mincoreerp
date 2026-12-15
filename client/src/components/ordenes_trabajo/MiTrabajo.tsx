// client/src/components/ordenes_trabajo/MiTrabajo.tsx
//
// «Mi trabajo»: lo que ve el mecánico en Órdenes de trabajo. Solo sus órdenes; en cada una la empieza, marca las
// tareas, anota los repuestos que usó y la completa. Sin precios ni costos. Pensada también para el celular.
import { useCallback, useEffect, useState, type FormEvent } from "react";

import AvisoDeFirma from "./AvisoDeFirma";
import FotosDeOrden from "./FotosDeOrden";
import {
  activoDe,
  marcarMiTrabajoVisto,
  miTrabajoEsNuevo,
  pendientes,
  terminadas,
  tiempoContado,
  type OrdenDeMiTrabajo,
  type ResumenDelMecanico,
} from "./miTrabajo";
import { apiFetch } from "../../services/apiClient";

const API = "/api/erp/ordenes_trabajo";
const boton =
  "min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const principal =
  "min-h-[44px] rounded-lg bg-[#BADC1E] px-5 text-sm font-bold text-[#0A1014] hover:brightness-95 disabled:opacity-50";
const campo =
  "h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-[#84cc16]";

async function pedir<T>(ruta: string, opciones?: { method: string; body?: unknown }): Promise<T> {
  const res = await apiFetch(`${API}${ruta}`, {
    method: opciones?.method ?? "GET",
    ...(opciones?.body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(opciones.body),
        }
      : {}),
  });
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(datos.message || "No se pudo completar la acción.");
  return datos as T;
}
const mensaje = (e: unknown) =>
  e instanceof TypeError
    ? "Sin conexión: esto necesita señal."
    : e instanceof Error
      ? e.message
      : "Error";

interface Tarea {
  id: number;
  descripcion: string;
  hecha: boolean;
}
interface Linea {
  id: number;
  descripcion: string;
  cantidad: number;
  estado: string;
}
interface DelCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  stock: number;
}

function Cronometro({ desde }: { desde: string }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <p className="text-sm font-semibold text-slate-700">
      Trabajando{" "}
      <span role="timer" className="font-mono text-lg font-bold">
        {tiempoContado(desde, ahora)}
      </span>
    </p>
  );
}

function Trabajo({ orden, onCambio }: { orden: OrdenDeMiTrabajo; onCambio: () => void }) {
  const [tareas, setTareas] = useState<Tarea[] | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [conAlmacen, setConAlmacen] = useState(false);
  const [texto, setTexto] = useState("");
  const [catalogo, setCatalogo] = useState<DelCatalogo[]>([]);
  const [elegido, setElegido] = useState<DelCatalogo | null>(null);
  const [cantidad, setCantidad] = useState("1");
  const [nota, setNota] = useState("");
  /** `null`: no se está pausando; si no, el motivo que se escribe. */
  const [motivo, setMotivo] = useState<string | null>(null);
  const [clave, setClave] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const abierta = orden.estado === "abierta" || orden.estado === "en_progreso";

  const cargar = useCallback(
    () =>
      Promise.all([
        pedir<{ tareas: Tarea[] }>(`/${orden.id}`),
        pedir<{ con_almacen: boolean; lineas: Linea[] }>(`/${orden.id}/repuestos`),
      ])
        .then(([d, r]) => {
          setTareas(d.tareas);
          setLineas(r.lineas);
          setConAlmacen(r.con_almacen);
        })
        .catch((e: unknown) => setError(mensaje(e))),
    [orden.id]
  );
  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (!conAlmacen || elegido || texto.trim().length < 2) return;
    let vigente = true;
    pedir<{ items: DelCatalogo[] }>(`/repuestos/catalogo?q=${encodeURIComponent(texto.trim())}`)
      .then((c) => {
        if (vigente) setCatalogo(c.items);
      })
      .catch(() => {
        if (vigente) setCatalogo([]);
      });
    return () => {
      vigente = false;
    };
  }, [texto, conAlmacen, elegido]);

  const hacer = async (accion: () => Promise<unknown>, despues: () => unknown = cargar) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      await accion();
      await despues();
    } catch (e) {
      setError(mensaje(e));
    } finally {
      setOcupado(false);
    }
  };

  // Se marca al instante; si el servidor no lo acepta, vuelve a como estaba y avisa.
  const marcar = (id: number, hecha: boolean) => {
    const poner = (v: boolean) =>
      setTareas((ts) => ts?.map((t) => (t.id === id ? { ...t, hecha: v } : t)) ?? ts);
    poner(hecha);
    setError(null);
    pedir(`/${orden.id}/tareas`, { method: "PATCH", body: { marcar: [{ id, hecha }] } }).catch(
      (e: unknown) => {
        poner(!hecha);
        setError(mensaje(e));
      }
    );
  };

  const anotar = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(cantidad);
    if (!texto.trim() || !Number.isInteger(n) || n < 1) {
      setError("Escribe el repuesto y una cantidad de al menos 1.");
      return;
    }
    hacer(async () => {
      await pedir(`/${orden.id}/repuestos`, {
        method: "POST",
        body: {
          cliente_uuid: clave,
          ...(elegido ? { repuesto_id: elegido.id } : { descripcion: texto.trim() }),
          cantidad: n,
        },
      });
      setTexto("");
      setElegido(null);
      setCatalogo([]);
      setCantidad("1");
      setClave(crypto.randomUUID());
    });
  };

  const pausa = (cuerpo: { accion: "pausar"; motivo: string } | { accion: "reanudar" }) =>
    hacer(async () => {
      await pedir(`/${orden.id}/pausa`, { method: "PATCH", body: cuerpo });
      setMotivo(null);
    }, onCambio);

  const cambiarEstado = (estado: "en_progreso" | "completada") =>
    hacer(
      () =>
        pedir(`/${orden.id}/estado`, {
          method: "PATCH",
          body: {
            estado,
            ...(estado === "completada" && nota.trim()
              ? { observaciones_cierre: nota.trim() }
              : {}),
          },
        }),
      onCambio
    );

  return (
    <div className="space-y-4 border-t border-slate-100 p-4">
      {orden.descripcion && <p className="text-sm text-slate-600">{orden.descripcion}</p>}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {tareas === null && !error && <p className="text-sm text-slate-500">Cargando…</p>}
      {orden.estado !== "completada" && (
        <AvisoDeFirma ordenId={orden.id} version={orden.estado} paraCompletar />
      )}
      <FotosDeOrden ordenId={orden.id} estado={orden.estado} puedeEscribir />

      {tareas !== null && tareas.length > 0 && (
        <section aria-label="Tareas">
          <h3 className="text-sm font-bold text-slate-800">
            Tareas · {tareas.filter((t) => t.hecha).length} de {tareas.length}
          </h3>
          <ul className="mt-1">
            {tareas.map((t) => (
              <li key={t.id}>
                <label className="flex min-h-[44px] items-center gap-3 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0 accent-[#4d7c0f]"
                    checked={t.hecha}
                    disabled={!abierta}
                    onChange={(e) => marcar(t.id, e.target.checked)}
                  />
                  {t.descripcion}
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Repuestos usados" className="space-y-2">
        <h3 className="text-sm font-bold text-slate-800">Repuestos usados</h3>
        {lineas.length === 0 && <p className="text-sm text-slate-500">Ninguno todavía.</p>}
        <ul className="space-y-1">
          {lineas.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-words">
                {l.cantidad} × {l.descripcion}
              </span>
              {abierta && (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() =>
                    hacer(() => pedir(`/${orden.id}/repuestos/${l.id}`, { method: "DELETE" }))
                  }
                  aria-label={`Quitar ${l.descripcion}`}
                  className="min-h-[44px] shrink-0 px-2 text-xs font-bold text-red-600"
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
        {abierta && (
          <form onSubmit={anotar} className="flex flex-wrap gap-2">
            <input
              aria-label="Repuesto"
              value={texto}
              maxLength={200}
              autoComplete="off"
              placeholder={conAlmacen ? "Busca en Almacén o escribe" : "Escribe el repuesto"}
              onChange={(e) => {
                setTexto(e.target.value);
                setElegido(null);
                setCatalogo([]);
              }}
              className={`${campo} flex-1 basis-52`}
            />
            <input
              aria-label="Cantidad"
              inputMode="numeric"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              className={`${campo} w-20`}
            />
            <button type="submit" disabled={ocupado} className={boton}>
              Anotar
            </button>
            {catalogo.length > 0 && (
              <ul className="basis-full rounded-lg border border-slate-200">
                {catalogo.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setElegido(r);
                        setTexto(`${r.codigo} · ${r.nombre}`);
                        setCatalogo([]);
                      }}
                      className="min-h-[44px] w-full px-3 text-left text-sm hover:bg-slate-50"
                    >
                      {r.codigo} · {r.nombre} <small className="text-slate-500">({r.stock})</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>
        )}
      </section>

      {orden.estado === "abierta" && (
        <button
          type="button"
          disabled={ocupado}
          onClick={() => cambiarEstado("en_progreso")}
          className={`${principal} w-full sm:w-auto`}
        >
          Empezar
        </button>
      )}
      {orden.estado === "en_progreso" && (
        <div className="space-y-3">
          {orden.espera_motivo ? (
            <p className="rounded-lg bg-amber-100 p-3 text-sm font-semibold text-amber-800">
              En espera: {orden.espera_motivo}
            </p>
          ) : (
            orden.cronometro_desde && <Cronometro desde={orden.cronometro_desde} />
          )}

          {orden.espera_motivo || !orden.cronometro_desde ? (
            <button
              type="button"
              disabled={ocupado}
              onClick={() => pausa({ accion: "reanudar" })}
              className={`${boton} w-full sm:w-auto`}
            >
              Reanudar
            </button>
          ) : motivo === null ? (
            <button
              type="button"
              disabled={ocupado}
              onClick={() => setMotivo("")}
              className={`${boton} w-full sm:w-auto`}
            >
              Pausar
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (motivo.trim().length < 3) setError("Escribe por qué se pausa.");
                else pausa({ accion: "pausar", motivo: motivo.trim() });
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                autoFocus
                aria-label="Motivo de la pausa"
                value={motivo}
                maxLength={200}
                placeholder="¿Por qué se pausa? (ej. falta un repuesto)"
                onChange={(e) => setMotivo(e.target.value)}
                className={`${campo} flex-1 basis-52`}
              />
              <button type="submit" disabled={ocupado} className={boton}>
                Guardar pausa
              </button>
              <button type="button" onClick={() => setMotivo(null)} className={boton}>
                Cancelar
              </button>
            </form>
          )}

          <textarea
            aria-label="Nota de cierre"
            value={nota}
            maxLength={2000}
            rows={2}
            placeholder="Nota de cierre (opcional): qué hiciste"
            onChange={(e) => setNota(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-3 text-sm outline-none focus:border-[#84cc16]"
          />
          <button
            type="button"
            disabled={ocupado}
            onClick={() => cambiarEstado("completada")}
            className={`${principal} w-full sm:w-auto`}
          >
            Completar orden
          </button>
        </div>
      )}
    </div>
  );
}

export default function MiTrabajo() {
  const [ordenes, setOrdenes] = useState<OrdenDeMiTrabajo[] | null>(null);
  const [contadores, setContadores] = useState<ResumenDelMecanico | null>(null);
  const [ver, setVer] = useState<"pendientes" | "terminadas">("pendientes");
  const [abierta, setAbierta] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [esNuevo] = useState(miTrabajoEsNuevo);

  const cargar = useCallback(
    () =>
      Promise.all([
        pedir<{ data: OrdenDeMiTrabajo[] }>("?pageSize=200"),
        pedir<ResumenDelMecanico>("/mecanico/resumen"),
      ]),
    []
  );
  const recargar = useCallback(async () => {
    try {
      const [lista, resumen] = await cargar();
      setOrdenes(lista.data);
      setContadores(resumen);
      setError(null);
    } catch (e: unknown) {
      setError(mensaje(e));
    }
  }, [cargar]);
  useEffect(() => {
    let vigente = true;
    cargar()
      .then(([lista, resumen]) => {
        if (!vigente) return;
        setOrdenes(lista.data);
        setContadores(resumen);
        setError(null);
      })
      .catch((e: unknown) => {
        if (vigente) setError(mensaje(e));
      });
    marcarMiTrabajoVisto();
    return () => {
      vigente = false;
    };
  }, [cargar]);

  const lista = (ver === "pendientes" ? pendientes : terminadas)(ordenes ?? []);

  return (
    <div className="mx-auto max-w-3xl p-3 sm:p-6">
      <h1 className="text-xl font-bold text-slate-800">
        Mi trabajo
        {esNuevo && (
          <span className="ml-2 rounded-full bg-[#BADC1E] px-1.5 py-0.5 align-middle text-[9px] font-extrabold text-[#0A1014]">
            Nuevo
          </span>
        )}
      </h1>
      <p className="text-sm text-slate-500">Las órdenes que tienes asignadas.</p>

      <section
        aria-label="Resumen de mis órdenes"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        {(
          [
            ["Pendiente", contadores?.pendiente],
            ["En progreso", contadores?.en_progreso],
            ["Vencido", contadores?.vencido],
            ["Vence hoy", contadores?.vence_hoy],
          ] as const
        ).map(([titulo, valor]) => (
          <article
            key={titulo}
            className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
          >
            <h2 className="text-xs font-semibold text-slate-500">{titulo}</h2>
            <p className="mt-1 text-2xl font-bold text-slate-900">{valor ?? "—"}</p>
          </article>
        ))}
      </section>

      <div className="my-4 flex gap-2">
        {(["pendientes", "terminadas"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={ver === v}
            onClick={() => setVer(v)}
            className={`${boton} ${ver === v ? "!border-[#BADC1E] !bg-[#BADC1E] !text-[#0A1014]" : ""}`}
          >
            {v === "pendientes" ? "Pendientes" : "Terminadas"} (
            {(v === "pendientes" ? pendientes : terminadas)(ordenes ?? []).length})
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
          <button type="button" onClick={() => recargar()} className={`${boton} mt-2 block`}>
            Reintentar
          </button>
        </div>
      )}
      {ordenes === null && !error && <p className="text-sm text-slate-500">Cargando…</p>}
      {ordenes !== null && lista.length === 0 && (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {ver === "pendientes"
            ? "No tienes órdenes pendientes."
            : "Todavía no terminaste ninguna."}
        </p>
      )}

      <ul className="space-y-3">
        {lista.map((o) => (
          <li key={o.id} className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <button
              type="button"
              aria-expanded={abierta === o.id}
              onClick={() => setAbierta(abierta === o.id ? null : o.id)}
              className="w-full p-4 text-left"
            >
              <span className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span
                  className={`rounded-full px-2.5 py-0.5 ${
                    o.espera_motivo
                      ? "bg-amber-100 text-amber-800"
                      : o.estado === "en_progreso"
                        ? "bg-blue-100 text-blue-700"
                        : o.estado === "completada"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {o.espera_motivo
                    ? "En espera"
                    : o.estado === "en_progreso"
                      ? "En progreso"
                      : o.estado === "completada"
                        ? "Completada"
                        : "Abierta"}
                </span>
                <span className="text-slate-500">OT #{o.id}</span>
                <span
                  className={`capitalize ${
                    o.prioridad === "urgente" || o.prioridad === "alta"
                      ? "text-red-700"
                      : "text-slate-500"
                  }`}
                >
                  {o.prioridad}
                </span>
              </span>
              <span className="mt-1 block break-words text-base font-semibold text-slate-900">
                {o.titulo}
              </span>
              <span className="block text-sm text-slate-500">
                {activoDe(o)}
                {o.fecha_limite && ` · Vence ${o.fecha_limite}`}
              </span>
            </button>
            {abierta === o.id && <Trabajo orden={o} onCambio={recargar} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
