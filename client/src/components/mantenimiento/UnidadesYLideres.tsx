// client/src/components/mantenimiento/UnidadesYLideres.tsx
//
// El panel «Unidades y líderes» de Configuración (#740): cada unidad con su conductor y el líder a cargo. El
// administrador la pasa a otro líder (una, varias marcadas o todo el equipo de un líder), con un motivo libre:
// descanso, vacaciones, cambio de turno, rotación de personal… Cada cambio queda en el historial.
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  cancelarRegreso,
  historialDeTraspasos,
  repartoDeUnidades,
  traspasarEquipo,
  traspasarUnidades,
  type RepartoDeUnidades,
  type ResultadoDeTraspaso,
  type TraspasoRegistrado,
  type UnidadDelReparto,
} from "./mantenimientoApi";
import {
  areasDelReparto,
  diaDeRegreso,
  fechaCorta,
  filtrarUnidades,
  FILTROS_INICIALES,
  resumenDelTraspaso,
  SIN_AREA,
  SIN_LIDER,
  TODAS_LAS_AREAS,
  type FiltrosDelReparto,
} from "./repartoDeUnidades";
import TraspasoDeUnidades from "./TraspasoDeUnidades";

type Pendiente =
  { tipo: "unidades"; unidades: number[]; aLiderId: string | null } | { tipo: "equipo" };

const ETIQUETA_DE_REGRESO = {
  pendiente: "vuelve sola",
  devuelto: "ya volvió",
  cancelado: "regreso cancelado",
  no_devuelto: "no se pudo devolver",
} as const;

const campo =
  "h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 outline-none focus:border-[#84cc16]";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" });

export default function UnidadesYLideres() {
  const [datos, setDatos] = useState<RepartoDeUnidades | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [filtros, setFiltros] = useState<FiltrosDelReparto>(FILTROS_INICIALES);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [deLider, setDeLider] = useState("");
  const [aLider, setALider] = useState("");
  const [historial, setHistorial] = useState<TraspasoRegistrado[] | null>(null);

  const cargar = useCallback(
    () =>
      repartoDeUnidades()
        .then((d) => {
          setDatos(d);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo cargar.")),
    []
  );
  useEffect(() => {
    cargar();
  }, [cargar]);

  const verHistorial = useCallback(
    () =>
      historialDeTraspasos(20)
        .then(setHistorial)
        .catch(() => setHistorial([])),
    []
  );

  const visibles = useMemo(
    () => (datos ? filtrarUnidades(datos.unidades, filtros) : []),
    [datos, filtros]
  );
  const areas = useMemo(() => areasDelReparto(datos?.unidades ?? []), [datos]);
  const nombreDe = (id: string | null) =>
    id ? (datos?.lideres.find((l) => l.id === id)?.nombre ?? "—") : "Sin líder";

  const alternar = (id: number) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const marcarVisibles = (marcar: boolean) =>
    setMarcadas(marcar ? new Set(visibles.map((u) => u.id)) : new Set());

  const terminar = async (r: ResultadoDeTraspaso) => {
    setPendiente(null);
    setMarcadas(new Set());
    setDeLider("");
    setALider("");
    setAviso(resumenDelTraspaso(r));
    await cargar();
    if (historial !== null) await verHistorial();
  };

  const confirmar = async (motivo: string, hasta: string | null) => {
    if (!pendiente) return;
    const r =
      pendiente.tipo === "unidades"
        ? await traspasarUnidades(pendiente.unidades, pendiente.aLiderId, motivo, hasta)
        : await traspasarEquipo(deLider, aLider, motivo, hasta);
    await terminar(r);
  };

  const quitarRegreso = async (traspasoId: number, placa: string) => {
    try {
      await cancelarRegreso(traspasoId);
      setAviso(`${placa} se queda con el líder que tiene ahora; ya no vuelve sola.`);
      await cargar();
      if (historial !== null) await verHistorial();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo quitar el regreso.");
    }
  };

  const conUnidades = datos?.lideres.filter((l) => l.unidades > 0) ?? [];
  const placas = (ids: number[]) =>
    ids.length === 1
      ? (datos?.unidades.find((u) => u.id === ids[0])?.placa_codigo ?? "la unidad")
      : `${ids.length} unidades`;

  return (
    <section
      aria-label="Unidades y líderes"
      className="bg-white border border-slate-200 rounded-xl shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 px-5 py-4 border-b border-slate-200">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
            Qué líder está a cargo de cada unidad
          </p>
          <h2 className="text-lg font-semibold text-slate-900">
            Unidades y líderes
            <span className="ml-2 px-1.5 py-0.5 rounded-full bg-[#BADC1E] text-[#0A1014] text-[9px] font-extrabold normal-case align-middle">
              Nuevo
            </span>
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setPendiente({ tipo: "equipo" })}
          disabled={conUnidades.length === 0 || (datos?.lideres.length ?? 0) < 2}
          className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Pasar todo el equipo de un líder…
        </button>
      </div>

      <div className="p-5 space-y-3">
        {error && (
          <p
            role="alert"
            className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
          >
            {error}
          </p>
        )}
        {aviso && (
          <p
            role="status"
            className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3"
          >
            {aviso}
          </p>
        )}
        {datos === null && !error && <p className="text-sm text-slate-500">Cargando…</p>}
        {datos !== null && datos.lideres.length === 0 && (
          <p className="text-sm text-slate-500">
            Todavía no hay líderes. Crea usuarios con el perfil «Líder de mina» o «Líder de mina 2»
            en Usuarios.
          </p>
        )}

        {datos !== null && datos.lideres.length > 0 && (
          <>
            <ul className="flex flex-wrap gap-2" aria-label="Unidades por líder">
              {datos.lideres.map((l) => (
                <li
                  key={l.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  {l.nombre}{" "}
                  <span className="font-medium text-slate-500">
                    · {l.unidades === 1 ? "1 unidad" : `${l.unidades} unidades`}
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-2">
              <input
                value={filtros.texto}
                onChange={(e) => setFiltros({ ...filtros, texto: e.target.value })}
                placeholder="Buscar placa, tipo, conductor o área..."
                aria-label="Buscar unidad"
                className={`${campo} w-full sm:w-72`}
              />
              <select
                value={filtros.area}
                onChange={(e) => setFiltros({ ...filtros, area: e.target.value })}
                aria-label="Filtrar por área"
                className={campo}
              >
                <option value={TODAS_LAS_AREAS}>Todas las áreas</option>
                {areas.nombres.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
                {areas.haySinArea && <option value={SIN_AREA}>Sin área</option>}
              </select>
              <label className="flex items-center gap-1.5 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={filtros.soloSinLider}
                  onChange={(e) => setFiltros({ ...filtros, soloSinLider: e.target.checked })}
                />
                Solo sin líder
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 min-h-9">
              <label className="flex items-center gap-1.5 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={visibles.length > 0 && visibles.every((u) => marcadas.has(u.id))}
                  onChange={(e) => marcarVisibles(e.target.checked)}
                  aria-label="Marcar todas las unidades de la lista"
                />
                Marcar las {visibles.length} de la lista
              </label>
              {marcadas.size > 0 && (
                <select
                  value=""
                  onChange={(e) =>
                    setPendiente({
                      tipo: "unidades",
                      unidades: [...marcadas],
                      aLiderId: e.target.value === SIN_LIDER ? null : e.target.value,
                    })
                  }
                  aria-label={`Pasar las ${marcadas.size} unidades marcadas a`}
                  className={`${campo} font-semibold`}
                >
                  <option value="">
                    Pasar {marcadas.size === 1 ? "la marcada" : `las ${marcadas.size} marcadas`} a…
                  </option>
                  {datos.lideres.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nombre}
                    </option>
                  ))}
                  <option value={SIN_LIDER}>Sin líder</option>
                </select>
              )}
            </div>

            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {visibles.length === 0 && (
                <li className="px-4 py-3 text-sm text-slate-500">
                  Ninguna unidad coincide con el filtro.
                </li>
              )}
              {visibles.map((u: UnidadDelReparto) => (
                <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                  <input
                    type="checkbox"
                    checked={marcadas.has(u.id)}
                    onChange={() => alternar(u.id)}
                    aria-label={`Marcar ${u.placa_codigo}`}
                  />
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm font-semibold text-slate-900">{u.placa_codigo}</p>
                    <p className="text-xs text-slate-500">
                      {[u.tipo, u.marca, u.modelo].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="basis-40 text-xs text-slate-600">
                    <p>
                      <span className="text-slate-400">Conductor: </span>
                      {u.conductor ?? "—"}
                    </p>
                    <p>
                      <span className="text-slate-400">Área: </span>
                      {u.area ?? "Sin área"}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <select
                      value={u.lider_id ?? SIN_LIDER}
                      onChange={(e) => {
                        const nuevo = e.target.value === SIN_LIDER ? null : e.target.value;
                        if (nuevo === u.lider_id) return;
                        setPendiente({ tipo: "unidades", unidades: [u.id], aLiderId: nuevo });
                      }}
                      aria-label={`Líder a cargo de ${u.placa_codigo}`}
                      className={campo}
                    >
                      <option value={SIN_LIDER}>Sin líder</option>
                      {datos.lideres.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.nombre}
                        </option>
                      ))}
                    </select>
                    {u.regreso?.estado === "pendiente" && (
                      <small className="text-[11px] text-slate-600">
                        Vuelve a {u.regreso.a_nombre ?? "su líder"} el{" "}
                        {diaDeRegreso(u.regreso.hasta)}{" "}
                        <button
                          type="button"
                          onClick={() => void quitarRegreso(u.regreso!.traspaso_id, u.placa_codigo)}
                          aria-label={`Quitar el regreso de ${u.placa_codigo}`}
                          className="font-semibold text-slate-700 underline"
                        >
                          Quitar regreso
                        </button>
                      </small>
                    )}
                    {u.regreso?.estado === "no_devuelto" && (
                      <small role="note" className="text-[11px] font-semibold text-amber-700">
                        No se pudo devolver a {u.regreso.a_nombre ?? "su líder"} (ya no está
                        disponible). Elige el líder a cargo.
                      </small>
                    )}
                    {u.por_area.length > 0 && (
                      <small className="text-[11px] text-slate-500">
                        También por área: {u.por_area.map((a) => a.nombre).join(", ")}
                      </small>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            <details
              onToggle={(e) => {
                if ((e.currentTarget as HTMLDetailsElement).open && historial === null) {
                  void verHistorial();
                }
              }}
            >
              <summary className="cursor-pointer text-sm font-semibold text-slate-700">
                Historial de cambios
              </summary>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-600">
                {historial === null && <li className="text-slate-500">Cargando…</li>}
                {historial?.length === 0 && (
                  <li className="text-slate-500">Todavía no hay cambios.</li>
                )}
                {historial?.map((h) => (
                  <li key={h.id}>
                    <b className="text-slate-800">{h.placa_codigo}</b>: {h.de_nombre ?? "Sin líder"}{" "}
                    → {h.a_nombre ?? "Sin líder"} · {h.motivo}
                    <span className="text-slate-400">
                      {" "}
                      · {h.cambiado_por_nombre ?? "Automático"} · {fecha(h.cambiado_en)}
                    </span>
                    {h.hasta && (
                      <span className="text-slate-500">
                        {" "}
                        · temporal hasta el {fechaCorta(h.hasta)}
                        {h.regreso_estado ? ` (${ETIQUETA_DE_REGRESO[h.regreso_estado]})` : ""}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </details>
            <small className="block text-xs text-slate-500">
              Una unidad tiene un solo líder a la vez. Aquí solo se mueven las unidades asignadas de
              una en una; lo que un líder alcanza por persona, turno o área se cambia en «Líderes y
              su alcance».
            </small>
          </>
        )}
      </div>

      {pendiente?.tipo === "unidades" && datos && (
        <TraspasoDeUnidades
          titulo={`Pasar ${placas(pendiente.unidades)}`}
          detalle={`A cargo de: ${nombreDe(pendiente.aLiderId)}.`}
          motivosUsados={datos.motivos}
          textoDeConfirmar="Pasar"
          onConfirmar={confirmar}
          onCerrar={() => {
            setPendiente(null);
            void cargar();
          }}
        />
      )}
      {pendiente?.tipo === "equipo" && datos && (
        <TraspasoDeUnidades
          titulo="Pasar todo el equipo de un líder"
          detalle="Todas las unidades que tiene a cargo pasan al otro líder."
          motivosUsados={datos.motivos}
          puedeConfirmar={!!deLider && !!aLider && deLider !== aLider}
          textoDeConfirmar="Pasar todo"
          onConfirmar={confirmar}
          onCerrar={() => setPendiente(null)}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500">
              De
              <select
                value={deLider}
                onChange={(e) => setDeLider(e.target.value)}
                className={campo}
                aria-label="De qué líder"
              >
                <option value="">Elige un líder</option>
                {conUnidades.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nombre} ({l.unidades})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-slate-500">
              A
              <select
                value={aLider}
                onChange={(e) => setALider(e.target.value)}
                className={campo}
                aria-label="A qué líder"
              >
                <option value="">Elige un líder</option>
                {datos.lideres
                  .filter((l) => l.id !== deLider)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nombre}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        </TraspasoDeUnidades>
      )}
    </section>
  );
}
