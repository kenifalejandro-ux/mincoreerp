// Tanquetas / cubetas (migración 0111): depósitos chicos (280 gal) sin varilla,
// con código propio. Se llenan con el excedente de una recepción que no cabe
// en el tanque, y salen a ruta como previsión.
//
// El saldo lo calcula el servidor (entradas menos salidas): acá solo se dibuja.
// El cilindro es el mismo lenguaje visual que "Nivel de tanque", en chico,
// uno por tanqueta. Los permisos los decide el servidor; el front solo evita
// dibujar un botón que iba a dar 403.
import { History, Pencil, Plus, Truck, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import AsignarTanqueta from "./AsignarTanqueta";
import CuadreTanqueta from "./CuadreTanqueta";
import DevolverAlTanque from "./DevolverAlTanque";
import RecibirTanqueta from "./RecibirTanqueta";
import TanquetasVistaOperaciones from "./TanquetasVistaOperaciones";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import { useSedes } from "../comunes/useSedes";
import VentanaFlotante from "../comunes/VentanaFlotante";
import { CLASE_CABECERA } from "../operaciones/estilos";

export interface Tanqueta {
  id: string;
  grifo_interno_id: number;
  grifo_nombre: string;
  codigo: string;
  capacidad: string;
  activa: boolean;
  motivo_baja: string | null;
  saldo: string;
  libre: string;
  /** De dónde entró lo que tiene (0115): no se clasifica la tanqueta, se
   *  muestra cómo se usó. */
  entradas_cisterna: string;
  entradas_prevision: string;
  entradas_traslado: string;
  salidas: string;
  /** A qué unidad va (0139). La asignación vale mientras tenga saldo. */
  equipo_asignado_id: number | null;
  equipo_asignado: string | null;
  asignada_vigente: boolean;
}

/** Un movimiento de la tanqueta (0111/0114): lo que entró (excedente de una
 *  recepción, previsión desde el tanque) y lo que salió (carga en ruta). */
interface MovimientoTanqueta {
  tipo:
    | "excedente"
    | "prevision"
    | "carga_ruta"
    | "carga_planta"
    | "retorno"
    | "retorno_pozo"
    | "retorno_traslado"
    | "traslado_recibido"
    | "asignacion";
  id: string;
  // Null solo en una asignación anterior a la 0142 (no guardó cuánto llevaba).
  cantidad: string | null;
  fecha: string;
  anulada_en: string | null;
  tanque_codigo: string | null;
  recepcion_id: string | null;
  equipo: string | null;
  lectura_horometro: string | null;
  lectura_odometro: string | null;
  serie_talonario: string | null;
  n_vale: number | null;
  usuario: string | null;
  conductor_nombre: string | null;
  conductor_dni: string | null;
  motivo: string | null;
}

/** A quién se le entregó: el conductor que quedó en el vale, si lo había. */
const conductor = (m: MovimientoTanqueta) =>
  m.conductor_nombre ? ` · conductor ${m.conductor_nombre}` : "";

const describirMovimiento = (m: MovimientoTanqueta) => {
  if (m.tipo === "excedente") {
    return `Excedente de la recepción #${m.recepcion_id} (${m.tanque_codigo})`;
  }
  if (m.tipo === "prevision") {
    // Llenar una tanqueta sin unidad no lleva vale (0161): es un traspaso.
    return m.serie_talonario === null
      ? `Traspaso desde ${m.tanque_codigo}`
      : `Previsión desde ${m.tanque_codigo} · vale ${m.serie_talonario}-${m.n_vale}`;
  }
  if (m.tipo === "retorno") {
    const diferencia = Number(m.cantidad);
    return `Volvió de ${m.equipo ?? "una unidad"}${
      diferencia === 0
        ? ""
        : ` · se corrigió ${diferencia > 0 ? "+" : ""}${diferencia} gal: ${m.motivo}`
    }`;
  }
  if (m.tipo === "retorno_pozo") {
    return `Volvió al pozo ${m.tanque_codigo} desde ${m.equipo ?? "una unidad"}`;
  }
  if (m.tipo === "retorno_traslado") {
    return `Pasó a la tanqueta ${m.tanque_codigo} desde ${m.equipo ?? "una unidad"}`;
  }
  if (m.tipo === "traslado_recibido") {
    return `Llegó de la tanqueta ${m.tanque_codigo}`;
  }
  if (m.tipo === "asignacion") {
    const lleva =
      m.cantidad === null ? "sin cantidad registrada" : `${formatear(Number(m.cantidad))} gal`;
    return `Asignada a ${m.equipo ?? "una unidad"} · vale ${m.serie_talonario}-${m.n_vale} · lleva ${lleva}`;
  }
  if (m.tipo === "carga_planta") {
    return `Carga en planta a ${m.equipo ?? "una unidad"} · vale ${m.serie_talonario}-${m.n_vale}${conductor(m)}`;
  }
  const medidor =
    m.lectura_horometro !== null
      ? ` · horómetro ${Number(m.lectura_horometro).toLocaleString("es-PE")}`
      : m.lectura_odometro !== null
        ? ` · odómetro ${Number(m.lectura_odometro).toLocaleString("es-PE")}`
        : "";
  return `Carga en ruta a ${m.equipo ?? "una unidad"}${medidor}${conductor(m)}`;
};

/** Lo que sale de la tanqueta: las cargas y el saldo que vuelve al pozo o pasa
 *  a otra tanqueta. */
const esSalida = (tipo: MovimientoTanqueta["tipo"]) =>
  tipo.startsWith("carga_") || tipo === "retorno_pozo" || tipo === "retorno_traslado";

const formatear = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 3 });

function CilindroTanqueta({ t }: { t: Tanqueta }) {
  const capacidad = Number(t.capacidad);
  const saldo = Number(t.saldo);
  const pct = capacidad > 0 ? Math.min(100, Math.max(0, (saldo / capacidad) * 100)) : 0;
  // Lleno = verde (ya no admite excedente), a medias = ámbar, vacía = gris.
  const [color, claro, oscuro] =
    pct >= 99.5
      ? ["#a3e635", "#ecfccb", "#3f6212"]
      : pct > 0
        ? ["#f59e0b", "#fde68a", "#78350f"]
        : ["#475569", "#94a3b8", "#1e293b"];
  return (
    <div className="relative w-24 h-36">
      <div className="absolute inset-0 rounded-t-[28px] rounded-b-2xl border-4 border-[#334155] bg-[#0f1115] shadow-[inset_0_0_14px_rgba(0,0,0,0.8)]" />
      <div className="absolute inset-1 rounded-t-[24px] rounded-b-xl overflow-hidden">
        <div
          className="absolute bottom-0 w-full transition-all duration-700 ease-out"
          style={{
            height: `${pct}%`,
            background: `linear-gradient(90deg, ${oscuro} 0%, ${color} 28%, ${claro} 42%, ${color} 58%, ${oscuro} 100%)`,
          }}
        >
          <div className="absolute top-0 left-0 w-full h-1.5 bg-white/40" />
        </div>
      </div>
      <div className="absolute inset-0 rounded-t-[28px] rounded-b-2xl bg-gradient-to-r from-white/10 via-transparent to-black/40 pointer-events-none" />
    </div>
  );
}

// Lo que mueve el saldo o la asignación de una tanqueta (el mismo criterio que "Mi tanqueta").
const EVENTOS_DE_TANQUETAS = [
  "combustible.despacho_creado",
  "combustible.despacho_anulado",
  "combustible.recepcion_creada",
  "combustible.recepcion_anulada",
  "combustible.tanque_actualizado",
];

const VACIO = { grifo_interno_id: "", codigo: "", capacidad: "280", motivo: "", activa: true };

export default function TanquetasPanel({
  enOperaciones = false,
}: {
  /** Dentro de «Gestión de operaciones» la pantalla es la de la maqueta; las ventanas y los permisos son estos mismos. */
  enOperaciones?: boolean;
}) {
  const { usuario } = useAuth();
  const { grifosActivos, hayVarios, nombreDeGrifo } = useSedes();
  const [tanquetas, setTanquetas] = useState<Tanqueta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroGrifo, setFiltroGrifo] = useState("");
  // null = cerrado; "nueva" = alta; id = edición.
  const [formAbierto, setFormAbierto] = useState<"nueva" | string | null>(null);
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [historialDe, setHistorialDe] = useState<Tanqueta | null>(null);
  const [historial, setHistorial] = useState<MovimientoTanqueta[]>([]);
  // Sube con cada aviso del servidor: lo que está abierto (historial, cuadre) se vuelve a pedir.
  const [version, setVersion] = useState(0);
  // El historial que está abierto, para que el aviso del servidor sepa cuál volver a pedir.
  const historialAbierto = useRef<string | number | null>(null);

  const [asignando, setAsignando] = useState<Tanqueta | null>(null);
  const [recibiendo, setRecibiendo] = useState<Tanqueta | null>(null);
  const [devolviendo, setDevolviendo] = useState<Tanqueta | null>(null);

  const permite = (accion: "nueva" | "editar" | "asignar" | "retorno") => {
    const override = usuario?.permisosPestanas?.[`combustible:tanquetas:${accion}`];
    if (override !== undefined) return override;
    return (
      usuario?.rol === "admin" ||
      usuario?.rol === "operador" ||
      ((accion === "retorno" || accion === "asignar") && usuario?.rol === "grifero")
    );
  };

  // `enSilencio`: un refresco por evento no parpadea ni borra la lista si falla (sin señal, 500).
  const cargar = useCallback(async (enSilencio = false) => {
    if (!enSilencio) setCargando(true);
    try {
      const res = await apiFetch("/api/erp/combustible/tanquetas");
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (!enSilencio) {
          setError(body?.error ?? body?.message ?? "No se pudieron cargar las tanquetas.");
        }
        return;
      }
      setError(null);
      setTanquetas(Array.isArray(body) ? body : []);
    } catch {
      // Sin señal: se queda lo que había.
    } finally {
      if (!enSilencio) setCargando(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar]);

  const leerHistorial = useCallback(async (id: string | number) => {
    try {
      const res = await apiFetch(`/api/erp/combustible/tanquetas/${id}/historial`);
      const body = await res.json().catch(() => []);
      if (res.ok && Array.isArray(body)) setHistorial(body);
    } catch {
      // Sin señal: se queda lo que había.
    }
  }, []);

  // El saldo baja cuando alguien carga de la tanqueta (el conductor desde su celular) y cambia con
  // lo que hace el grifero: se vuelve a pedir ante los eventos del servidor, juntando las ráfagas.
  useEffect(() => {
    let temporizador: number | undefined;
    const refrescar = () => {
      if (temporizador !== undefined) window.clearTimeout(temporizador);
      temporizador = window.setTimeout(() => {
        void cargar(true);
        setVersion((v) => v + 1);
        if (historialAbierto.current !== null) void leerHistorial(historialAbierto.current);
      }, 100);
    };
    const es = new EventSource("/api/eventos/stream", { withCredentials: true });
    EVENTOS_DE_TANQUETAS.forEach((tipo) => es.addEventListener(tipo, refrescar));
    // Lo que pasó con el stream cerrado no llega como evento: al abrirse de nuevo se vuelve a mirar.
    es.addEventListener("open", refrescar);
    const alVolver = () => {
      if (document.visibilityState === "visible") refrescar();
    };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alVolver);
    window.addEventListener("online", refrescar);
    return () => {
      if (temporizador !== undefined) window.clearTimeout(temporizador);
      es.close();
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alVolver);
      window.removeEventListener("online", refrescar);
    };
  }, [cargar, leerHistorial]);

  const abrirNueva = () => {
    setForm({
      ...VACIO,
      grifo_interno_id: grifosActivos.length === 1 ? String(grifosActivos[0].id) : "",
    });
    setFormAbierto("nueva");
  };

  const abrirEdicion = (t: Tanqueta) => {
    setForm({
      grifo_interno_id: String(t.grifo_interno_id),
      codigo: t.codigo,
      capacidad: String(Number(t.capacidad)),
      motivo: "",
      activa: t.activa,
    });
    setFormAbierto(t.id);
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando || formAbierto === null) return;
    setGuardando(true);
    try {
      const esNueva = formAbierto === "nueva";
      const res = await apiFetch(
        esNueva
          ? "/api/erp/combustible/tanquetas"
          : `/api/erp/combustible/tanquetas/${formAbierto}`,
        {
          method: esNueva ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            esNueva
              ? {
                  grifo_interno_id: Number(form.grifo_interno_id),
                  codigo: form.codigo.trim() || undefined,
                  capacidad: Number(form.capacidad),
                }
              : {
                  codigo: form.codigo.trim() || undefined,
                  capacidad: Number(form.capacidad),
                  activa: form.activa,
                  motivo: form.motivo.trim() || undefined,
                }
          ),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(
          body.message ||
            body.error ||
            body.errors?.[0]?.message ||
            "No se pudo guardar la tanqueta."
        );
        return;
      }
      setFormAbierto(null);
      await cargar();
    } finally {
      setGuardando(false);
    }
  };

  const verHistorial = async (t: Tanqueta) => {
    historialAbierto.current = t.id;
    setHistorialDe(t);
    setHistorial([]);
    await leerHistorial(t.id);
  };

  // En Operaciones el historial dice la unidad y marca lo vacío, como en la maqueta.
  const unidad = enOperaciones ? " gal" : "";
  const sinDato = enOperaciones ? "—" : "";

  const visibles = tanquetas.filter(
    (t) => filtroGrifo === "" || String(t.grifo_interno_id) === filtroGrifo
  );
  const activas = visibles.filter((t) => t.activa);
  const totalSaldo = activas.reduce((s, t) => s + Number(t.saldo), 0);
  const totalCapacidad = activas.reduce((s, t) => s + Number(t.capacidad), 0);
  const editando = formAbierto !== null && formAbierto !== "nueva";
  const original = editando ? tanquetas.find((t) => t.id === formAbierto) : undefined;

  return (
    <div className="space-y-6">
      {enOperaciones ? (
        <TanquetasVistaOperaciones
          tanquetas={visibles}
          cargando={cargando}
          error={error}
          sedes={hayVarios ? grifosActivos : []}
          filtro={filtroGrifo}
          onFiltro={setFiltroGrifo}
          nombreDeSede={(t) => (hayVarios ? nombreDeGrifo(t.grifo_interno_id) : t.grifo_nombre)}
          puedeCrear={permite("nueva")}
          puedeEditar={permite("editar")}
          puedeAsignar={permite("asignar")}
          puedeRetornar={permite("retorno")}
          onNueva={abrirNueva}
          onEditar={abrirEdicion}
          onHistorial={verHistorial}
          onAsignar={setAsignando}
          onRecibir={setRecibiendo}
          onRetornar={setDevolviendo}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-white">Tanquetas</h2>
              <p className="text-sm text-[#94a3b8]">
                Depósitos de 280 gal: se llenan con el excedente de una recepción o como previsión
                desde el tanque, y salen a ruta. El saldo es lo que entró menos lo que se cargó en
                ruta.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {hayVarios && (
                <select
                  aria-label="Filtrar por sede"
                  value={filtroGrifo}
                  onChange={(e) => setFiltroGrifo(e.target.value)}
                  className="bg-[#0D1719] border border-[#334155] rounded-lg px-3 py-2 text-sm text-white"
                >
                  <option value="">Todas las sedes</option>
                  {grifosActivos.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.etiqueta}
                    </option>
                  ))}
                </select>
              )}
              {permite("nueva") && (
                <button
                  onClick={abrirNueva}
                  className="flex items-center gap-2 bg-[#BADC1E] text-[#0D1719] font-bold px-4 py-2 rounded-lg hover:brightness-110"
                >
                  <Plus className="w-4 h-4" /> Nueva tanqueta
                </button>
              )}
            </div>
          </div>

          {activas.length > 0 && (
            <div className="bg-[#192526] border border-[#2a2e37] rounded-lg px-5 py-4 flex flex-wrap gap-6 text-sm">
              <span className="text-[#94a3b8]">
                Activas: <strong className="text-white">{activas.length}</strong>
              </span>
              <span className="text-[#94a3b8]">
                Combustible en tanquetas:{" "}
                <strong className="text-white font-mono">
                  {formatear(totalSaldo)} / {formatear(totalCapacidad)} gal
                </strong>
              </span>
              <span className="text-[#94a3b8]">
                Espacio libre:{" "}
                <strong className="text-white font-mono">
                  {formatear(totalCapacidad - totalSaldo)} gal
                </strong>
              </span>
            </div>
          )}

          {error && <p className="text-sm text-red-400">{error}</p>}
          {cargando && tanquetas.length === 0 && (
            <p className="text-sm text-[#94a3b8]">Cargando...</p>
          )}
          {!cargando && !error && visibles.length === 0 && (
            <p className="text-sm text-[#94a3b8]">
              Todavía no hay tanquetas registradas.
              {permite("nueva") &&
                " Dalas de alta con su código para poder llenarlas con excedentes."}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {visibles.map((t) => {
              const capacidad = Number(t.capacidad);
              const saldo = Number(t.saldo);
              const pct = capacidad > 0 ? (saldo / capacidad) * 100 : 0;
              return (
                <div
                  key={t.id}
                  className={`bg-[#192526] border border-[#2a2e37] rounded-lg p-4 flex gap-4 ${t.activa ? "" : "opacity-60"}`}
                >
                  <CilindroTanqueta t={t} />
                  <div className="flex-1 min-w-0 flex flex-col">
                    <p className="font-mono font-bold text-white truncate">{t.codigo}</p>
                    <p className="text-[11px] text-[#64748b] truncate">
                      {hayVarios ? nombreDeGrifo(t.grifo_interno_id) : t.grifo_nombre}
                    </p>
                    {!t.activa && (
                      <p className="text-[11px] text-red-400 mt-1">De baja: {t.motivo_baja}</p>
                    )}
                    <div className="mt-3 font-mono text-white">
                      <span className="text-2xl font-bold">{formatear(saldo)}</span>
                      <span className="text-xs text-[#94a3b8]"> / {formatear(capacidad)} gal</span>
                    </div>
                    <p className="text-xs font-mono text-[#94a3b8]">
                      {pct.toFixed(0)}% · libre {formatear(Number(t.libre))} gal
                    </p>
                    {(Number(t.entradas_cisterna) > 0 ||
                      Number(t.entradas_prevision) > 0 ||
                      Number(t.entradas_traslado) > 0) && (
                      <p className="text-[11px] text-[#64748b] mt-1">
                        Entró: {formatear(Number(t.entradas_prevision))} del tanque ·{" "}
                        {formatear(Number(t.entradas_cisterna))} de la cisterna
                        {Number(t.entradas_traslado) > 0 &&
                          ` · ${formatear(Number(t.entradas_traslado))} de otra tanqueta`}{" "}
                        · salió {formatear(Number(t.salidas))}
                      </p>
                    )}
                    {t.asignada_vigente && (
                      <p className="text-[11px] text-[#BADC1E] mt-1 break-words">
                        Va con la unidad {t.equipo_asignado}
                      </p>
                    )}
                    <div className="mt-auto pt-3 flex flex-wrap gap-2">
                      <button
                        onClick={() => verHistorial(t)}
                        aria-label={`Historial de ${t.codigo}`}
                        title="Historial"
                        className="p-2 rounded border border-[#334155] text-[#94a3b8] hover:text-white"
                      >
                        <History className="w-4 h-4" />
                      </button>
                      {permite("asignar") && t.activa && (
                        <button
                          onClick={() => setAsignando(t)}
                          aria-label={`Asignar ${t.codigo} a una unidad`}
                          title="Asignar a una unidad"
                          className="p-2 rounded border border-[#334155] text-[#94a3b8] hover:text-white"
                        >
                          <Truck className="w-4 h-4" />
                        </button>
                      )}
                      {permite("retorno") && t.asignada_vigente && (
                        <button
                          onClick={() => setRecibiendo(t)}
                          aria-label={`Recibir ${t.codigo} de vuelta`}
                          className="px-2 py-1 rounded border border-[#BADC1E] text-[#BADC1E] text-xs font-bold hover:bg-[#BADC1E] hover:text-[#0D1719]"
                        >
                          Recibir de vuelta
                        </button>
                      )}
                      {permite("retorno") && !t.asignada_vigente && Number(t.saldo) > 0.0005 && (
                        <button
                          onClick={() => setDevolviendo(t)}
                          aria-label={`Retornar ${t.codigo} al tanque`}
                          className="px-2 py-1 rounded border border-[#BADC1E] text-[#BADC1E] text-xs font-bold hover:bg-[#BADC1E] hover:text-[#0D1719]"
                        >
                          Retornar al tanque
                        </button>
                      )}
                      {permite("editar") && (
                        <button
                          onClick={() => abrirEdicion(t)}
                          aria-label={`Editar ${t.codigo}`}
                          title="Editar"
                          className="p-2 rounded border border-[#334155] text-[#94a3b8] hover:text-white"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {formAbierto !== null && (
        <div className="fixed inset-0 bg-[#0D1719]/90 backdrop-blur-sm flex justify-center items-center z-50 p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl">
            <div className="p-6 border-b flex justify-between items-center">
              <h3 className="text-xl font-bold">
                {editando ? `Editar ${original?.codigo ?? "tanqueta"}` : "Nueva tanqueta"}
              </h3>
              <button
                onClick={() => setFormAbierto(null)}
                aria-label="Cerrar"
                className="text-slate-400 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={guardar} className="p-6 space-y-4">
              {!editando && (
                <div className="space-y-1">
                  <label
                    htmlFor="tanqueta-grifo"
                    className="text-xs font-bold text-slate-700 uppercase"
                  >
                    Sede donde se llena
                  </label>
                  <select
                    id="tanqueta-grifo"
                    required
                    className="w-full border border-slate-200 rounded-xl p-3 text-sm"
                    value={form.grifo_interno_id}
                    onChange={(e) => setForm({ ...form, grifo_interno_id: e.target.value })}
                  >
                    <option value="">Elegir...</option>
                    {grifosActivos.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.etiqueta}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-slate-600">
                    Solo recibe excedente de los tanques de esta sede.
                  </p>
                </div>
              )}
              <div className="space-y-1">
                <label
                  htmlFor="tanqueta-codigo"
                  className="text-xs font-bold text-slate-700 uppercase"
                >
                  Código {editando ? "" : "(opcional)"}
                </label>
                <input
                  id="tanqueta-codigo"
                  maxLength={30}
                  placeholder={editando ? "" : "Si la dejás vacía: TQT-001, TQT-002..."}
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm"
                  value={form.codigo}
                  onChange={(e) => setForm({ ...form, codigo: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="tanqueta-capacidad"
                  className="text-xs font-bold text-slate-700 uppercase"
                >
                  Capacidad (gal)
                </label>
                <input
                  id="tanqueta-capacidad"
                  type="number"
                  min={1}
                  step="0.001"
                  required
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm"
                  value={form.capacidad}
                  onChange={(e) => setForm({ ...form, capacidad: e.target.value })}
                />
              </div>
              {editando && (
                <>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.activa}
                      onChange={(e) => setForm({ ...form, activa: e.target.checked })}
                    />
                    Activa
                  </label>
                  {original?.activa && !form.activa && (
                    <div className="space-y-1">
                      <label
                        htmlFor="tanqueta-motivo"
                        className="text-xs font-bold text-slate-700 uppercase"
                      >
                        Motivo de la baja
                      </label>
                      <input
                        id="tanqueta-motivo"
                        required
                        maxLength={500}
                        className="w-full border border-slate-200 rounded-xl p-3 text-sm"
                        value={form.motivo}
                        onChange={(e) => setForm({ ...form, motivo: e.target.value })}
                      />
                      <p className="text-xs text-slate-600">
                        Solo se puede dar de baja vacía (saldo 0).
                      </p>
                    </div>
                  )}
                </>
              )}
              <button
                type="submit"
                disabled={guardando}
                className={`w-full font-bold py-3 rounded-2xl disabled:opacity-50 ${enOperaciones ? "bg-[#BADC1E] text-[#0D1719] hover:brightness-110" : "bg-sky-600 text-white hover:bg-sky-700"}`}
              >
                {guardando ? "Guardando..." : "Guardar"}
              </button>
            </form>
          </div>
        </div>
      )}

      {devolviendo && (
        <DevolverAlTanque
          tanqueta={devolviendo}
          onCerrar={() => setDevolviendo(null)}
          onListo={() => {
            setDevolviendo(null);
            void cargar();
          }}
        />
      )}

      {recibiendo && (
        <RecibirTanqueta
          tanqueta={recibiendo}
          otras={tanquetas}
          onCerrar={() => setRecibiendo(null)}
          onListo={() => {
            setRecibiendo(null);
            void cargar();
          }}
        />
      )}

      {asignando && (
        <AsignarTanqueta
          tanqueta={asignando}
          onCerrar={() => setAsignando(null)}
          onListo={() => {
            setAsignando(null);
            void cargar();
          }}
        />
      )}

      {historialDe && (
        <VentanaFlotante
          id="combustible-tanqueta-historial"
          titulo={`Historial de ${historialDe.codigo}`}
          subtitulo="Lo que entró (excedente o previsión desde el tanque) y lo que se cargó a unidades, en ruta o en planta"
          onCerrar={() => {
            historialAbierto.current = null;
            setHistorialDe(null);
          }}
          anchoInicial={640}
          altoInicial={460}
        >
          <div
            className={
              enOperaciones ? "[&_h4]:text-slate-500 [&_section]:border-slate-200" : undefined
            }
          >
            <CuadreTanqueta key={historialDe.id} tanquetaId={historialDe.id} version={version} />
          </div>
          {historial.length === 0 ? (
            <p className="p-4 text-sm text-[#94a3b8]">Sin movimientos todavía.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr
                  className={
                    enOperaciones
                      ? CLASE_CABECERA
                      : "text-left text-[11px] uppercase text-[#94a3b8]"
                  }
                >
                  <th className="p-2">Fecha</th>
                  <th className="p-2">Movimiento</th>
                  <th className="p-2">Quién</th>
                  <th className="p-2 text-right">Entrada</th>
                  <th className="p-2 text-right">Salida</th>
                </tr>
              </thead>
              <tbody>
                {historial.map((h) => (
                  <tr
                    key={`${h.tipo}-${h.id}`}
                    className={`border-t ${enOperaciones ? "border-slate-200" : "border-[#2a2e37]"} ${h.anulada_en ? "line-through opacity-60" : ""}`}
                  >
                    <td className="p-2 whitespace-nowrap">
                      {new Date(h.fecha).toLocaleString("es-PE")}
                    </td>
                    <td className="p-2">
                      {describirMovimiento(h)}
                      {h.anulada_en && " · anulado"}
                    </td>
                    <td className="p-2">{h.usuario ?? "—"}</td>
                    <td
                      className={`whitespace-nowrap p-2 text-right font-mono ${enOperaciones ? "text-emerald-700" : "text-emerald-400"}`}
                    >
                      {esSalida(h.tipo) || h.tipo === "asignacion"
                        ? sinDato
                        : `${formatear(Number(h.cantidad))}${unidad}`}
                    </td>
                    <td className="whitespace-nowrap p-2 text-right font-mono">
                      {esSalida(h.tipo) ? `${formatear(Number(h.cantidad))}${unidad}` : sinDato}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </VentanaFlotante>
      )}
    </div>
  );
}
