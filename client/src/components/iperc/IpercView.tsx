// client/src/components/iperc/IpercView.tsx
import { Check, ChevronLeft, ChevronRight, Eye, Plus, Trash2, X } from "lucide-react";
import { Suspense, lazy, useState, useEffect, useCallback } from "react";

import { puedeAprobarIperc } from "./aprobacionIperc";
import AprobarIperc from "./AprobarIperc";
import EvaluacionDeRiesgo from "./EvaluacionDeRiesgo";
import { EVALUACION_VACIA, type EvaluacionMarcada } from "./evaluacionMarcada";
import {
  EVENTOS_DE_IPERC,
  EVENTOS_DE_LINEA_BASE,
  leerPorResponder,
  type IpercQueEspera,
} from "./ipercCelular";
import IpercPorResponder from "./IpercPorResponder";
import { marcarReglasVistas, reglasEsNuevo } from "./novedadReglas";
import { marcarSalidaVista, salidaEsNueva } from "./novedadSalida";
import { marcarUltimaVista, ultimaEsNueva } from "./novedadUltima";
import RechazarIperc from "./RechazarIperc";
import ReevaluarLineaBase from "./ReevaluarLineaBase";
import ReglasDeSalida from "./ReglasDeSalida";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo, tieneUnidades } from "../../modules/tieneModulo";
import { suscribirseASincronizacion } from "../../offline/offlineSync";
import { apiFetch } from "../../services/apiClient";
import { opcionesDeUnidad } from "../comunes/opcionesDeUnidad";
import { SelectorBuscable } from "../comunes/SelectorBuscable";
import { useEnVivo } from "../comunes/useEnVivo";
import { usePuedeEscribir } from "../comunes/usePuedeEscribir";
import BotonPdf from "../mantenimiento/BotonPdf";
import { hoyLima } from "../mantenimiento/hoyLima";
import {
  descargarIpercPdf,
  descargarResumenDeIpercsPdf,
  rutaDelPdfDeIperc,
} from "../mantenimiento/mantenimientoApi";

// pdf.js pesa: se baja solo al abrir una vista previa.
const VistaPreviaPdf = lazy(() => import("../comunes/VistaPreviaPdf"));

interface Iperc {
  id: number;
  tipo: "continuo" | "especifico";
  fecha: string;
  turno: string | null;
  area_frente: string;
  placa_codigo: string | null;
  tarea_especifica: string | null;
  usuario_id?: string | null;
  usuario_nombre: string;
  estado: "borrador" | "aprobado" | "rechazado";
  /** Lo que resultó de las respuestas del conductor de mina (#803). */
  salida?: "sale" | "espera" | "no_sale" | null;
  salida_motivos?: string[] | null;
  motivo_rechazo?: string | null;
  creado_en: string;
  /** Ya cumplió el plazo de conservación de la empresa: solo entonces se puede eliminar un IPERC aprobado. */
  vencido?: boolean;
}

interface LineaBase {
  id: number;
  proceso_actividad: string;
  area_frente: string | null;
  estado: "borrador" | "aprobado" | "rechazado";
  creado_en: string;
  /** Trae la evaluación vieja (4×4): se evalúa con la matriz 5×5 de la mina antes de aprobarla y usarla. */
  por_reevaluar?: boolean;
  /** El conductor puede reutilizar lo de la última vez (#836). */
  usar_ultima?: boolean;
}

interface Equipo {
  id: number;
  placa_codigo: string;
}

interface ItemForm extends EvaluacionMarcada {
  etapa_actividad: string;
  peligro: string;
  riesgo: string;
  medidas_control: string;
}

const ITEM_VACIO: ItemForm = {
  etapa_actividad: "",
  peligro: "",
  riesgo: "",
  ...EVALUACION_VACIA,
  medidas_control: "",
};

function EstadoBadge({ estado }: { estado: string }) {
  const estilos: Record<string, string> = {
    aprobado: "text-emerald-600",
    rechazado: "text-red-500",
    borrador: "text-amber-500",
  };
  return (
    <span className={`font-bold capitalize ${estilos[estado] ?? "text-slate-500"}`}>{estado}</span>
  );
}

function actualizarItem(
  items: ItemForm[],
  setItems: (v: ItemForm[]) => void,
  i: number,
  campo: "etapa_actividad" | "peligro" | "riesgo" | "medidas_control",
  valor: string
) {
  const nuevos = [...items];
  nuevos[i] = { ...nuevos[i], [campo]: valor };
  setItems(nuevos);
}

function ItemsEditor({
  items,
  setItems,
}: {
  items: ItemForm[];
  setItems: (v: ItemForm[]) => void;
}) {
  return (
    <div className="space-y-4 border-t pt-4">
      <span className="text-xs font-bold text-slate-500 uppercase">Ítems de riesgo</span>
      {items.map((item, i) => (
        <div key={i} className="bg-slate-50 rounded-xl p-4 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              placeholder="Etapa/actividad"
              required
              className="border border-slate-200 rounded-lg p-2 text-sm outline-none"
              value={item.etapa_actividad}
              onChange={(e) =>
                actualizarItem(items, setItems, i, "etapa_actividad", e.target.value)
              }
            />
            <input
              placeholder="Peligro"
              required
              className="border border-slate-200 rounded-lg p-2 text-sm outline-none"
              value={item.peligro}
              onChange={(e) => actualizarItem(items, setItems, i, "peligro", e.target.value)}
            />
          </div>
          <input
            placeholder="Riesgo"
            required
            className="w-full border border-slate-200 rounded-lg p-2 text-sm outline-none"
            value={item.riesgo}
            onChange={(e) => actualizarItem(items, setItems, i, "riesgo", e.target.value)}
          />
          <EvaluacionDeRiesgo
            apilado
            valor={item}
            onChange={(v) => setItems(items.map((x, idx) => (idx === i ? { ...x, ...v } : x)))}
          />
          <textarea
            placeholder="Medidas de control"
            required
            className="w-full border border-slate-200 rounded-lg p-2 text-sm outline-none"
            value={item.medidas_control}
            onChange={(e) => actualizarItem(items, setItems, i, "medidas_control", e.target.value)}
          />
          {items.length > 1 && (
            <button
              type="button"
              onClick={() => setItems(items.filter((_, idx) => idx !== i))}
              className="text-xs text-red-500 hover:underline"
            >
              Quitar ítem
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => setItems([...items, { ...ITEM_VACIO }])}
        className="text-sm text-slate-600 hover:text-slate-900 font-medium"
      >
        + Agregar ítem
      </button>
    </div>
  );
}

/** `incrustado`: dentro de Gestión de mantenimiento (#777), que ya pone el margen. */
export default function IpercView({ incrustado = false }: { incrustado?: boolean }) {
  const { usuario } = useAuth();
  const conUnidades = tieneUnidades(usuario);
  const puedeEscribir = usePuedeEscribir("iperc");
  // El líder y el supervisor SSOMA operan IPERC (#771: el líder llena el suyo, SSOMA arma las líneas base) pero en esta
  // pantalla no arman un IPERC a mano ni lo borran: eso es de la oficina. SSOMA sí crea y aprueba líneas base.
  const rolDeCampo =
    esLider(usuario?.rol) ||
    usuario?.rol === "supervisor_ssoma" ||
    usuario?.rol === "conductor_mina";
  const puedeEscribirIperc = puedeEscribir && !rolDeCampo;
  const puedeEscribirLineaBase =
    puedeEscribir && (!rolDeCampo || usuario?.rol === "supervisor_ssoma");
  // «Salida del conductor» (#817): la cambia el administrador y SSOMA la mira.
  const veReglas = usuario?.rol === "admin" || usuario?.rol === "supervisor_ssoma";
  const [reglasNuevas, setReglasNuevas] = useState(reglasEsNuevo);
  const [subTab, setSubTab] = useState<"iperc" | "lineasBase" | "salida">("iperc");
  const [ultimaNueva, setUltimaNueva] = useState(ultimaEsNueva);
  // «Usar lo de la última vez» (#836) lo decide SSOMA o el administrador.
  const decideUltima = usuario?.rol === "admin" || usuario?.rol === "supervisor_ssoma";
  const [ipercs, setIpercs] = useState<Iperc[]>([]);
  const [lineasBase, setLineasBase] = useState<LineaBase[]>([]);
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);

  // Paginación por cursor (ver ChecklistsView.tsx y
  // src/server/shared/utils/pagination.ts): mismo criterio, solo
  // Anterior/Siguiente, sin salto a página arbitraria.
  const [cursorIpercs, setCursorIpercs] = useState<number | null>(null);
  const [historialCursorIpercs, setHistorialCursorIpercs] = useState<(number | null)[]>([]);
  const [siguienteCursorIpercs, setSiguienteCursorIpercs] = useState<number | null>(null);
  const [hayMasIpercs, setHayMasIpercs] = useState(false);

  const [modalIpercAbierto, setModalIpercAbierto] = useState(false);
  // El resumen que se muestra al terminar el llenado (#756), con su botón de descargar en PDF.
  // El IPERC cuyo PDF se está viendo en la vista previa (con su ícono para descargarlo).
  const [verPdf, setVerPdf] = useState<number | null>(null);
  // El IPERC que se está aprobando: quien aprueba firma y puede dejar una observación (#771).
  const [aprobando, setAprobando] = useState<Iperc | IpercQueEspera | null>(null);
  const [rechazando, setRechazando] = useState<Iperc | IpercQueEspera | null>(null);
  // Los conductores que no pueden empezar sin una respuesta (#803).
  const [porResponder, setPorResponder] = useState<IpercQueEspera[]>([]);
  const [salidaNueva, setSalidaNueva] = useState(salidaEsNueva);
  const [registrado, setRegistrado] = useState<{
    id: number;
    tipo: string;
    area_frente: string;
    peligros: number;
  } | null>(null);
  const [desde, setDesde] = useState(hoyLima);
  const [hasta, setHasta] = useState(hoyLima);
  // El resumen de un rango lo bajan el administrador, SSOMA y los líderes (igual que en el servidor).
  const puedeBajarResumen =
    usuario?.rol === "admin" || usuario?.rol === "supervisor_ssoma" || esLider(usuario?.rol);
  const [modalLineaBaseAbierto, setModalLineaBaseAbierto] = useState(false);
  const [lineaPorReevaluar, setLineaPorReevaluar] = useState<LineaBase | null>(null);
  const [guardando, setGuardando] = useState(false);

  // El cliente_uuid se fija al ABRIR el modal, no al apretar el botón.
  // Generarlo en el submit hacía que un doble tap mandara DOS uuid
  // distintos, y el servidor no puede distinguir eso de dos IPERC
  // legítimos del mismo frente — creaba dos registros reales. Ver el
  // comentario equivalente en ChecklistsView.tsx.
  const [clienteUuid, setClienteUuid] = useState("");

  const abrirModalIperc = () => {
    setClienteUuid(crypto.randomUUID());
    setModalIpercAbierto(true);
  };

  const [formIperc, setFormIperc] = useState({
    tipo: "continuo" as "continuo" | "especifico",
    area_frente: "",
    turno: "",
    equipo_id: "",
    tarea_especifica: "",
  });
  const [itemsIperc, setItemsIperc] = useState<ItemForm[]>([{ ...ITEM_VACIO }]);

  const [formLineaBase, setFormLineaBase] = useState({ proceso_actividad: "", area_frente: "" });
  const [itemsLineaBase, setItemsLineaBase] = useState<ItemForm[]>([{ ...ITEM_VACIO }]);

  const cargarIpercs = async (cursor: number | null = null) => {
    const params = new URLSearchParams({ pageSize: "50" });
    if (cursor !== null) params.set("cursor", String(cursor));
    const res = await apiFetch(`/api/erp/iperc?${params}`);
    if (!res.ok) return;
    const body = await res.json();
    setIpercs(Array.isArray(body.data) ? body.data : []);
    setCursorIpercs(cursor);
    setSiguienteCursorIpercs(body.pagination?.nextCursor ?? null);
    setHayMasIpercs(Boolean(body.pagination?.hasMore));
  };

  const cargarPorResponder = useCallback(async () => {
    if (!puedeBajarResumen) return;
    const lista = await leerPorResponder();
    if (lista) setPorResponder(lista);
  }, [puedeBajarResumen]);

  const handleSiguienteIpercs = () => {
    if (!hayMasIpercs) return;
    setHistorialCursorIpercs((h) => [...h, cursorIpercs]);
    cargarIpercs(siguienteCursorIpercs);
  };

  const handleAnteriorIpercs = () => {
    setHistorialCursorIpercs((h) => {
      const nuevo = [...h];
      const anterior = nuevo.pop() ?? null;
      cargarIpercs(anterior);
      return nuevo;
    });
  };

  const cargarLineasBase = async () => {
    const res = await apiFetch("/api/erp/iperc/lineas-base?page=1&pageSize=50");
    if (!res.ok) return;
    const body = await res.json();
    setLineasBase(Array.isArray(body.data) ? body.data : []);
  };

  const cargarEquipos = useCallback(async () => {
    // Las unidades las mantiene Flota o Mantenimiento: sin ninguno ni se piden (la lista saldría vacía).
    if (!conUnidades) {
      setEquipos([]);
      return;
    }
    const res = await apiFetch("/api/erp/iperc/unidades");
    const body = await res.json();
    setEquipos(Array.isArray(body.data) ? body.data : []);
  }, [conUnidades]);

  const cargarTodo = useCallback(async () => {
    setLoading(true);
    await Promise.all([cargarIpercs(), cargarLineasBase(), cargarEquipos(), cargarPorResponder()]);
    setLoading(false);
  }, [cargarEquipos, cargarPorResponder]);

  useEffect(() => {
    // Patrón estándar de carga al montar (setCargando(true) -> fetch ->
    // setCargando(false)), usado en toda la app.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarTodo();
  }, [cargarTodo]);

  // Cuando la cola offline termina de drenar, los IPERC que se crearon sin
  // señal ya existen del lado del servidor -- recargar es lo que hace que
  // aparezcan en el listado sin que el operario tenga que refrescar a mano.
  useEffect(() => {
    return suscribirseASincronizacion(({ sincronizadas }) => {
      if (sincronizadas > 0) {
        setHistorialCursorIpercs([]);
        cargarIpercs();
      }
    });
  }, []);

  // Lo que otra persona llena, aprueba, rechaza o borra se ve sin recargar, en la página en la que está.
  useEnVivo(EVENTOS_DE_IPERC, () =>
    Promise.all([cargarIpercs(cursorIpercs), cargarPorResponder()])
  );
  useEnVivo(EVENTOS_DE_LINEA_BASE, cargarLineasBase);

  // ── IPERC ─────────────────────────────────────────────────────────────
  const handleCrearIperc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;

    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/iperc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Viene del estado (se fijó al abrir el modal), NO de un
          // crypto.randomUUID() acá adentro — ver el comentario donde se
          // declara clienteUuid.
          cliente_uuid: clienteUuid,
          tipo: formIperc.tipo,
          area_frente: formIperc.area_frente,
          turno: formIperc.turno || undefined,
          equipo_id: formIperc.equipo_id ? Number(formIperc.equipo_id) : undefined,
          tarea_especifica:
            formIperc.tipo === "especifico" ? formIperc.tarea_especifica : undefined,
          items: itemsIperc,
        }),
      });
      if (res.ok) {
        setModalIpercAbierto(false);
        setFormIperc({
          tipo: "continuo",
          area_frente: "",
          turno: "",
          equipo_id: "",
          tarea_especifica: "",
        });
        setItemsIperc([{ ...ITEM_VACIO }]);

        // 202 = no había red y quedó en la cola del dispositivo (ver
        // apiFetch). No se recarga el listado: sin señal el GET también
        // falla, y el IPERC todavía no existe del lado del servidor.
        if (res.status === 202) {
          alert(
            "Sin conexión: el IPERC quedó guardado en este equipo y se enviará solo cuando vuelva la señal."
          );
          return;
        }

        const creado = await res.json().catch(() => null);
        if (creado && typeof creado.id === "number") {
          setRegistrado({
            id: creado.id,
            tipo: formIperc.tipo,
            area_frente: formIperc.area_frente,
            peligros: itemsIperc.length,
          });
        }
        setHistorialCursorIpercs([]);
        cargarIpercs();
      } else {
        const body = await res.json().catch(() => ({}));
        alert(body.message || "Error al crear el IPERC.");
      }
    } finally {
      setGuardando(false);
    }
  };

  /** Se confirmó o se rechazó: se cierran las ventanas y se vuelven a leer las dos listas. */
  const alResponder = () => {
    setAprobando(null);
    setRechazando(null);
    marcarSalidaVista();
    setSalidaNueva(false);
    void cargarIpercs(cursorIpercs);
    void cargarPorResponder();
  };

  const handleEliminarIperc = async (id: number) => {
    if (!window.confirm("¿Eliminar este IPERC?")) return;
    const res = await apiFetch(`/api/erp/iperc/${id}`, { method: "DELETE" });
    if (res.ok) {
      setHistorialCursorIpercs([]);
      cargarIpercs();
    } else {
      alert("No se pudo eliminar (solo admin).");
    }
  };

  // ── Línea Base ────────────────────────────────────────────────────────
  const handleCrearLineaBase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    // Las líneas base NO pasan por idempotentInsert (son catálogo de
    // oficina, no van a la cola offline), así que el bloqueo del botón es
    // la única defensa contra el doble clic acá.
    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/iperc/lineas-base", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proceso_actividad: formLineaBase.proceso_actividad,
          area_frente: formLineaBase.area_frente || undefined,
          items: itemsLineaBase,
        }),
      });
      if (res.ok) {
        setModalLineaBaseAbierto(false);
        setFormLineaBase({ proceso_actividad: "", area_frente: "" });
        setItemsLineaBase([{ ...ITEM_VACIO }]);
        cargarLineasBase();
      } else {
        alert("Error al crear la línea base.");
      }
    } finally {
      setGuardando(false);
    }
  };

  const handleCambiarEstadoLineaBase = async (id: number, estado: "aprobado" | "rechazado") => {
    const res = await apiFetch(`/api/erp/iperc/lineas-base/${id}/estado`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ estado }),
    });
    if (res.ok) cargarLineasBase();
    else alert("No tienes permiso para cambiar el estado (solo admin).");
  };

  const handleUsarUltima = async (id: number, usar: boolean) => {
    marcarUltimaVista();
    setUltimaNueva(ultimaEsNueva());
    const res = await apiFetch(`/api/erp/iperc/lineas-base/${id}/usar-ultima`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usar }),
    });
    if (res.ok) cargarLineasBase();
    else alert("No se pudo cambiar. Revisa tu conexión y tus permisos.");
  };

  const handleEliminarLineaBase = async (id: number) => {
    if (!window.confirm("¿Eliminar esta línea base?")) return;
    const res = await apiFetch(`/api/erp/iperc/lineas-base/${id}`, { method: "DELETE" });
    if (res.ok) cargarLineasBase();
    else alert("No se pudo eliminar (solo admin).");
  };

  if (loading) return <div className="p-20 text-center text-slate-500">Cargando...</div>;

  return (
    <div className={`animate-in fade-in duration-500 ${incrustado ? "" : "p-2 sm:p-4 lg:p-8"}`}>
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 lg:gap-6 mb-6 lg:mb-8">
        <div>
          <h1 className="text-lg sm:text-xl lg:text-2xl font-bold text-slate-800 tracking-tight">
            IPERC
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Identificación de peligros, evaluación de riesgos y controles
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSubTab("iperc")}
            className={`px-4 py-2 rounded-xl font-medium text-sm ${subTab === "iperc" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-600"}`}
          >
            IPERC
          </button>
          <button
            onClick={() => setSubTab("lineasBase")}
            className={`px-4 py-2 rounded-xl font-medium text-sm ${subTab === "lineasBase" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-600"}`}
          >
            Líneas Base
          </button>
          {veReglas && (
            <button
              onClick={() => {
                marcarReglasVistas();
                setReglasNuevas(reglasEsNuevo());
                setSubTab("salida");
              }}
              className={`px-4 py-2 rounded-xl font-medium text-sm ${subTab === "salida" ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-600"}`}
            >
              Salida del conductor
              {reglasNuevas && (
                <span
                  className={`ml-2 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${
                    subTab === "salida"
                      ? "bg-[#0A1014] text-[#BADC1E]"
                      : "bg-[#BADC1E] text-[#0A1014]"
                  }`}
                >
                  Nuevo
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {subTab === "iperc" && (
        <>
          {(usuario?.rol !== "admin" || puedeEscribir) && (
            <IpercPorResponder
              lista={porResponder}
              esNuevo={salidaNueva}
              onConfirmar={setAprobando}
              onRechazar={setRechazando}
              onVerPdf={setVerPdf}
            />
          )}
          <div className="flex flex-wrap items-start justify-end gap-3 mb-6">
            {puedeBajarResumen && (
              <div className="mr-auto flex flex-wrap items-start gap-2">
                <input
                  type="date"
                  aria-label="Resumen desde"
                  className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={desde}
                  max={hasta}
                  onChange={(e) => e.target.value && setDesde(e.target.value)}
                />
                <input
                  type="date"
                  aria-label="Resumen hasta"
                  className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  value={hasta}
                  min={desde}
                  onChange={(e) => e.target.value && setHasta(e.target.value)}
                />
                <BotonPdf
                  enFila
                  etiqueta="Resumen en PDF"
                  onClick={() => descargarResumenDeIpercsPdf(desde, hasta)}
                />
              </div>
            )}
            {puedeEscribirIperc && (
              <button
                onClick={abrirModalIperc}
                className="flex items-center gap-2 px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-xl transition-all"
              >
                <Plus className="w-4 h-4 shrink-0" />
                Nuevo IPERC
              </button>
            )}
          </div>
          <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-max text-left border-collapse">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      tipo
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      área/frente
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      equipo
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      realizado por
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      estado
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest text-right">
                      acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ipercs.map((i) => (
                    <tr key={i.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm capitalize text-slate-600">
                        {i.tipo}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm text-slate-800">
                        {i.area_frente}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 font-mono text-xs sm:text-sm text-slate-500">
                        {i.placa_codigo || "---"}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm text-slate-500">
                        {i.usuario_nombre}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm">
                        <EstadoBadge estado={i.estado} />
                        {i.vencido && (
                          <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            Vencido
                          </span>
                        )}
                        {i.estado === "borrador" && i.salida && i.salida !== "sale" && (
                          <span
                            className={`block max-w-[16rem] whitespace-normal text-xs ${
                              i.salida === "no_sale" ? "text-red-700" : "text-amber-700"
                            }`}
                          >
                            {i.salida === "no_sale" ? "No sale" : "Espera confirmación"}:{" "}
                            {(i.salida_motivos ?? []).join(", ")}
                          </span>
                        )}
                        {i.motivo_rechazo && (
                          <span className="block max-w-[16rem] whitespace-normal break-words text-xs text-slate-500">
                            {i.motivo_rechazo}
                          </span>
                        )}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-right space-x-1">
                        <button
                          onClick={() => setVerPdf(i.id)}
                          aria-label={`Ver el PDF del IPERC ${i.id}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 rounded-lg"
                          title="Ver PDF"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden />
                          PDF
                        </button>
                        {puedeAprobarIperc(usuario, i, puedeEscribir) && (
                          <>
                            {/* El que no deja salir no se aprueba: se rechaza con el motivo para que lo corrija (#803). */}
                            {i.salida !== "no_sale" && (
                              <button
                                onClick={() => setAprobando(i)}
                                className="flex items-center gap-1 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-50 rounded-lg"
                                title="Aprobar"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Aprobar
                              </button>
                            )}
                            <button
                              onClick={() => setRechazando(i)}
                              className="flex items-center gap-1 px-2 py-1 text-xs text-red-600 hover:bg-red-50 rounded-lg"
                              title="Rechazar"
                            >
                              <X className="w-3.5 h-3.5" />
                              Rechazar
                            </button>
                          </>
                        )}
                        {puedeEscribirIperc && (i.estado === "borrador" || i.vencido) && (
                          <button
                            onClick={() => handleEliminarIperc(i.id)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                            title="Eliminar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex justify-between items-center mt-4">
            <button
              onClick={handleAnteriorIpercs}
              disabled={historialCursorIpercs.length === 0}
              className="flex items-center gap-1 px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
              Anterior
            </button>
            <button
              onClick={handleSiguienteIpercs}
              disabled={!hayMasIpercs}
              className="flex items-center gap-1 px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50"
            >
              Siguiente
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </>
      )}

      {subTab === "salida" && (
        <ReglasDeSalida puedeEditar={usuario?.rol === "admin" && puedeEscribir} />
      )}

      {subTab === "lineasBase" && (
        <>
          <div className="flex justify-end mb-6">
            {puedeEscribirLineaBase && (
              <button
                onClick={() => setModalLineaBaseAbierto(true)}
                className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-xl transition-all"
              >
                + Nueva Línea Base
              </button>
            )}
          </div>
          <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-max text-left border-collapse">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      proceso/actividad
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      área/frente
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      estado
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                      usar lo de la última vez
                      {ultimaNueva && (
                        <span className="ml-2 rounded-full bg-[#BADC1E] px-1.5 py-0.5 text-[9px] font-extrabold text-[#0A1014]">
                          Nuevo
                        </span>
                      )}
                    </th>
                    <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest text-right">
                      acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lineasBase.map((lb) => (
                    <tr key={lb.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm font-semibold text-slate-800">
                        {lb.proceso_actividad}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm text-slate-500">
                        {lb.area_frente || "---"}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm">
                        <EstadoBadge estado={lb.estado} />
                        {lb.por_reevaluar && (
                          <span
                            className="ml-2 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800"
                            title="Se evaluó con la matriz anterior (4×4). Hay que evaluarla con la 5×5 de la mina antes de usarla."
                          >
                            Por re-evaluar
                          </span>
                        )}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm text-slate-500">
                        {lb.estado !== "aprobado" ? (
                          "---"
                        ) : decideUltima && puedeEscribir ? (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={lb.usar_ultima === true}
                            aria-label={`Usar lo de la última vez: ${lb.proceso_actividad}`}
                            onClick={() => handleUsarUltima(lb.id, !lb.usar_ultima)}
                            className="flex min-h-[36px] items-center gap-2"
                          >
                            <span
                              className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                                lb.usar_ultima
                                  ? "justify-end bg-emerald-600"
                                  : "justify-start bg-slate-300"
                              }`}
                            >
                              <span className="h-4 w-4 rounded-full bg-white" />
                            </span>
                            <span className="font-semibold">{lb.usar_ultima ? "Sí" : "No"}</span>
                          </button>
                        ) : lb.usar_ultima ? (
                          "Sí"
                        ) : (
                          "No"
                        )}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3.5 text-right space-x-1">
                        {puedeEscribirLineaBase && lb.por_reevaluar && (
                          <button
                            onClick={() => setLineaPorReevaluar(lb)}
                            className="px-2 py-1 text-xs font-bold text-amber-800 hover:bg-amber-50 rounded-lg"
                            title="Evaluar con la matriz 5×5"
                          >
                            Re-evaluar
                          </button>
                        )}
                        {puedeEscribirLineaBase &&
                          lb.estado === "borrador" &&
                          !lb.por_reevaluar && (
                            <>
                              <button
                                onClick={() => handleCambiarEstadoLineaBase(lb.id, "aprobado")}
                                className="flex items-center gap-1 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-50 rounded-lg"
                                title="Aprobar"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Aprobar
                              </button>
                              <button
                                onClick={() => handleCambiarEstadoLineaBase(lb.id, "rechazado")}
                                className="flex items-center gap-1 px-2 py-1 text-xs text-red-600 hover:bg-red-50 rounded-lg"
                                title="Rechazar"
                              >
                                <X className="w-3.5 h-3.5" />
                                Rechazar
                              </button>
                            </>
                          )}
                        {puedeEscribirIperc && (
                          <button
                            onClick={() => handleEliminarLineaBase(lb.id)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                            title="Eliminar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {lineaPorReevaluar && (
        <ReevaluarLineaBase
          linea={lineaPorReevaluar}
          onCerrar={() => setLineaPorReevaluar(null)}
          onGuardada={() => {
            setLineaPorReevaluar(null);
            cargarLineasBase();
          }}
        />
      )}

      {/* Resumen al terminar el llenado (#756) */}
      {aprobando && (
        <AprobarIperc
          iperc={aprobando}
          conFirma={tieneModulo(usuario, "firmas")}
          onCerrar={() => setAprobando(null)}
          onAprobado={alResponder}
        />
      )}
      {rechazando && (
        <RechazarIperc
          iperc={rechazando}
          onCerrar={() => setRechazando(null)}
          onRechazado={alResponder}
        />
      )}

      {verPdf !== null && (
        <Suspense fallback={null}>
          <VistaPreviaPdf
            ruta={rutaDelPdfDeIperc(verPdf)}
            nombre={`iperc-${verPdf}.pdf`}
            titulo={`IPERC #${verPdf}`}
            onCerrar={() => setVerPdf(null)}
          />
        </Suspense>
      )}

      {registrado && (
        <div
          role="dialog"
          aria-label="IPERC registrado"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center z-50 p-4"
        >
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4">
            <h3 className="text-xl font-bold">IPERC registrado</h3>
            <p className="text-sm text-slate-700">
              #{registrado.id} · {registrado.tipo === "especifico" ? "Específico" : "Continuo"} ·{" "}
              {registrado.area_frente} · {registrado.peligros} peligro(s). Queda en borrador hasta
              que lo apruebe quien corresponde.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <BotonPdf
                etiqueta="Descargar resumen en PDF"
                onClick={() => descargarIpercPdf(registrado.id)}
              />
              <button
                type="button"
                onClick={() => setRegistrado(null)}
                className="mt-3 min-h-10 rounded-xl bg-slate-900 px-5 text-sm font-medium text-white"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: nuevo IPERC */}
      {modalIpercAbierto && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center z-50 p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b flex justify-between items-center">
              <h3 className="text-xl font-bold">Nuevo IPERC</h3>
              <button
                onClick={() => setModalIpercAbierto(false)}
                aria-label="Cerrar"
                className="text-slate-400 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCrearIperc} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label
                    htmlFor="iperc-tipo"
                    className="text-xs font-bold text-slate-500 uppercase"
                  >
                    Tipo
                  </label>
                  <select
                    id="iperc-tipo"
                    className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none bg-white"
                    value={formIperc.tipo}
                    onChange={(e) =>
                      setFormIperc({
                        ...formIperc,
                        tipo: e.target.value as "continuo" | "especifico",
                      })
                    }
                  >
                    <option value="continuo">Continuo</option>
                    <option value="especifico">Específico</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="iperc-equipo"
                    className="text-xs font-bold text-slate-500 uppercase"
                  >
                    Equipo (opcional)
                  </label>
                  <SelectorBuscable
                    id="iperc-equipo"
                    opciones={opcionesDeUnidad(equipos, "Ninguno")}
                    valor={formIperc.equipo_id}
                    onElegir={(v) => setFormIperc((f) => ({ ...f, equipo_id: v }))}
                    placeholder="Ninguno"
                    etiquetaBuscador="Buscar unidad"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="iperc-area-frente"
                  className="text-xs font-bold text-slate-500 uppercase"
                >
                  Área/frente
                </label>
                <input
                  id="iperc-area-frente"
                  type="text"
                  required
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none"
                  value={formIperc.area_frente}
                  onChange={(e) => setFormIperc({ ...formIperc, area_frente: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="iperc-turno" className="text-xs font-bold text-slate-500 uppercase">
                  Turno (opcional)
                </label>
                <input
                  id="iperc-turno"
                  type="text"
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none"
                  value={formIperc.turno}
                  onChange={(e) => setFormIperc({ ...formIperc, turno: e.target.value })}
                />
              </div>
              {formIperc.tipo === "especifico" && (
                <div className="space-y-1">
                  <label
                    htmlFor="iperc-tarea-especifica"
                    className="text-xs font-bold text-slate-500 uppercase"
                  >
                    Tarea específica
                  </label>
                  <input
                    id="iperc-tarea-especifica"
                    type="text"
                    required
                    className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none"
                    value={formIperc.tarea_especifica}
                    onChange={(e) =>
                      setFormIperc({ ...formIperc, tarea_especifica: e.target.value })
                    }
                  />
                </div>
              )}

              <ItemsEditor items={itemsIperc} setItems={setItemsIperc} />

              <button
                type="submit"
                disabled={guardando}
                className="w-full bg-slate-900 text-white font-bold py-4 rounded-2xl hover:bg-slate-800 transition-all mt-4 disabled:opacity-40"
              >
                {guardando ? "Registrando..." : "Registrar IPERC"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: nueva línea base */}
      {modalLineaBaseAbierto && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center z-50 p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b flex justify-between items-center">
              <h3 className="text-xl font-bold">Nueva Línea Base</h3>
              <button
                onClick={() => setModalLineaBaseAbierto(false)}
                aria-label="Cerrar"
                className="text-slate-400 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCrearLineaBase} className="p-6 space-y-4">
              <div className="space-y-1">
                <label
                  htmlFor="lineabase-proceso-actividad"
                  className="text-xs font-bold text-slate-500 uppercase"
                >
                  Proceso/actividad
                </label>
                <input
                  id="lineabase-proceso-actividad"
                  type="text"
                  required
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none"
                  value={formLineaBase.proceso_actividad}
                  onChange={(e) =>
                    setFormLineaBase({ ...formLineaBase, proceso_actividad: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="lineabase-area-frente"
                  className="text-xs font-bold text-slate-500 uppercase"
                >
                  Área/frente (opcional)
                </label>
                <input
                  id="lineabase-area-frente"
                  type="text"
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm outline-none"
                  value={formLineaBase.area_frente}
                  onChange={(e) =>
                    setFormLineaBase({ ...formLineaBase, area_frente: e.target.value })
                  }
                />
              </div>

              <ItemsEditor items={itemsLineaBase} setItems={setItemsLineaBase} />

              <button
                type="submit"
                disabled={guardando}
                className="w-full bg-slate-900 text-white font-bold py-4 rounded-2xl hover:bg-slate-800 transition-all mt-4 disabled:opacity-40"
              >
                {guardando ? "Creando..." : "Crear Línea Base"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
