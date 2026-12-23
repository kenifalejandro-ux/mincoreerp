// client/src/components/mantenimiento/ConfiguracionMantenimiento.tsx
//
// La pantalla «Configuración del ecosistema» de la maqueta aprobada: las reglas operativas (interruptores), las
// metas del área y las áreas. Cada cambio se guarda al momento, sin botón «Guardar», como en la maqueta.
//
// Las reglas y las metas las cambia solo el administrador; las demás personas las ven apagadas. Si la carga falla
// no se muestra ningún control (no se podría guardar encima de valores que no se leyeron). Al guardar se aplica
// de la respuesta SOLO lo que se cambió, así una respuesta vieja no pisa otro cambio; y si falla, vuelve atrás.
import { useCallback, useEffect, useState } from "react";

import AreasDeMantenimiento from "./AreasDeMantenimiento";
import {
  COSTOS,
  METAS,
  REGLAS,
  avisoDeRegla,
  leerMeta,
  leerMonto,
  textoDeMonto,
  type Costo,
  type Meta,
} from "./configMantenimiento";
import LideresYAlcance from "./LideresYAlcance";
import {
  CIFRAS_CENTRO_CONFIG,
  guardarConfig,
  leerConfig,
  quienesDanConformidad,
  type AreaCifraCentro,
  type ConfigMantenimiento,
} from "./mantenimientoApi";
import PersonalYTurnos from "./PersonalYTurnos";
import TurnosDeMantenimiento from "./TurnosDeMantenimiento";
import UnidadesYLideres from "./UnidadesYLideres";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { usePuedeEscribir } from "../comunes/usePuedeEscribir";

export default function ConfiguracionMantenimiento() {
  const { usuario } = useAuth();
  const puedeEscribir = usePuedeEscribir("mantenimiento");
  const puedeConfigurar = puedeEscribir && usuario?.rol === "admin";
  const [config, setConfig] = useState<ConfigMantenimiento | null>(null);
  const [errorDeCarga, setErrorDeCarga] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Sube cuando se agrega o se quita un turno: el panel de personal vuelve a leer la lista. */
  const [cambioDeTurnos, setCambioDeTurnos] = useState(0);
  /** Sube cuando se le asigna un turno a alguien: el panel de turnos vuelve a contar sus personas. */
  const [cambioDePersonal, setCambioDePersonal] = useState(0);
  const [guardando, setGuardando] = useState<ReadonlySet<string>>(new Set());
  /** Lo que se está escribiendo en una meta y todavía no se guardó. */
  const [borradores, setBorradores] = useState<Partial<Record<string, string>>>({});

  const cargar = useCallback(() => {
    setErrorDeCarga(null);
    return leerConfig()
      .then(setConfig)
      .catch((e: unknown) =>
        setErrorDeCarga(e instanceof Error ? e.message : "No se pudo cargar.")
      );
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  // La regla encendida sin nadie con la casilla deja las unidades sin liberar: se avisa.
  const [sinQuienConforme, setSinQuienConforme] = useState(false);
  const preguntar =
    !!config?.exige_conformidad &&
    usuario?.rol === "admin" &&
    tieneModulo(usuario, "ordenes_trabajo");
  useEffect(() => {
    if (!preguntar) return;
    let vigente = true;
    quienesDanConformidad()
      .then((total) => vigente && setSinQuienConforme(total === 0))
      .catch(() => vigente && setSinQuienConforme(false));
    return () => {
      vigente = false;
    };
  }, [preguntar]);

  const quitarBorrador = (clave: string) =>
    setBorradores((b) => {
      const resto = { ...b };
      delete resto[clave];
      return resto;
    });

  const guardar = async <K extends keyof ConfigMantenimiento>(
    clave: K,
    valor: ConfigMantenimiento[K]
  ) => {
    if (!config || guardando.has(clave)) return;
    const antes = config[clave];
    setError(null);
    setGuardando((g) => new Set(g).add(clave));
    setConfig((c) => (c ? { ...c, [clave]: valor } : c));
    try {
      const quedo = await guardarConfig({ [clave]: valor } as Partial<ConfigMantenimiento>);
      setConfig((c) => (c ? { ...c, [clave]: quedo[clave] } : c));
    } catch (e) {
      setConfig((c) => (c ? { ...c, [clave]: antes } : c));
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio.");
    } finally {
      setGuardando((g) => {
        const resto = new Set(g);
        resto.delete(clave);
        return resto;
      });
    }
  };

  const confirmarMeta = (meta: Meta) => {
    const texto = borradores[meta.clave];
    if (texto === undefined || !config) return;
    const leida = leerMeta(texto, meta);
    quitarBorrador(meta.clave);
    if ("error" in leida) return setError(leida.error);
    if (leida.valor !== config[meta.clave]) void guardar(meta.clave, leida.valor);
  };

  const confirmarCosto = (costo: Costo) => {
    const texto = borradores[costo.clave];
    if (texto === undefined || !config) return;
    const leido = leerMonto(texto, costo);
    quitarBorrador(costo.clave);
    if ("error" in leido) return setError(leido.error);
    if (leido.valor !== config[costo.clave]) void guardar(costo.clave, leido.valor);
  };

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
          Seguimiento / Configuración
        </p>
        <h1 className="text-3xl font-semibold text-slate-900 mt-1">Configuración del ecosistema</h1>
        <p className="text-sm text-slate-500 mt-1">
          Reglas, metas y áreas de esta empresa. Cada empresa decide; todo se puede cambiar cuando
          quiera.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
        >
          {error}
        </p>
      )}

      {errorDeCarga && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
        >
          <span className="flex-1">No se pudieron leer las reglas y metas: {errorDeCarga}</span>
          <button onClick={() => cargar()} className="font-semibold underline">
            Reintentar
          </button>
        </div>
      )}
      {!config && !errorDeCarga && <p className="text-sm text-slate-500">Cargando…</p>}

      {config && (
        <>
          {!puedeConfigurar && (
            <p className="text-sm text-slate-600 bg-slate-100 rounded-lg p-3">
              Solo el administrador puede cambiar las reglas y las metas.
            </p>
          )}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <section
              aria-label="Reglas operativas"
              className="bg-white border border-slate-200 rounded-xl shadow-sm"
            >
              <div className="px-5 py-4 border-b border-slate-200">
                <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
                  Reglas operativas
                </p>
                <h2 className="text-lg font-semibold text-slate-900">Conexión entre módulos</h2>
              </div>
              <ul>
                {REGLAS.map((r) => {
                  const encendida = config[r.clave];
                  return (
                    <li
                      key={r.clave}
                      className="flex items-start gap-4 px-5 py-4 border-b border-slate-100 last:border-b-0"
                    >
                      <div className="flex-1 min-w-0">
                        <b className="block text-sm text-slate-900">
                          {r.titulo}
                          {r.nuevo && (
                            <span className="ml-2 rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                              Nuevo
                            </span>
                          )}
                        </b>
                        <span className="block text-xs leading-relaxed text-slate-500">
                          {r.descripcion}
                        </span>
                        {avisoDeRegla(r, usuario) && (
                          <span className="mt-1 block text-[11px] font-semibold text-amber-700">
                            {avisoDeRegla(r, usuario)}
                          </span>
                        )}
                        {r.clave === "exige_conformidad" && preguntar && sinQuienConforme && (
                          <span
                            role="status"
                            className="mt-2 block rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs font-semibold text-amber-900"
                          >
                            Nadie puede dar la conformidad: las unidades no se van a liberar. Marca
                            la casilla «Da la conformidad y libera la unidad» a una persona en
                            Administración → Usuarios.
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={encendida}
                        aria-label={r.titulo}
                        disabled={!puedeConfigurar || guardando.has(r.clave)}
                        onClick={() => guardar(r.clave, !encendida)}
                        className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                          encendida ? "bg-[#84cc16]" : "bg-slate-300"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                            encendida ? "translate-x-5" : ""
                          }`}
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <label className="flex flex-col gap-2 border-t border-slate-100 px-5 py-4">
                <b className="text-sm text-slate-900">
                  Órdenes de falla: quién las recibe
                  <span className="ml-2 rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                    Nuevo
                  </span>
                </b>
                <span className="text-xs leading-relaxed text-slate-500">
                  Con firmas, la orden de un checklist se asigna y se trabaja sin esperar, pero no
                  se completa sin la firma de quien lo llenó. Vale para las órdenes nuevas. Quien
                  llena checklists necesita el módulo Firmas.
                </span>
                {!tieneModulo(usuario, "firmas") && (
                  <span className="text-[11px] font-semibold text-amber-700">
                    Necesita el módulo Firmas.
                  </span>
                )}
                <select
                  aria-label="Órdenes de falla: quién las recibe"
                  value={config.recepcion_ot_falla}
                  disabled={!puedeConfigurar || guardando.has("recepcion_ot_falla")}
                  onChange={(e) =>
                    void guardar(
                      "recepcion_ot_falla",
                      e.target.value as ConfigMantenimiento["recepcion_ot_falla"]
                    )
                  }
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-500"
                >
                  <option value="sin_pasos">Sin pasos de firma</option>
                  <option value="lider">El líder firma y la pasa al jefe</option>
                  <option value="jefe">Directo al jefe de mantenimiento</option>
                </select>
              </label>
              <label className="flex flex-col gap-2 border-t border-slate-100 px-5 py-4">
                <b className="text-sm text-slate-900">
                  Conservación de checklists e IPERC
                  <span className="ml-2 rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                    Nuevo
                  </span>
                </b>
                <span className="text-xs leading-relaxed text-slate-500">
                  Años que se guardan, contados desde su fecha. Antes de cumplirlos nadie los
                  elimina, tampoco el administrador. Al cumplirlos pasan a «vencidos» y el
                  administrador puede eliminarlos; nada se borra solo.
                </span>
                <select
                  aria-label="Conservación de checklists e IPERC"
                  value={config.retencion_anios}
                  disabled={!puedeConfigurar || guardando.has("retencion_anios")}
                  onChange={(e) => void guardar("retencion_anios", Number(e.target.value))}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-500"
                >
                  {[5, 10, 15, 20, 25, 30]
                    .concat(config.retencion_anios)
                    .filter((a, i, todos) => todos.indexOf(a) === i)
                    .sort((a, b) => a - b)
                    .map((a) => (
                      <option key={a} value={a}>
                        {a} años{a === 20 ? " (acordado)" : ""}
                      </option>
                    ))}
                </select>
              </label>
            </section>

            <section
              aria-label="Metas del área"
              className="bg-white border border-slate-200 rounded-xl shadow-sm"
            >
              <div className="px-5 py-4 border-b border-slate-200">
                <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
                  Parámetros
                </p>
                <h2 className="text-lg font-semibold text-slate-900">Metas del área</h2>
              </div>
              <div>
                {METAS.map((m) => (
                  <label
                    key={m.clave}
                    className="flex items-center gap-4 px-5 py-4 border-b border-slate-100"
                  >
                    <b className="flex-1 min-w-0 text-sm text-slate-900">{m.titulo}</b>
                    <span className="flex items-center gap-2 shrink-0">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={m.titulo}
                        value={borradores[m.clave] ?? String(config[m.clave])}
                        disabled={!puedeConfigurar || guardando.has(m.clave)}
                        onChange={(e) =>
                          setBorradores((b) => ({ ...b, [m.clave]: e.target.value }))
                        }
                        onBlur={() => confirmarMeta(m)}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        className="h-10 w-24 rounded-lg border border-slate-300 bg-white px-3 text-right text-sm font-semibold text-slate-800 outline-none focus:border-[#84cc16] disabled:bg-slate-50 disabled:text-slate-500"
                      />
                      <em className="w-10 text-xs not-italic text-slate-500">{m.unidad}</em>
                    </span>
                  </label>
                ))}
              </div>
              <p className="m-4 text-xs text-slate-600 border border-dashed border-slate-300 rounded-lg p-3">
                Las metas se compararán en Indicadores y en el Tablero de preventivo cuando existan.
              </p>
            </section>
          </div>

          <section
            aria-label="Costos de mantenimiento"
            className="bg-white border border-slate-200 rounded-xl shadow-sm"
          >
            <div className="flex items-center gap-2 px-5 py-4 border-b border-slate-200">
              <div className="flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
                  Costos
                </p>
                <h2 className="text-lg font-semibold text-slate-900">Tarifa y presupuesto</h2>
              </div>
              <span className="rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                Nuevo
              </span>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2">
              {COSTOS.map((c) => (
                <label
                  key={c.clave}
                  className="flex flex-col gap-2 px-5 py-4 border-b border-slate-100"
                >
                  <span className="flex flex-wrap items-center gap-3">
                    <b className="flex-1 min-w-0 text-sm text-slate-900">{c.titulo}</b>
                    <span className="flex items-center gap-2 shrink-0">
                      <em className="text-xs not-italic text-slate-500">S/</em>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={c.titulo}
                        placeholder="Sin definir"
                        value={borradores[c.clave] ?? textoDeMonto(config[c.clave])}
                        disabled={!puedeConfigurar || guardando.has(c.clave)}
                        onChange={(e) =>
                          setBorradores((b) => ({ ...b, [c.clave]: e.target.value }))
                        }
                        onBlur={() => confirmarCosto(c)}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        className="h-10 w-36 rounded-lg border border-slate-300 bg-white px-3 text-right text-sm font-semibold text-slate-800 outline-none focus:border-[#84cc16] disabled:bg-slate-50 disabled:text-slate-500"
                      />
                      {c.clave === "tarifa_hora" && (
                        <em className="text-xs not-italic text-slate-500">por hora</em>
                      )}
                    </span>
                  </span>
                  <span className="text-xs leading-relaxed text-slate-500">{c.ayuda}</span>
                </label>
              ))}
            </div>
          </section>

          <section
            aria-label="Áreas del Centro"
            className="bg-white border border-slate-200 rounded-xl shadow-sm"
          >
            <div className="px-5 py-4 border-b border-slate-200">
              <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
                Nuevo
              </p>
              <h2 className="text-lg font-semibold text-slate-900">Centro por área</h2>
              <p className="mt-1 text-sm text-slate-500">
                Elige a qué área pertenece cada cifra. Cada perfil solo recibe las cifras de su
                área.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2">
              {CIFRAS_CENTRO_CONFIG.map(({ clave, nombre }) => (
                <label
                  key={clave}
                  className="flex items-center gap-4 border-b border-slate-100 px-5 py-3"
                >
                  <span className="min-w-0 flex-1 text-sm font-semibold text-slate-800">
                    {nombre}
                  </span>
                  <select
                    aria-label={`Área de ${nombre}`}
                    value={config.centro_areas_por_cifra[clave]}
                    disabled={!puedeConfigurar || guardando.has("centro_areas_por_cifra")}
                    onChange={(e) => {
                      const area = e.target.value as AreaCifraCentro;
                      void guardar("centro_areas_por_cifra", {
                        ...config.centro_areas_por_cifra,
                        [clave]: area,
                      });
                    }}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-500"
                  >
                    <option value="mecanica">Mecánica</option>
                    <option value="ssoma">SSOMA</option>
                  </select>
                </label>
              ))}
            </div>
            <label className="flex items-start gap-4 px-5 py-4">
              <span className="flex-1">
                <b className="block text-sm text-slate-900">Vista resumida para líder de mina</b>
                <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                  Apagada: vista completa de las cifras mecánicas de su equipo.
                </span>
              </span>
              <input
                type="checkbox"
                aria-label="Vista resumida para líder de mina"
                checked={config.lider_centro_resumido}
                disabled={!puedeConfigurar || guardando.has("lider_centro_resumido")}
                onChange={(e) => void guardar("lider_centro_resumido", e.target.checked)}
                className="mt-1 h-5 w-5 accent-[#4d7c0f] disabled:opacity-50"
              />
            </label>
          </section>
        </>
      )}

      <AreasDeMantenimiento
        puedeEscribir={puedeEscribir && usuario?.rol !== "jefe_mantenimiento"}
      />
      <TurnosDeMantenimiento
        puedeEscribir={puedeConfigurar}
        onCambio={() => setCambioDeTurnos((n) => n + 1)}
        recargar={cambioDePersonal}
      />
      {puedeConfigurar && (
        <PersonalYTurnos
          recargar={cambioDeTurnos}
          onAsignado={() => setCambioDePersonal((n) => n + 1)}
        />
      )}
      {puedeConfigurar && <LideresYAlcance recargar={cambioDeTurnos + cambioDePersonal} />}
      {puedeConfigurar && <UnidadesYLideres />}
    </div>
  );
}
