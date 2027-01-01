// client/src/components/iperc/RegistrosDeIperc.tsx
//
// La lista de los IPERC de un tipo (#860): verlos en PDF, aprobar, rechazar, el resumen por fechas y, para la oficina,
// crear uno. Qué filas llegan lo decide el servidor («solo lo suyo»). La del continuo lleva arriba los conductores que
// esperan una respuesta para empezar (#803).
import { Check, ChevronLeft, ChevronRight, Eye, Plus, Trash2, X } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";

import { puedeAprobarIperc } from "./aprobacionIperc";
import AprobarIperc from "./AprobarIperc";
import {
  botonDeFila,
  botonPrincipal,
  botonSecundario,
  cabecera,
  caja,
  campo,
  celda,
} from "./formatoIperc";
import {
  EVENTOS_DE_IPERC,
  leerPorResponder,
  textoDelBorrador,
  type IpercQueEspera,
} from "./ipercCelular";
import IpercPorResponder from "./IpercPorResponder";
import { marcarSalidaVista, salidaEsNueva } from "./novedadSalida";
import NuevoIperc, { type IpercRegistrado, type TipoDeIperc } from "./NuevoIperc";
import { Estado, Ventana } from "./PiezasIperc";
import RechazarIperc from "./RechazarIperc";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo, tieneUnidades } from "../../modules/tieneModulo";
import { suscribirseASincronizacion } from "../../offline/offlineSync";
import { apiFetch } from "../../services/apiClient";
import { useEnVivo } from "../comunes/useEnVivo";
import { cuandoFue } from "../mantenimiento/actividadDelTurno";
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
  /** De dónde salió: «celular» lo llenó y lo firma la persona; «oficina», el de siempre. */
  origen?: string | null;
  /** Cuándo lo firmó quien lo llenó; null = falta su firma. */
  firmada_en?: string | null;
  /** Ya cumplió el plazo de conservación de la empresa: solo entonces se puede eliminar un IPERC aprobado. */
  vencido?: boolean;
}

const SIN_REGISTROS: Record<TipoDeIperc, string> = {
  continuo: "Todavía no hay ningún IPERC continuo.",
  especifico: "Todavía no hay ningún IPERC específico.",
};

export default function RegistrosDeIperc({
  tipo,
  puedeEscribir,
  puedeCrear,
}: {
  tipo: TipoDeIperc;
  puedeEscribir: boolean;
  /** Crear a mano y eliminar: la oficina, no los perfiles de campo. */
  puedeCrear: boolean;
}) {
  const { usuario } = useAuth();
  const conUnidades = tieneUnidades(usuario);
  const conFirmas = tieneModulo(usuario, "firmas");
  const especifico = tipo === "especifico";
  // El resumen de un rango lo bajan el administrador, SSOMA y los líderes (igual que en el servidor).
  const puedeBajarResumen =
    usuario?.rol === "admin" || usuario?.rol === "supervisor_ssoma" || esLider(usuario?.rol);
  const conPorResponder = !especifico && puedeBajarResumen;

  const [ipercs, setIpercs] = useState<Iperc[] | null>(null);
  // Paginación por cursor (ver src/server/shared/utils/pagination.ts): solo Anterior/Siguiente.
  const [cursor, setCursor] = useState<number | null>(null);
  const [historial, setHistorial] = useState<(number | null)[]>([]);
  const [siguiente, setSiguiente] = useState<number | null>(null);
  const [equipos, setEquipos] = useState<{ id: number; placa_codigo: string }[]>([]);
  // Los conductores que no pueden empezar sin una respuesta (#803).
  const [porResponder, setPorResponder] = useState<IpercQueEspera[]>([]);
  const [salidaNueva, setSalidaNueva] = useState(salidaEsNueva);

  const [creando, setCreando] = useState(false);
  // El resumen que se muestra al terminar el llenado (#756), con su botón de descargar en PDF.
  const [registrado, setRegistrado] = useState<IpercRegistrado | null>(null);
  const [verPdf, setVerPdf] = useState<number | null>(null);
  // Quien aprueba firma y puede dejar una observación (#771).
  const [aprobando, setAprobando] = useState<Iperc | IpercQueEspera | null>(null);
  const [rechazando, setRechazando] = useState<Iperc | IpercQueEspera | null>(null);
  const [desde, setDesde] = useState(hoyLima);
  const [hasta, setHasta] = useState(hoyLima);

  const cargar = useCallback(
    async (en: number | null = null) => {
      const params = new URLSearchParams({ pageSize: "50", tipo });
      if (en !== null) params.set("cursor", String(en));
      const res = await apiFetch(`/api/erp/iperc?${params}`);
      // Sin poder leer se queda lo que había; si no había nada, la lista vacía en vez de «Cargando…» para siempre.
      if (!res.ok) return setIpercs((antes) => antes ?? []);
      const body = await res.json();
      setIpercs(Array.isArray(body.data) ? body.data : []);
      setCursor(en);
      setSiguiente(body.pagination?.hasMore ? (body.pagination.nextCursor ?? null) : null);
    },
    [tipo]
  );
  const volverAlInicio = useCallback(() => {
    setHistorial([]);
    void cargar();
  }, [cargar, setHistorial]);

  const cargarPorResponder = useCallback(async () => {
    if (!conPorResponder) return;
    const lista = await leerPorResponder();
    if (lista) setPorResponder(lista);
  }, [conPorResponder]);

  const cargarEquipos = useCallback(async () => {
    // Las unidades las mantiene Flota o Mantenimiento: sin ninguno ni se piden (la lista saldría vacía).
    if (!conUnidades || !puedeCrear) return;
    const res = await apiFetch("/api/erp/iperc/unidades");
    if (!res.ok) return;
    const body = await res.json();
    setEquipos(Array.isArray(body.data) ? body.data : []);
  }, [conUnidades, puedeCrear]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
    void cargarPorResponder();
    void cargarEquipos();
  }, [cargar, cargarPorResponder, cargarEquipos]);

  // Los IPERC creados sin señal aparecen solos cuando la cola termina de enviarse.
  useEffect(
    () =>
      suscribirseASincronizacion(({ sincronizadas }) => {
        if (sincronizadas > 0) volverAlInicio();
      }),
    [volverAlInicio]
  );

  // Lo que otra persona llena, aprueba, rechaza o borra se ve sin recargar, en la página en la que está.
  useEnVivo(EVENTOS_DE_IPERC, () => Promise.all([cargar(cursor), cargarPorResponder()]));

  /** Se confirmó o se rechazó: se cierran las ventanas y se vuelven a leer las dos listas. */
  const alResponder = () => {
    setAprobando(null);
    setRechazando(null);
    marcarSalidaVista();
    setSalidaNueva(false);
    void cargar(cursor);
    void cargarPorResponder();
  };

  const eliminar = async (id: number) => {
    if (!window.confirm("¿Eliminar este IPERC?")) return;
    const res = await apiFetch(`/api/erp/iperc/${id}`, { method: "DELETE" });
    if (res.ok) volverAlInicio();
    else alert("No se pudo eliminar (solo admin).");
  };

  return (
    <div className="space-y-4">
      {conPorResponder && (usuario?.rol !== "admin" || puedeEscribir) && (
        <IpercPorResponder
          lista={porResponder}
          esNuevo={salidaNueva}
          onConfirmar={setAprobando}
          onRechazar={setRechazando}
          onVerPdf={setVerPdf}
        />
      )}

      <section className={caja} aria-label={especifico ? "IPERC específicos" : "IPERC continuos"}>
        {(puedeBajarResumen || puedeCrear) && (
          <div className="flex flex-wrap items-start gap-2 border-b border-slate-200 p-4">
            {puedeBajarResumen && (
              <>
                <input
                  type="date"
                  aria-label="Resumen desde"
                  className={`${campo} max-w-40`}
                  value={desde}
                  max={hasta}
                  onChange={(e) => e.target.value && setDesde(e.target.value)}
                />
                <input
                  type="date"
                  aria-label="Resumen hasta"
                  className={`${campo} max-w-40`}
                  value={hasta}
                  min={desde}
                  onChange={(e) => e.target.value && setHasta(e.target.value)}
                />
                <BotonPdf
                  enFila
                  etiqueta="Resumen en PDF"
                  onClick={() => descargarResumenDeIpercsPdf(desde, hasta, tipo)}
                />
              </>
            )}
            {puedeCrear && (
              <button
                type="button"
                onClick={() => setCreando(true)}
                className={`${botonPrincipal} ml-auto`}
              >
                <Plus size={16} aria-hidden />
                {especifico ? "Nuevo IPERC específico" : "Nuevo IPERC continuo"}
              </button>
            )}
          </div>
        )}

        {ipercs === null ? (
          <p className="p-8 text-center text-sm text-slate-500">Cargando…</p>
        ) : ipercs.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">{SIN_REGISTROS[tipo]}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-max border-collapse lg:min-w-0">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className={cabecera}>IPERC</th>
                  {especifico && <th className={cabecera}>Tarea</th>}
                  <th className={cabecera}>Área/frente</th>
                  <th className={cabecera}>Equipo</th>
                  <th className={cabecera}>Realizado por</th>
                  <th className={cabecera}>Estado</th>
                  <th className={cabecera}>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ipercs.map((i) => (
                  <tr key={i.id} className="hover:bg-slate-50">
                    <td className={`${celda} whitespace-nowrap`}>
                      <b className="block text-slate-900">#{i.id}</b>
                      <span className="text-xs text-slate-500">{cuandoFue(i.creado_en)}</span>
                    </td>
                    {especifico && (
                      <td
                        className={`${celda} max-w-xs whitespace-normal break-words font-semibold`}
                      >
                        {i.tarea_especifica || "—"}
                      </td>
                    )}
                    <td className={`${celda} max-w-xs whitespace-normal break-words`}>
                      {i.area_frente}
                    </td>
                    <td className={celda}>{i.placa_codigo || "—"}</td>
                    <td className={celda}>{i.usuario_nombre}</td>
                    <td className={celda}>
                      <Estado estado={i.estado} texto={textoDelBorrador(i, conFirmas)} />
                      {i.vencido && (
                        <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                          Vencido
                        </span>
                      )}
                      {i.estado === "borrador" && i.salida && i.salida !== "sale" && (
                        <span
                          className={`mt-1 block max-w-[16rem] whitespace-normal text-xs ${
                            i.salida === "no_sale" ? "text-red-700" : "text-amber-700"
                          }`}
                        >
                          {i.salida === "no_sale" ? "No sale" : "Espera confirmación"}:{" "}
                          {(i.salida_motivos ?? []).join(", ")}
                        </span>
                      )}
                      {i.motivo_rechazo && (
                        <span className="mt-1 block max-w-[16rem] whitespace-normal break-words text-xs text-slate-500">
                          {i.motivo_rechazo}
                        </span>
                      )}
                    </td>
                    <td className={celda}>
                      <div className="flex justify-end gap-2">
                        {puedeAprobarIperc(usuario, i, puedeEscribir) && (
                          <>
                            {/* El que no deja salir no se aprueba: se rechaza con el motivo para que lo corrija (#803). */}
                            {i.salida !== "no_sale" && (
                              <button
                                type="button"
                                onClick={() => setAprobando(i)}
                                className={`${botonDeFila} border-emerald-300 text-emerald-700 hover:bg-emerald-50`}
                              >
                                <Check size={14} aria-hidden />
                                Aprobar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setRechazando(i)}
                              className={`${botonDeFila} border-red-300 text-red-700 hover:bg-red-50`}
                            >
                              <X size={14} aria-hidden />
                              Rechazar
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setVerPdf(i.id)}
                          aria-label={`Ver el PDF del IPERC ${i.id}`}
                          title="Ver PDF"
                          className={`${botonDeFila} border-slate-300 text-slate-700 hover:bg-slate-50`}
                        >
                          <Eye size={14} aria-hidden />
                          PDF
                        </button>
                        {puedeCrear && (i.estado === "borrador" || i.vencido) && (
                          <button
                            type="button"
                            onClick={() => eliminar(i.id)}
                            title="Eliminar"
                            className={`${botonDeFila} border-transparent text-slate-500 hover:bg-red-50 hover:text-red-700`}
                          >
                            <Trash2 size={16} aria-hidden />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(historial.length > 0 || siguiente !== null) && (
          <div className="flex items-center justify-between border-t border-slate-200 p-4">
            <button
              type="button"
              disabled={historial.length === 0}
              onClick={() => {
                void cargar(historial[historial.length - 1] ?? null);
                setHistorial((h) => h.slice(0, -1));
              }}
              className={botonSecundario}
            >
              <ChevronLeft size={16} aria-hidden />
              Anterior
            </button>
            <button
              type="button"
              disabled={siguiente === null}
              onClick={() => {
                setHistorial((h) => [...h, cursor]);
                void cargar(siguiente);
              }}
              className={botonSecundario}
            >
              Siguiente
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
        )}
      </section>

      {creando && (
        <NuevoIperc
          tipo={tipo}
          equipos={equipos}
          onCerrar={() => setCreando(false)}
          onRegistrado={(iperc) => {
            setCreando(false);
            setRegistrado(iperc);
            if (iperc) volverAlInicio();
          }}
        />
      )}
      {registrado && (
        <Ventana titulo="IPERC registrado" onCerrar={() => setRegistrado(null)}>
          <p className="text-sm text-slate-700">
            #{registrado.id} · {especifico ? "Específico" : "Continuo"} · {registrado.area_frente} ·{" "}
            {registrado.peligros} peligro(s). Queda por aprobar: lo revisa quien corresponde.
          </p>
          <BotonPdf
            etiqueta="Descargar resumen en PDF"
            onClick={() => descargarIpercPdf(registrado.id)}
          />
        </Ventana>
      )}
      {aprobando && (
        <AprobarIperc
          iperc={aprobando}
          conFirma={conFirmas}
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
    </div>
  );
}
