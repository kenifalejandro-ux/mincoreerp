// client/src/components/mantenimiento/LideresYAlcance.tsx
//
// El panel «Líderes y su alcance» de Configuración: el administrador define a quién lidera cada líder de mina.
// Cada líder tiene reglas (una persona, un turno, una unidad o un área); lo que alcanza es la suma de todas. Así
// cada empresa arma el reparto a su manera: por equipo, por turno o cruzado. Guardar reemplaza las reglas anteriores.
import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import {
  claveDeRegla,
  hayCambios,
  opcionesDe,
  resumenDeAlcance,
  TIPOS_DE_REGLA,
  type Catalogo,
} from "./alcanceDeLideres";
import {
  guardarAlcanceDelLider,
  leerAlcanceDelLider,
  leerAlcanceResuelto,
  listarAreas,
  listarEquipos,
  listarLideres,
  listarPersonal,
  listarTurnos,
  type LiderConReglas,
  type ReglaAlcance,
  type TipoReglaAlcance,
} from "./mantenimientoApi";
import { marcarLideresVistos, lideresEsNuevo } from "./novedadTurnos";

function EditorDeAlcance({
  lider,
  catalogo,
  onGuardado,
}: {
  lider: LiderConReglas;
  catalogo: Catalogo;
  onGuardado: () => void;
}) {
  const [guardadas, setGuardadas] = useState<ReglaAlcance[] | null>(null);
  const [reglas, setReglas] = useState<ReglaAlcance[]>([]);
  const [resumen, setResumen] = useState<string | null>(null);
  const [tipo, setTipo] = useState<TipoReglaAlcance>("persona");
  const [destino, setDestino] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargarResumen = useCallback(
    () =>
      leerAlcanceResuelto(lider.id)
        .then((r) => setResumen(resumenDeAlcance(r.personas.length, r.equipos.length)))
        .catch(() => setResumen(null)),
    [lider.id]
  );

  useEffect(() => {
    let vigente = true;
    leerAlcanceDelLider(lider.id)
      .then((r) => {
        if (!vigente) return;
        setGuardadas(r);
        setReglas(r);
      })
      .catch((e: unknown) => {
        if (vigente) setError(e instanceof Error ? e.message : "No se pudo cargar.");
      });
    void cargarResumen();
    return () => {
      vigente = false;
    };
  }, [lider.id, cargarResumen]);

  const opciones = opcionesDe(tipo, catalogo, lider.id, reglas);

  const agregar = () => {
    const op = opciones.find((o) => String(o.id) === destino);
    if (!op) return;
    setReglas((r) => [...r, { tipo, id: op.id, etiqueta: op.etiqueta }]);
    setDestino("");
    setError(null);
  };

  const guardar = async () => {
    if (guardando) return;
    setError(null);
    setGuardando(true);
    try {
      const g = await guardarAlcanceDelLider(
        lider.id,
        reglas.map((r) => ({ tipo: r.tipo, id: r.id }))
      );
      setGuardadas(g);
      setReglas(g);
      await cargarResumen();
      onGuardado();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el alcance.");
    } finally {
      setGuardando(false);
    }
  };

  if (guardadas === null) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">
        {error}
      </p>
    ) : (
      <p className="text-sm text-slate-500">Cargando…</p>
    );
  }
  const cambios = hayCambios(guardadas, reglas);

  return (
    <div className="space-y-3">
      {resumen && <p className="text-sm font-semibold text-slate-700">Hoy lidera: {resumen}</p>}
      {error && (
        <p
          role="alert"
          className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
        >
          {error}
        </p>
      )}
      {reglas.length === 0 ? (
        <p className="text-sm text-slate-500">Sin reglas. Agrega a quién o qué lidera.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {reglas.map((r) => (
            <li
              key={claveDeRegla(r)}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-800"
            >
              <small className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                {TIPOS_DE_REGLA.find((t) => t.tipo === r.tipo)?.etiqueta}
              </small>
              {r.etiqueta}
              <button
                type="button"
                onClick={() =>
                  setReglas((rs) => rs.filter((x) => claveDeRegla(x) !== claveDeRegla(r)))
                }
                aria-label={`Quitar ${r.etiqueta} del alcance de ${lider.nombre}`}
                className="p-0.5 rounded text-slate-400 hover:text-red-600"
              >
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-slate-600">
          <span className="sr-only">Tipo de regla</span>
          <select
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value as TipoReglaAlcance);
              setDestino("");
            }}
            className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm"
          >
            {TIPOS_DE_REGLA.map((t) => (
              <option key={t.tipo} value={t.tipo}>
                {t.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-600">
          <span className="sr-only">Qué lidera</span>
          <select
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
            className="h-10 min-w-[200px] rounded-lg border border-slate-300 bg-white px-2 text-sm"
          >
            <option value="">{opciones.length === 0 ? "No hay más para agregar" : "Elige…"}</option>
            {opciones.map((o) => (
              <option key={String(o.id)} value={String(o.id)}>
                {o.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={agregar}
          disabled={!destino}
          className="h-10 px-3 inline-flex items-center gap-1 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Plus size={14} /> Agregar regla
        </button>
        <button
          type="button"
          onClick={guardar}
          disabled={!cambios || guardando}
          className="h-10 px-5 rounded-lg bg-[#BADC1E] text-[#0A1014] text-sm font-semibold hover:brightness-95 disabled:opacity-50"
        >
          Guardar alcance
        </button>
      </div>
    </div>
  );
}

export default function LideresYAlcance({ recargar = 0 }: { recargar?: number }) {
  const [lideres, setLideres] = useState<LiderConReglas[] | null>(null);
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [esNuevo] = useState(lideresEsNuevo);

  const cargar = useCallback(
    () =>
      Promise.all([
        listarLideres(),
        listarPersonal(),
        listarTurnos(),
        listarEquipos(),
        listarAreas(),
      ])
        .then(([l, personas, turnos, eq, areas]) => {
          setLideres(l);
          setCatalogo({
            personas,
            turnos,
            equipos: eq.equipos,
            // Una regla nueva solo ofrece áreas activas; las reglas que ya existen siguen valiendo.
            areas: areas.filter((a) => a.activa),
          });
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "No se pudo cargar.")),
    []
  );

  useEffect(() => {
    void recargar;
    cargar();
  }, [cargar, recargar]);

  useEffect(() => {
    marcarLideresVistos();
  }, []);

  return (
    <section
      aria-label="Líderes y su alcance"
      className="bg-white border border-slate-200 rounded-xl shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 px-5 py-4 border-b border-slate-200">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
            A quién lidera cada líder
          </p>
          <h2 className="text-lg font-semibold text-slate-900">
            Líderes y su alcance
            {esNuevo && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-[#BADC1E] text-[#0A1014] text-[9px] font-extrabold normal-case align-middle">
                Nuevo
              </span>
            )}
          </h2>
        </div>
        <span className="px-2 py-1 rounded-md bg-slate-100 text-xs font-semibold text-slate-500">
          Por persona, turno, unidad o área
        </span>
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
        {lideres === null && !error && <p className="text-sm text-slate-500">Cargando…</p>}
        {lideres !== null && lideres.length === 0 && (
          <p className="text-sm text-slate-500">
            Todavía no hay líderes. Crea usuarios con el perfil «Líder de mina» o «Líder de mina 2»
            en Usuarios.
          </p>
        )}
        {lideres?.map((l) => (
          <div key={l.id} className="rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setAbierto(abierto === l.id ? null : l.id)}
              aria-expanded={abierto === l.id}
              className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left"
            >
              <span className="text-sm font-semibold text-slate-900">{l.nombre}</span>
              <small className="text-xs text-slate-500">
                {l.reglas === 0 ? "Sin reglas" : l.reglas === 1 ? "1 regla" : `${l.reglas} reglas`}
              </small>
            </button>
            {abierto === l.id && catalogo && (
              <div className="px-4 pb-4 border-t border-slate-100 pt-3">
                <EditorDeAlcance lider={l} catalogo={catalogo} onGuardado={cargar} />
              </div>
            )}
          </div>
        ))}
        <small className="block text-xs text-slate-500">
          Lo que un líder alcanza es la suma de sus reglas. Un líder no se lidera a sí mismo.
        </small>
      </div>
    </section>
  );
}
