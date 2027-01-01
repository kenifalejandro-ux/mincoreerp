// client/src/components/combustible/CompraEnRuta.tsx
//
// "Compra en ruta" (migración 0135): UNA boleta o factura con combustible,
// urea o los dos. El conductor compra en el mismo grifo y recibe un solo papel;
// registrarlo en dos formularios no cuadraba con el papel.
//
// Una sola llamada (POST /compras-ruta) crea los dos despachos y la cabecera
// con el cuadre: se guardan los dos o ninguno. Sirve sin señal: la compra y su
// foto quedan en la cola del dispositivo y se envían solas (offlineRegistry.ts).
//
// Cada sección pide SU permiso (compraEnRutaAcceso.ts); un conductor que solo
// registra una de las dos no ve la otra.
import { ClipboardCheck, Plus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import { mensajeDeError } from "../../utils/mensajeDeError";
import { SelectorBuscable } from "../comunes/SelectorBuscable";
import Encabezado from "../operaciones/Encabezado";
import { CLASE_ACCION_PRINCIPAL } from "../operaciones/Ficha";
import {
  ahoraParaInputLocal,
  estadoRenglones,
  nuevoRenglon,
  precioVigenteUrea,
  presentacionPorDefecto,
  presentacionesActivas,
} from "../ureaCompartido";
import {
  AvisoSinEnvases,
  BotonArchivo,
  ConductorDeLaUnidad,
  RenglonesUrea,
  type Equipo as EquipoUrea,
  type PrecioUrea,
  type PresentacionFila,
  type RenglonCompra,
} from "../UreaPanel";
import {
  borrarBorrador,
  guardarBorrador,
  leerBorrador,
  type BorradorCompraRuta,
} from "./borradorCompraRuta";
import { CampoUnidadPlaca } from "./CampoUnidadPlaca";
import { seccionesCompraEnRuta } from "./compraEnRutaAcceso";
import { prepararFotoComprobante } from "./fotoComprobante";
import HistorialComprasRuta from "./HistorialComprasRuta";
import { resolverUnidad } from "./unidadEscrita";
import { useUnidadDelViaje } from "./useUnidadDelViaje";

type TipoCombustible = "diesel_b5" | "gasolina_90" | "glp";
const ETIQUETA_COMBUSTIBLE: Record<TipoCombustible, string> = {
  diesel_b5: "Diésel B5",
  gasolina_90: "Gasolina 90",
  glp: "GLP",
};

interface EquipoCompra extends EquipoUrea {
  tipo_medidor?: "horometro" | "odometro" | null;
  // El conductor vigente en Equipos: con su DNI se precarga la unidad.
  conductor_dni?: string | null;
  activo?: boolean;
}

interface Proveedor {
  id: number;
  nombre: string;
}

interface UltimoMedidor {
  lectura_horometro: number | null;
  lectura_odometro: number | null;
  despachado_en: string;
}

/** El valor de "Otros" en la lista de proveedores (0163): un grifo que no está
 *  en el catálogo, con el nombre escrito a mano. */
const PROVEEDOR_OTROS = "otros";

const centavos = (n: number) => Math.round(n * 100);
const soles = (c: number) =>
  `S/ ${(c / 100).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const CLASE_ETIQUETA = "text-[11px] font-bold text-slate-700 uppercase tracking-wide";
const CLASE_CAMPO =
  "w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none bg-white focus:ring-2 focus:ring-slate-900 disabled:opacity-50 disabled:cursor-not-allowed";

function Seccion({
  titulo,
  activa,
  onCambiar,
  children,
  textoInterruptor,
}: {
  titulo: string;
  /** undefined = la sección es obligatoria (el único producto que el usuario
   *  puede registrar): no hay interruptor. */
  activa?: boolean;
  onCambiar?: (activa: boolean) => void;
  textoInterruptor: string;
  children: React.ReactNode;
}) {
  const conInterruptor = activa !== undefined && onCambiar !== undefined;
  return (
    <section className="flex flex-col gap-3 border-t border-slate-200 py-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">{titulo}</h3>
        {conInterruptor && (
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={activa}
              onChange={(e) => onCambiar(e.target.checked)}
              className="h-4 w-4 accent-[#BADC1E]"
            />
            {textoInterruptor}
          </label>
        )}
      </div>
      {(activa ?? true) && children}
    </section>
  );
}

/** Los pasos del formulario: uno por pantalla, para el celular. */
type Paso = "unidad" | "queCompro" | "combustible" | "medidor" | "urea" | "comprobante" | "resumen";

function ResumenLinea({ nombre, valor }: { nombre: string; valor: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0 text-slate-600">{nombre}</span>
      <span className="shrink-0 font-semibold tabular-nums">{valor}</span>
    </div>
  );
}

function FormularioCompra({
  onRegistrada,
}: {
  /** La compra quedó registrada (o en la cola sin señal): la ventana se cierra y
   *  la página muestra este mensaje. */
  onRegistrada: (mensaje: string) => void;
}) {
  const { usuario } = useAuth();
  const secciones = useMemo(() => seccionesCompraEnRuta(usuario), [usuario]);
  const soloUna = secciones.combustible !== secciones.urea;

  // ── Datos de apoyo ──────────────────────────────────────────────────────
  const [equipos, setEquipos] = useState<EquipoCompra[]>([]);
  const [provCombustible, setProvCombustible] = useState<Proveedor[]>([]);
  const [provUrea, setProvUrea] = useState<Proveedor[]>([]);
  const [presentaciones, setPresentaciones] = useState<PresentacionFila[]>([]);
  const [preciosUrea, setPreciosUrea] = useState<PrecioUrea[]>([]);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  // La lista de unidades ya llegó (aunque venga vacía): sin ella no se sabe si hay unidades que elegir.
  const [equiposListos, setEquiposListos] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [rEq, rComb, rUreaProv, rPres, rPrecios] = await Promise.all([
        apiFetch("/api/erp/combustible/equipos-destino?pageSize=200"),
        secciones.combustible
          ? apiFetch("/api/erp/combustible/grifos/para-formulario")
          : Promise.resolve(null),
        secciones.urea ? apiFetch("/api/erp/combustible/urea/proveedores") : Promise.resolve(null),
        secciones.urea
          ? apiFetch("/api/erp/combustible/urea/presentaciones")
          : Promise.resolve(null),
        secciones.urea ? apiFetch("/api/erp/combustible/urea/precios") : Promise.resolve(null),
      ]);
      const json = async (r: Response | null) => (r?.ok ? await r.json().catch(() => null) : null);
      const equiposBody = await json(rEq);
      setEquipos(Array.isArray(equiposBody?.data) ? equiposBody.data : []);
      if (rEq.ok) setEquiposListos(true);
      const comb = await json(rComb);
      setProvCombustible(Array.isArray(comb) ? comb : []);
      const urea = await json(rUreaProv);
      setProvUrea(
        Array.isArray(urea)
          ? urea.filter((g: { abastece_urea_ruta?: boolean }) => g.abastece_urea_ruta)
          : []
      );
      const pres = await json(rPres);
      setPresentaciones(Array.isArray(pres) ? pres : []);
      const precios = await json(rPrecios);
      setPreciosUrea(Array.isArray(precios) ? precios : []);
      setErrorCarga(null);
    } catch {
      setErrorCarga(
        "No se pudieron cargar las unidades y proveedores. Revisa tu conexión y vuelve a abrir esta pantalla."
      );
    }
  }, [secciones.combustible, secciones.urea]);

  useEffect(() => {
    // Patrón estándar de carga al montar -- ver IpercView.tsx.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar]);

  // ── El formulario ───────────────────────────────────────────────────────
  // El uuid de la COMPRA: lo genera el dispositivo una vez. Reintentar el envío
  // (doble clic, cola offline) manda el mismo y no duplica nada.
  const [clienteUuid, setClienteUuid] = useState(() => crypto.randomUUID());
  const [equipoElegido, setEquipoId] = useState("");
  // El conductor con viaje compra para la unidad del viaje: viene cargada y
  // bloqueada, y le gana al borrador. Sin viaje, la elige a mano como siempre.
  const {
    unidad: unidadDelViaje,
    aviso: avisoViaje,
    cerrarAviso: cerrarAvisoViaje,
  } = useUnidadDelViaje(usuario?.rol === "conductor_ruta", usuario?.id);
  // El viaje de una unidad escrita a mano (0193) trae solo la placa: la compra sale con ella.
  const placaDelViaje =
    unidadDelViaje && unidadDelViaje.equipo_id === null ? unidadDelViaje.placa_codigo : "";
  const equipoId =
    unidadDelViaje && unidadDelViaje.equipo_id !== null
      ? String(unidadDelViaje.equipo_id)
      : equipoElegido;
  // La unidad escrita a mano (0196): sin unidades que elegir (la empresa no tiene Flota, o no cargó
  // ninguna) o con el viaje de una placa escrita. No hay medidor registrado: el paso se salta.
  const [placaTexto, setPlacaTexto] = useState("");
  // Para qué unidad se escribieron las lecturas del medidor: si la unidad
  // cambia (viaje corregido, borrador viejo), esas lecturas ya no aplican.
  const lecturasDe = useRef("");
  useEffect(() => {
    // Si el viaje se cierra o se anula, la unidad queda elegida y se desbloquea.
    if (unidadDelViaje && unidadDelViaje.equipo_id !== null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEquipoId(String(unidadDelViaje.equipo_id));
    }
  }, [unidadDelViaje]);
  const [grifoId, setGrifoId] = useState("");
  const [proveedorOtro, setProveedorOtro] = useState("");
  const [comprobanteTipo, setComprobanteTipo] = useState<"boleta" | "factura">("factura");
  const [comprobanteNumero, setComprobanteNumero] = useState("");
  const [fecha, setFecha] = useState(ahoraParaInputLocal());
  // Mismo criterio que el despacho: si nadie toca la hora, se manda el momento
  // real del envío, no el de cuando se abrió la pantalla.
  const [fechaEditada, setFechaEditada] = useState(false);
  const [foto, setFoto] = useState<File | null>(null);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);

  const [incluyeCombustible, setIncluyeCombustible] = useState(secciones.combustible);
  const [incluyeUrea, setIncluyeUrea] = useState(!secciones.combustible && secciones.urea);

  const [tipoCombustible, setTipoCombustible] = useState<TipoCombustible>("diesel_b5");
  const [galones, setGalones] = useState("");
  const [unidad, setUnidad] = useState<"gal" | "L">("gal");
  const [costoUnitario, setCostoUnitario] = useState("");
  const [costoEditado, setCostoEditado] = useState(false);
  const [horometro, setHorometro] = useState("");
  const [odometro, setOdometro] = useState("");
  const [horas, setHoras] = useState("");
  const [horasEditadas, setHorasEditadas] = useState(false);
  const [medidorCargado, setMedidorCargado] = useState<{
    equipoId: string;
    ultimo: UltimoMedidor | null;
  } | null>(null);

  const activas = presentacionesActivas(presentaciones);
  const [renglones, setRenglones] = useState<RenglonCompra[]>(() => [nuevoRenglon("")]);
  // Las presentaciones llegan después de montar: el primer renglón toma la de
  // referencia apenas existe.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRenglones((rs) =>
      rs.length === 1 && rs[0].presentacion === "" && rs[0].cantidad === ""
        ? [nuevoRenglon(presentacionPorDefecto(presentaciones))]
        : rs
    );
  }, [presentaciones]);

  const [totalBoleta, setTotalBoleta] = useState("");
  const [paso, setPaso] = useState<Paso>("unidad");
  const inicioPaso = useRef<HTMLDivElement>(null);
  const [observaciones, setObservaciones] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── El borrador (borradorCompraRuta.ts) ─────────────────────────────────
  // Lo escrito se guarda en el dispositivo y se recupera al volver: si se cierra
  // la pantalla o se va la señal a mitad de la boleta, no se pierde. La foto no
  // entra (pesa); se avisa que hay que volver a elegirla.
  const usuarioId = usuario?.id;
  const [borradorListo, setBorradorListo] = useState(false);
  const [borradorRecuperadoEn, setBorradorRecuperadoEn] = useState<number | null>(null);
  // Lo último escrito, para guardarlo al instante si la pantalla pasa a segundo
  // plano: en el celular, cambiar de app puede matar la pestaña antes de que
  // venza la pausa del autoguardado.
  const datosDelBorrador = useRef<BorradorCompraRuta | null>(null);
  // Huella de lo último que se mandó con este uuid (ver `enviar`).
  const huellaEnvio = useRef<string | null>(null);
  useEffect(() => {
    if (!usuarioId) return;
    const guardarYa = () => {
      if (document.visibilityState === "hidden" && datosDelBorrador.current) {
        guardarBorrador(usuarioId, datosDelBorrador.current);
      }
    };
    document.addEventListener("visibilitychange", guardarYa);
    window.addEventListener("pagehide", guardarYa);
    return () => {
      document.removeEventListener("visibilitychange", guardarYa);
      window.removeEventListener("pagehide", guardarYa);
      // Cerrar la ventana desmonta el formulario: lo último escrito se guarda ya,
      // sin esperar la pausa del autoguardado.
      if (datosDelBorrador.current) guardarBorrador(usuarioId, datosDelBorrador.current);
    };
  }, [usuarioId]);

  useEffect(() => {
    // Se lee UNA vez al montar. El autoguardado espera a `borradorListo`: sin
    // eso, el primer render (formulario vacío) borraría el borrador antes de
    // que se alcance a recuperar.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!usuarioId) return;
    const guardado = leerBorrador(usuarioId);
    if (guardado) {
      const d = guardado.datos;
      setClienteUuid(d.clienteUuid as ReturnType<typeof crypto.randomUUID>);
      huellaEnvio.current = d.huellaEnvio ?? null;
      setEquipoId(d.equipoId);
      setPlacaTexto(d.placaTexto ?? "");
      lecturasDe.current = d.equipoId;
      setGrifoId(d.grifoId);
      setProveedorOtro(d.proveedorOtro ?? "");
      setComprobanteTipo(d.comprobanteTipo);
      setComprobanteNumero(d.comprobanteNumero);
      setFecha(d.fecha);
      setFechaEditada(d.fechaEditada);
      // Un permiso que cambió desde que se guardó manda sobre el borrador.
      setIncluyeCombustible(d.incluyeCombustible && secciones.combustible);
      setIncluyeUrea(d.incluyeUrea && secciones.urea);
      setTipoCombustible(d.tipoCombustible as TipoCombustible);
      setGalones(d.galones);
      setUnidad(d.unidad === "L" ? "L" : "gal");
      setCostoUnitario(d.costoUnitario);
      setCostoEditado(d.costoEditado);
      setHorometro(d.horometro);
      setOdometro(d.odometro);
      setHoras(d.horas);
      setHorasEditadas(d.horasEditadas);
      if (d.renglones.length > 0) setRenglones(d.renglones);
      setTotalBoleta(d.totalBoleta);
      setObservaciones(d.observaciones);
      setBorradorRecuperadoEn(guardado.guardadoEn);
    }
    setBorradorListo(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Solo al montar con el usuario: las secciones no cambian en la sesión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioId]);

  useEffect(() => {
    if (!borradorListo || lecturasDe.current === equipoId) return;
    lecturasDe.current = equipoId;

    setHorasEditadas(false);
    setHorometro("");
    setOdometro("");
  }, [borradorListo, equipoId]);

  // ── La unidad del conductor (Equipos) ───────────────────────────────────
  // Sin viaje, la unidad que Equipos le asignó por DNI sale elegida; si no es
  // la suya, la cambia. Con varias a su nombre no se elige ninguna, pero quedan
  // arriba de la lista. Se precarga UNA vez y solo si el formulario sigue sin
  // unidad: ni la elección de la persona ni un borrador recuperado se pisan.
  const dniUsuario = usuario?.dni?.trim() ?? "";
  const unidadesPropias = useMemo(
    () =>
      dniUsuario === ""
        ? []
        : equipos.filter((e) => e.activo !== false && e.conductor_dni?.trim() === dniUsuario),
    [equipos, dniUsuario]
  );
  const precargaHecha = useRef(false);
  useEffect(() => {
    if (precargaHecha.current || !borradorListo || equipos.length === 0) return;
    precargaHecha.current = true;
    if (unidadDelViaje || equipoElegido !== "" || unidadesPropias.length !== 1) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEquipoId(String(unidadesPropias[0].id));
  }, [borradorListo, equipos, unidadDelViaje, equipoElegido, unidadesPropias]);

  useEffect(() => {
    if (!usuarioId || !borradorListo) return;
    const datos: BorradorCompraRuta = {
      clienteUuid,
      equipoId,
      placaTexto,
      grifoId,
      proveedorOtro,
      comprobanteTipo,
      comprobanteNumero,
      fecha,
      fechaEditada,
      incluyeCombustible,
      incluyeUrea,
      tipoCombustible,
      galones,
      unidad,
      costoUnitario,
      costoEditado,
      horometro,
      odometro,
      horas,
      horasEditadas,
      renglones,
      totalBoleta,
      observaciones,
      huellaEnvio: huellaEnvio.current,
    };
    datosDelBorrador.current = datos;
    // Con una pausa: escribir en el almacenamiento en cada tecla es trabajo
    // de más, y la última tecla es la que importa.
    // Si `limpiar` corrió antes de que venza la pausa (se registró la compra), el
    // ref ya es null: guardar lo viejo resucitaría un borrador recién borrado.
    const t = window.setTimeout(() => {
      if (datosDelBorrador.current !== null) guardarBorrador(usuarioId, datos);
    }, 400);
    return () => window.clearTimeout(t);
  }, [
    usuarioId,
    borradorListo,
    clienteUuid,
    equipoId,
    placaTexto,
    grifoId,
    proveedorOtro,
    comprobanteTipo,
    comprobanteNumero,
    fecha,
    fechaEditada,
    incluyeCombustible,
    incluyeUrea,
    tipoCombustible,
    galones,
    unidad,
    costoUnitario,
    costoEditado,
    horometro,
    odometro,
    horas,
    horasEditadas,
    renglones,
    totalBoleta,
    observaciones,
  ]);

  const equipo = equipos.find((e) => String(e.id) === equipoId);
  // La unidad escrita a mano (0196): con el viaje de una placa escrita, o sin unidades que elegir
  // (la empresa no tiene Flota, o no cargó ninguna). Sin unidad registrada no hay medidor: ni se
  // pide ni se contrasta, y el servidor tampoco lo pide.
  const escrita =
    placaDelViaje !== "" || (!unidadDelViaje && equiposListos && equipos.length === 0);
  const placaEfectiva = (placaDelViaje || placaTexto).trim();
  // Solo el administrador puede registrar la compra sin medidor ni horas.
  const medidorOpcional = usuario?.rol === "admin";
  const midePorHorometro = equipo?.tipo_medidor === "horometro";
  const midePorOdometro = equipo?.tipo_medidor === "odometro";

  // El proveedor tiene que vender lo que se compra: con las dos secciones, los
  // que venden las dos cosas en ruta; con una, los de esa. El servidor vuelve a
  // validarlo (validarRolGrifo).
  const proveedores = useMemo(() => {
    if (incluyeCombustible && incluyeUrea) {
      const ids = new Set(provUrea.map((p) => p.id));
      return provCombustible.filter((p) => ids.has(p.id));
    }
    return incluyeUrea ? provUrea : provCombustible;
  }, [incluyeCombustible, incluyeUrea, provCombustible, provUrea]);
  const grifoVigente =
    grifoId === PROVEEDOR_OTROS || proveedores.some((p) => String(p.id) === grifoId) ? grifoId : "";
  const esOtros = grifoVigente === PROVEEDOR_OTROS;
  const nombreOtro = proveedorOtro.trim().replace(/\s+/g, " ");

  // Las listas del buscador: las unidades del propio conductor van primero.
  const opcionesUnidad = useMemo(() => {
    const propias = new Set(unidadesPropias.map((e) => e.id));
    return [...unidadesPropias, ...equipos.filter((e) => !propias.has(e.id))].map((e) => ({
      valor: String(e.id),
      etiqueta: `${e.placa_codigo} — ${e.tipo}`,
    }));
  }, [equipos, unidadesPropias]);
  const opcionesProveedor = useMemo(
    () => [
      ...proveedores.map((p) => ({ valor: String(p.id), etiqueta: p.nombre })),
      { valor: PROVEEDOR_OTROS, etiqueta: "Otros (grifo no frecuente)" },
    ],
    [proveedores]
  );

  // ── La hora y el precio de catálogo ─────────────────────────────────────
  const fechaIso = () => (fechaEditada ? new Date(fecha).toISOString() : new Date().toISOString());

  // Autocompleta el C.U. con el precio vigente A LA FECHA de la compra (un vale
  // offline se carga horas antes de sincronizar). Nunca pisa lo tipeado.
  useEffect(() => {
    // "Otros" no tiene precio de catálogo: el C.U. se escribe de la boleta.
    if (!incluyeCombustible || costoEditado || !grifoVigente || esOtros || unidad !== "gal") return;
    const params = new URLSearchParams({
      tipo_combustible: tipoCombustible,
      fecha: fechaEditada ? new Date(fecha).toISOString() : new Date().toISOString(),
      grifo_id: grifoVigente,
    });
    let cancelado = false;
    apiFetch(`/api/erp/combustible/precios/vigente-formulario?${params.toString()}`)
      .then((res) => res.json())
      .then((body) => {
        if (!cancelado && body?.precio) setCostoUnitario(String(body.precio.precio_unitario));
      })
      .catch(() => {
        // Sin precio cargado o sin red: el campo queda manual.
      });
    return () => {
      cancelado = true;
    };
  }, [
    incluyeCombustible,
    costoEditado,
    grifoVigente,
    esOtros,
    tipoCombustible,
    fecha,
    fechaEditada,
    unidad,
  ]);

  // La carga anterior de la unidad: con ella las horas abastecidas salen solas.
  useEffect(() => {
    if (!incluyeCombustible || equipoId === "") return;
    let cancelado = false;
    const antes = fechaEditada
      ? `?antes_de=${encodeURIComponent(new Date(fecha).toISOString())}`
      : "";
    apiFetch(`/api/erp/combustible/equipos/${equipoId}/ultimo-medidor${antes}`)
      .then(async (res) => {
        if (!res.ok) return;
        const cuerpo = (await res.json()) as { ultimo: UltimoMedidor | null };
        if (!cancelado) setMedidorCargado({ equipoId, ultimo: cuerpo.ultimo });
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [incluyeCombustible, equipoId, fecha, fechaEditada]);

  const ultimo = medidorCargado?.equipoId === equipoId ? medidorCargado.ultimo : undefined;
  const horometroAnterior = ultimo?.lectura_horometro ?? null;
  const horometroActual = horometro === "" ? null : Number(horometro);
  const horometroValido = horometroActual !== null && Number.isFinite(horometroActual);
  const horometroRetrocede =
    midePorHorometro && horometroAnterior !== null && horometroValido
      ? horometroActual < horometroAnterior
      : false;
  const horasSugeridas =
    midePorHorometro && horometroAnterior !== null && horometroValido && !horometroRetrocede
      ? Math.round((horometroActual - horometroAnterior) * 100) / 100
      : null;
  const horasMostradas = horasEditadas
    ? horas
    : horasSugeridas === null
      ? ""
      : String(horasSugeridas);

  // ── Totales y cuadre ────────────────────────────────────────────────────
  const totalCombustibleC = incluyeCombustible
    ? centavos(Number(galones || 0) * Number(costoUnitario || 0))
    : 0;
  const totalUreaC = incluyeUrea
    ? renglones.reduce((a, r) => a + centavos(Number(r.cantidad || 0) * Number(r.precio || 0)), 0)
    : 0;
  const totalSistemaC = totalCombustibleC + totalUreaC;
  // El total del comprobante lo calcula el sistema: el conductor no lo escribe.
  const nombreComprobante = comprobanteTipo === "factura" ? "factura" : "boleta";

  const urea = estadoRenglones(renglones, true);
  // Qué falta para poder registrar, en palabras: un botón apagado sin decir por
  // qué hace pensar que lo que falta es la foto (que es opcional).
  const faltantesPaso: Record<Paso, string[]> = {
    unidad: [],
    queCompro: [],
    combustible: [],
    medidor: [],
    urea: [],
    comprobante: [],
    resumen: [],
  };
  if (escrita ? resolverUnidad(placaEfectiva, equipos).tipo === "vacia" : equipoId === "") {
    faltantesPaso.unidad.push(escrita ? "la placa de la unidad" : "la unidad");
  }
  if (grifoVigente === "") faltantesPaso.unidad.push("el proveedor");
  else if (esOtros && nombreOtro.length < 3) faltantesPaso.unidad.push("el nombre del grifo");
  if (!incluyeCombustible && !incluyeUrea) faltantesPaso.queCompro.push("combustible o urea");
  if (incluyeCombustible) {
    if (!(Number(galones) > 0)) {
      faltantesPaso.combustible.push(unidad === "L" ? "los litros" : "los galones");
    }
    if (!(Number(costoUnitario) > 0)) faltantesPaso.combustible.push("el C.U. del combustible");
    if (!escrita && equipo && !equipo.tipo_medidor) {
      faltantesPaso.medidor.push("el tipo de medidor de la unidad (se configura en Equipos)");
    } else if (
      !escrita &&
      !medidorOpcional &&
      (midePorOdometro ? odometro : horometro) === "" &&
      equipo
    ) {
      faltantesPaso.medidor.push("la lectura del medidor");
    }
    if (!escrita && !medidorOpcional && horasMostradas === "") {
      faltantesPaso.medidor.push("las horas abastecidas");
    }
  }
  if (incluyeUrea) {
    if (activas.length === 0) faltantesPaso.urea.push("un envase de urea activo");
    else if (!urea.listos) faltantesPaso.urea.push("cantidad y precio de la urea");
  }
  if (comprobanteNumero.trim() === "") faltantesPaso.comprobante.push("el N° del comprobante");

  // Un solo producto por permiso: no hay nada que elegir, el paso se salta.
  const pasos: Paso[] = [
    "unidad",
    ...(soloUna ? [] : (["queCompro"] as const)),
    ...(incluyeCombustible
      ? escrita
        ? (["combustible"] as const)
        : (["combustible", "medidor"] as const)
      : []),
    ...(incluyeUrea ? (["urea"] as const) : []),
    "comprobante",
    "resumen",
  ];
  const pasoActual: Paso = pasos.includes(paso) ? paso : "unidad";
  const indice = pasos.indexOf(pasoActual);
  const puedeAvanzar = faltantesPaso[pasoActual].length === 0;
  // Cambiar lo que se compró puede dejar un paso anterior incompleto (el
  // proveedor tiene que vender lo que se compra): el resumen manda a corregirlo.
  const primerPasoConFalta = pasos.find((p) => faltantesPaso[p].length > 0);
  const faltantes = pasos.flatMap((p) => faltantesPaso[p]);
  const irA = (p: Paso) => {
    setPaso(p);
    inicioPaso.current?.scrollIntoView?.({ block: "start" });
  };
  const siguiente = () => {
    if (puedeAvanzar && indice < pasos.length - 1) irA(pasos[indice + 1]);
  };
  const atras = () => {
    if (indice > 0) irA(pasos[indice - 1]);
  };
  const opcionesQueCompro = [
    { texto: "Combustible", combustible: true, urea: false, visible: secciones.combustible },
    { texto: "Urea", combustible: false, urea: true, visible: secciones.urea },
    {
      texto: "Las dos",
      combustible: true,
      urea: true,
      visible: secciones.combustible && secciones.urea,
    },
  ].filter((o) => o.visible);
  const nombreProveedor = esOtros
    ? nombreOtro
    : (proveedores.find((p) => String(p.id) === grifoVigente)?.nombre ?? "—");
  const puedeEnviar = !enviando && faltantes.length === 0;

  // ── Foto ────────────────────────────────────────────────────────────────
  /** JPG/PNG o PDF, comprimida en el teléfono antes de subir (la señal en ruta
   *  es mala), máximo 6 MB: lo mismo que las compras sueltas. */
  const elegirFoto = async (archivo: File | undefined) => {
    setErrorFoto(null);
    if (!archivo) {
      setFoto(null);
      return;
    }
    const r = await prepararFotoComprobante(archivo);
    if ("error" in r) {
      setErrorFoto(r.error);
      setFoto(null);
      return;
    }
    setFoto(r.lista);
  };

  // ── Envío ───────────────────────────────────────────────────────────────
  const limpiar = () => {
    if (usuarioId) borrarBorrador(usuarioId);
    datosDelBorrador.current = null;
    huellaEnvio.current = null;
    setBorradorRecuperadoEn(null);
    setPaso("unidad");
    setClienteUuid(crypto.randomUUID());
    setEquipoId("");
    setPlacaTexto("");
    setGrifoId("");
    setProveedorOtro("");
    setComprobanteTipo("factura");
    setComprobanteNumero("");
    setFecha(ahoraParaInputLocal());
    setFechaEditada(false);
    setFoto(null);
    setErrorFoto(null);
    setIncluyeCombustible(secciones.combustible);
    setIncluyeUrea(!secciones.combustible && secciones.urea);
    setTipoCombustible("diesel_b5");
    setGalones("");
    setUnidad("gal");
    setCostoUnitario("");
    setCostoEditado(false);
    setHorometro("");
    setOdometro("");
    setHoras("");
    setHorasEditadas(false);
    setMedidorCargado(null);
    setRenglones([nuevoRenglon(presentacionPorDefecto(presentaciones))]);
    setTotalBoleta("");
    setObservaciones("");
    setError(null);
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    // Enter dentro de un campo manda el formulario: antes del resumen solo
    // avanza de paso, nunca registra.
    if (pasoActual !== "resumen") {
      siguiente();
      return;
    }
    // El botón bloqueado no alcanza: un segundo toque entra antes de que
    // React repinte. El uuid igual impediría el duplicado, pero evitamos el
    // viaje.
    if (!puedeEnviar) return;
    setEnviando(true);
    setError(null);
    try {
      const cuerpoSinUuid = {
        ...(esOtros ? { proveedor_otro: nombreOtro } : { grifo_id: Number(grifoVigente) }),
        comprobante_tipo: comprobanteTipo,
        comprobante_numero: comprobanteNumero.trim(),
        // La unidad registrada o, si se escribió (0196), la placa: el servidor decide si es una
        // unidad que conoce.
        ...(escrita ? { placa_sin_alta: placaEfectiva } : { equipo_id: Number(equipoId) }),
        despachado_en: fechaIso(),
        total_boleta: totalSistemaC / 100,
        observaciones: observaciones.trim() || undefined,
        combustible: incluyeCombustible
          ? {
              tipo_combustible: tipoCombustible,
              cantidad: Number(galones),
              unidad,
              costo_unitario: Number(costoUnitario),
              lectura_horometro:
                !escrita && midePorHorometro && horometro !== "" ? Number(horometro) : undefined,
              lectura_odometro:
                !escrita && midePorOdometro && odometro !== "" ? Number(odometro) : undefined,
              horas_abastecidas:
                !escrita && horasMostradas !== "" ? Number(horasMostradas) : undefined,
            }
          : undefined,
        urea: incluyeUrea
          ? {
              // POR BULTO cada uno: el servidor resuelve el factor de cada
              // presentación y suma los litros.
              lineas: renglones.map((r) => ({
                presentacion: r.presentacion,
                cantidad_bultos: Number(r.cantidad),
                costo_unitario: Number(r.precio),
              })),
            }
          : undefined,
      };
      // Si la pantalla murió DESPUÉS de enviar y antes de limpiar, el borrador
      // revive con el mismo uuid. Si el conductor cambió algo y manda otra
      // compra, el servidor la tomaría por reintento y perdería lo nuevo en
      // silencio: con datos distintos a los últimos enviados, uuid nuevo.
      const huella = JSON.stringify(cuerpoSinUuid);
      let uuidEnvio = clienteUuid;
      if (huellaEnvio.current !== null && huellaEnvio.current !== huella) {
        uuidEnvio = crypto.randomUUID();
        setClienteUuid(uuidEnvio);
      }
      huellaEnvio.current = huella;
      if (usuarioId && datosDelBorrador.current) {
        guardarBorrador(usuarioId, {
          ...datosDelBorrador.current,
          clienteUuid: uuidEnvio,
          huellaEnvio: huella,
        });
      }
      const body = { cliente_uuid: uuidEnvio, ...cuerpoSinUuid };
      const res = await apiFetch("/api/erp/combustible/compras-ruta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      // 202 = sin red: quedó en la cola del dispositivo y se envía sola.
      if (!res.ok && res.status !== 202) {
        const cuerpo = await res.json().catch(() => null);
        setError(mensajeDeError(cuerpo, "No se pudo registrar la compra."));
        return;
      }

      // La foto va DESPUÉS y apunta a la compra por su uuid: sin señal, la
      // compra todavía no tiene id. La cola drena en orden.
      let resultadoFoto: "subida" | "encolada" | "fallo" | "sin_foto" = "sin_foto";
      if (foto) {
        const formData = new FormData();
        formData.append("archivo", foto);
        // El uuid de ESTA entrada de la cola, distinto al de la compra.
        formData.append("cliente_uuid", crypto.randomUUID());
        try {
          const rf = await apiFetch(
            `/api/erp/combustible/compras-ruta/por-uuid/${uuidEnvio}/comprobante`,
            { method: "POST", body: formData }
          );
          resultadoFoto = rf.status === 202 ? "encolada" : rf.ok ? "subida" : "fallo";
        } catch {
          resultadoFoto = "fallo";
        }
      }

      const papel = `la ${comprobanteTipo} ${comprobanteNumero.trim()}`;
      const mensaje =
        res.status === 202
          ? `Sin conexión: ${papel} quedó guardada en este equipo y se enviará sola${foto ? ", con su foto," : ""} cuando vuelva la señal.`
          : resultadoFoto === "sin_foto"
            ? `Tu compra se registró con éxito (${papel}). Tienes 24 horas para adjuntar la foto desde el historial.`
            : resultadoFoto === "fallo"
              ? `Tu compra se registró con éxito (${papel}), pero la foto NO se pudo subir: adjúntala desde el historial.`
              : resultadoFoto === "encolada"
                ? `Tu compra se registró con éxito (${papel}). La foto se enviará cuando vuelva la señal.`
                : `Tu compra se registró con éxito (${papel}), con su comprobante.`;
      // Primero limpiar (borra el borrador) y recién después avisar: avisar cierra
      // la ventana y desmonta este formulario.
      limpiar();
      // El historial unificado muestra la boleta nueva.
      window.dispatchEvent(new Event("combustible:actualizado"));
      onRegistrada(mensaje);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="px-5 pb-1 pt-4">
      {borradorRecuperadoEn !== null && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <span>
            Recuperamos lo que estabas escribiendo (guardado a las{" "}
            {new Date(borradorRecuperadoEn).toLocaleTimeString("es-PE", {
              hour: "2-digit",
              minute: "2-digit",
            })}
            ). La foto no se guarda: vuelve a elegirla.
          </span>
          <button
            type="button"
            onClick={limpiar}
            className="rounded-lg border border-amber-300 px-3 py-1 text-xs font-semibold hover:bg-amber-100"
          >
            Empezar de cero
          </button>
        </div>
      )}
      {avisoViaje && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <span>{avisoViaje}</span>
          <button
            type="button"
            onClick={cerrarAvisoViaje}
            className="rounded-lg border border-amber-300 px-3 py-1 text-xs font-semibold hover:bg-amber-100"
          >
            Entendido
          </button>
        </div>
      )}
      {errorCarga && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {errorCarga}
        </div>
      )}

      <form onSubmit={enviar} noValidate>
        <div ref={inicioPaso} className="scroll-mt-16">
          <p className="text-xs font-semibold text-slate-500">
            Paso {indice + 1} de {pasos.length}
          </p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-[#BADC1E] transition-all"
              style={{ width: `${((indice + 1) / pasos.length) * 100}%` }}
            />
          </div>
        </div>

        {pasoActual === "unidad" && (
          <Seccion titulo="Unidad y proveedor" textoInterruptor="">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Un <div> con su etiqueta aparte: dentro de un <label>, un clic en la
                lista del buscador reactivaría el botón y la cerraría. */}
              <div className="flex flex-col gap-1">
                <label htmlFor="compra-unidad" className={CLASE_ETIQUETA}>
                  Unidad
                </label>
                {unidadDelViaje ? (
                  <>
                    <input
                      id="compra-unidad"
                      className={CLASE_CAMPO}
                      value={unidadDelViaje.placa_codigo}
                      readOnly
                      aria-readonly="true"
                    />
                    <span className="text-xs text-gray-500">
                      Es la unidad de tu viaje. Si no es la correcta, avisa al encargado.
                    </span>
                  </>
                ) : escrita ? (
                  <>
                    <CampoUnidadPlaca
                      id="compra-unidad"
                      equipos={equipos}
                      texto={placaTexto}
                      onTexto={setPlacaTexto}
                      className={CLASE_CAMPO}
                    />
                    <span className="text-xs text-gray-500">
                      Escribe la placa. Esta compra no pide medidor ni horas.
                    </span>
                  </>
                ) : (
                  <SelectorBuscable
                    id="compra-unidad"
                    opciones={opcionesUnidad}
                    valor={equipoId}
                    placeholder="Elegir unidad"
                    etiquetaBuscador="Buscar unidad"
                    onElegir={(valor) => {
                      // Otra unidad, otro contexto: lo escrito para la anterior no aplica.
                      setEquipoId(valor);
                      setHorasEditadas(false);
                      setHorometro("");
                      setOdometro("");
                    }}
                  />
                )}
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="compra-proveedor" className={CLASE_ETIQUETA}>
                  Proveedor
                </label>
                <SelectorBuscable
                  id="compra-proveedor"
                  opciones={opcionesProveedor}
                  valor={grifoVigente}
                  placeholder="Elegir proveedor"
                  etiquetaBuscador="Buscar proveedor"
                  onElegir={(valor) => {
                    setGrifoId(valor);
                    // El precio que puso el proveedor anterior no es el de "Otros".
                    if (valor === PROVEEDOR_OTROS && !costoEditado) setCostoUnitario("");
                    setCostoEditado(false);
                    // El precio de catálogo de la urea es por proveedor.
                    setRenglones((rs) =>
                      rs.map((r) => {
                        if (!r.precioAuto) return r;
                        const v = precioVigenteUrea(
                          preciosUrea,
                          valor,
                          r.presentacion,
                          fechaEditada ? fecha : ""
                        );
                        return { ...r, precio: v ? String(Number(v.precio_por_bulto)) : "" };
                      })
                    );
                  }}
                />
              </div>
            </div>
            {esOtros && (
              <label className="flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>Nombre del grifo</span>
                <input
                  id="compra-proveedor-otro"
                  className={CLASE_CAMPO}
                  value={proveedorOtro}
                  maxLength={80}
                  onChange={(e) => setProveedorOtro(e.target.value)}
                  placeholder="Ej. Grifo El Sol"
                />
                <span className="text-xs text-gray-500">
                  Para un grifo que no usas seguido: el nombre queda en el historial. No hay precio
                  de catálogo, escribe el de la boleta.
                </span>
              </label>
            )}
            {equipo && incluyeUrea && <ConductorDeLaUnidad equipo={equipo} />}
            {equipoId !== "" && incluyeCombustible && !equipo?.tipo_medidor && (
              <p className="text-xs text-red-600">
                Esta unidad no tiene tipo de medidor (horómetro/odómetro). Configúralo en Equipos
                antes de continuar.
              </p>
            )}
            {proveedores.length === 0 && (
              <p className="text-xs text-amber-700">
                {incluyeCombustible && incluyeUrea
                  ? "Ningún proveedor vende combustible y urea en ruta a la vez. Registra cada producto por separado o pídele a un administrador que marque el proveedor."
                  : "No hay proveedores marcados para esto. Pídele a un administrador que los marque en Combustible → Proveedores."}
              </p>
            )}
          </Seccion>
        )}

        {pasoActual === "queCompro" && (
          <Seccion titulo="¿Qué compraste?" textoInterruptor="">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {opcionesQueCompro.map((o) => {
                const elegida = incluyeCombustible === o.combustible && incluyeUrea === o.urea;
                return (
                  <button
                    key={o.texto}
                    type="button"
                    aria-pressed={elegida}
                    onClick={() => {
                      setIncluyeCombustible(o.combustible);
                      setIncluyeUrea(o.urea);
                    }}
                    className={`rounded-xl border px-4 py-4 text-sm font-semibold ${
                      elegida
                        ? "border-[#BADC1E] bg-[#BADC1E] text-[#0A1014]"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {o.texto}
                  </button>
                );
              })}
            </div>
          </Seccion>
        )}

        {pasoActual === "combustible" && (
          <Seccion titulo="Combustible" textoInterruptor="">
            <div className="grid grid-cols-6 gap-3">
              <label className="col-span-3 flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>Combustible</span>
                <select
                  id="compra-tipo-combustible"
                  className={CLASE_CAMPO}
                  value={tipoCombustible}
                  onChange={(e) => {
                    setTipoCombustible(e.target.value as TipoCombustible);
                    setCostoEditado(false);
                  }}
                >
                  {(Object.keys(ETIQUETA_COMBUSTIBLE) as TipoCombustible[]).map((t) => (
                    <option key={t} value={t}>
                      {ETIQUETA_COMBUSTIBLE[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="col-span-3 flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>{unidad === "L" ? "Litros" : "Galones"}</span>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min={0}
                    step="0.001"
                    id="compra-galones"
                    className={`${CLASE_CAMPO} min-w-0 flex-1`}
                    value={galones}
                    onChange={(e) => setGalones(e.target.value)}
                  />
                  <select
                    id="compra-unidad-medida"
                    aria-label="Unidad de la cantidad"
                    className={CLASE_CAMPO.replace("w-full", "w-20 shrink-0")}
                    value={unidad}
                    onChange={(e) => {
                      const nueva = e.target.value === "L" ? "L" : "gal";
                      if (nueva === unidad) return;
                      setUnidad(nueva);
                      // El precio de catálogo es por galón: al cambiar de unidad se
                      // vacía y se escribe el de la boleta, sin inventar uno.
                      setCostoUnitario("");
                      setCostoEditado(true);
                    }}
                  >
                    <option value="gal">gal</option>
                    <option value="L">L</option>
                  </select>
                </div>
              </label>
              <label className="col-span-6 flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>C.U. (S/ {unidad})</span>
                <input
                  type="number"
                  min={0}
                  step="0.0001"
                  id="compra-costo-unitario"
                  className={CLASE_CAMPO}
                  value={costoUnitario}
                  onChange={(e) => {
                    setCostoUnitario(e.target.value);
                    setCostoEditado(true);
                  }}
                />
                {unidad === "L" && (
                  <span className="text-xs text-slate-400">Precio por litro, el de la boleta</span>
                )}
              </label>
            </div>
            <p className="text-xs text-slate-400">
              El costo se autocompleta con el precio vigente a la fecha. Puedes corregirlo si ese
              día pagaste distinto.
            </p>
          </Seccion>
        )}

        {pasoActual === "medidor" && (
          <Seccion
            titulo={
              midePorOdometro ? "Odómetro y horas abastecidas" : "Horómetro y horas abastecidas"
            }
            textoInterruptor=""
          >
            {equipoId !== "" && !equipo?.tipo_medidor && (
              <p className="text-xs text-red-600">
                Esta unidad no tiene tipo de medidor (horómetro/odómetro). Configúralo en Equipos
                antes de continuar.
              </p>
            )}
            <div className="grid grid-cols-6 gap-3">
              <label className="col-span-6 flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>{midePorOdometro ? "Odómetro" : "Horómetro"}</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!equipo?.tipo_medidor}
                  id="compra-medidor"
                  className={CLASE_CAMPO}
                  value={midePorOdometro ? odometro : horometro}
                  onChange={(e) =>
                    midePorOdometro ? setOdometro(e.target.value) : setHorometro(e.target.value)
                  }
                />
              </label>
              <label className="col-span-6 flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>Horas abastecidas (desde la carga anterior)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  id="compra-horas"
                  className={CLASE_CAMPO}
                  value={horasMostradas}
                  onChange={(e) => {
                    // Vaciarlo devuelve el campo al cálculo automático.
                    setHorasEditadas(e.target.value !== "");
                    setHoras(e.target.value);
                  }}
                />
                {midePorHorometro && ultimo !== undefined && (
                  <span
                    className={`text-xs ${horometroRetrocede ? "text-amber-600" : "text-slate-400"}`}
                  >
                    {horometroAnterior === null
                      ? "No hay una carga anterior con horómetro de esta unidad: escribe las horas a mano."
                      : horometroRetrocede
                        ? `La lectura es menor que la de la carga anterior (${horometroAnterior.toLocaleString("es-PE")} h). Revísala; si es correcta, escribe las horas a mano.`
                        : `Carga anterior: ${horometroAnterior.toLocaleString("es-PE")} h. Las horas se calculan solas; puedes corregirlas.`}
                  </span>
                )}
              </label>
            </div>
          </Seccion>
        )}

        {pasoActual === "urea" && (
          <Seccion titulo="Urea" textoInterruptor="">
            {activas.length === 0 && <AvisoSinEnvases />}
            <RenglonesUrea
              renglones={renglones}
              setRenglones={setRenglones}
              activas={activas}
              conPrecio
              vigentePara={(codigo) =>
                precioVigenteUrea(preciosUrea, grifoVigente, codigo, fechaEditada ? fecha : "")
              }
              titulo="Qué se compró"
            />
            <p className="text-xs text-slate-400">
              La urea comprada en ruta no baja el stock del almacén: nunca pasó por el depósito.
            </p>
          </Seccion>
        )}

        {pasoActual === "comprobante" && (
          <Seccion titulo={`Datos de la ${nombreComprobante}`} textoInterruptor="">
            <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
              <label className="flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>Comprobante</span>
                <select
                  id="compra-comprobante-tipo"
                  className={CLASE_CAMPO}
                  value={comprobanteTipo}
                  onChange={(e) => setComprobanteTipo(e.target.value as "boleta" | "factura")}
                >
                  <option value="boleta">Boleta</option>
                  <option value="factura">Factura</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={CLASE_ETIQUETA}>N° del comprobante</span>
                <input
                  id="compra-comprobante-numero"
                  className={CLASE_CAMPO}
                  value={comprobanteNumero}
                  onChange={(e) => setComprobanteNumero(e.target.value)}
                  placeholder="Ej. B001-00012345"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>Fecha y hora</span>
                <input
                  type="datetime-local"
                  id="compra-fecha"
                  className={CLASE_CAMPO}
                  value={fecha}
                  onChange={(e) => {
                    setFecha(e.target.value);
                    setFechaEditada(true);
                  }}
                />
              </label>
              <div className="flex flex-col gap-1">
                <span className={CLASE_ETIQUETA}>
                  Foto o PDF de la {nombreComprobante} (opcional ahora; 24 h para subirla)
                </span>
                <BotonArchivo
                  archivo={foto}
                  onElegir={elegirFoto}
                  texto={`Subir foto de la ${nombreComprobante}`}
                  destacado
                />
                {errorFoto && <span className="text-xs text-red-600">{errorFoto}</span>}
              </div>
            </div>
            <p className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-500">
              Si ahora no tienes la foto, no pasa nada: tienes 24 horas para subirla después desde
              el historial.
            </p>
          </Seccion>
        )}

        {pasoActual === "resumen" && (
          <Seccion titulo="Resumen de tu compra" textoInterruptor="">
            <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 text-sm text-slate-800">
              <ResumenLinea
                nombre="Unidad"
                valor={escrita ? placaEfectiva || "—" : equipo ? equipo.placa_codigo : "—"}
              />
              <ResumenLinea nombre="Proveedor" valor={nombreProveedor} />
              <ResumenLinea
                nombre={comprobanteTipo === "factura" ? "Factura" : "Boleta"}
                valor={comprobanteNumero.trim() || "—"}
              />
              <ResumenLinea
                nombre="Fecha y hora"
                valor={new Date(fechaIso()).toLocaleString("es-PE", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              />
              {incluyeCombustible && (
                <div className="border-t border-slate-200 pt-2">
                  <ResumenLinea
                    nombre={`${ETIQUETA_COMBUSTIBLE[tipoCombustible]}: ${galones} ${unidad} × S/ ${costoUnitario}`}
                    valor={soles(totalCombustibleC)}
                  />
                  <p className="text-xs text-slate-500">
                    {midePorOdometro ? "Odómetro" : "Horómetro"}:{" "}
                    {midePorOdometro ? odometro : horometro} · Horas abastecidas: {horasMostradas}
                  </p>
                </div>
              )}
              {incluyeUrea && (
                <div className="border-t border-slate-200 pt-2">
                  {renglones.map((r) => (
                    <ResumenLinea
                      key={r.clave}
                      nombre={`Urea ${presentaciones.find((x) => x.codigo === r.presentacion)?.nombre ?? r.presentacion}: ${r.cantidad} × S/ ${r.precio}`}
                      valor={soles(centavos(Number(r.cantidad || 0) * Number(r.precio || 0)))}
                    />
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between border-t border-slate-300 pt-2 text-base font-bold">
                <span>Total de la {nombreComprobante}</span>
                <span id="compra-total-boleta" className="tabular-nums">
                  {soles(totalSistemaC)}
                </span>
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <span className={CLASE_ETIQUETA}>Observaciones (opcional)</span>
              <input
                className={CLASE_CAMPO}
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
              />
            </label>
          </Seccion>
        )}

        {error && (
          <div role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {pasoActual !== "resumen" && faltantesPaso[pasoActual].length > 0 && (
          <div
            role="status"
            className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
          >
            <strong>Para continuar falta:</strong> {faltantesPaso[pasoActual].join(", ")}.
          </div>
        )}
        {pasoActual === "resumen" && primerPasoConFalta && (
          <div
            role="status"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
          >
            <span>
              <strong>Para registrar falta:</strong> {faltantes.join(", ")}.
            </span>
            <button
              type="button"
              onClick={() => irA(primerPasoConFalta)}
              className="rounded-lg border border-amber-300 px-3 py-1 text-xs font-semibold hover:bg-amber-100"
            >
              Corregir
            </button>
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-slate-200 py-4">
          {indice === 0 ? (
            <button
              key="limpiar"
              type="button"
              onClick={limpiar}
              disabled={enviando}
              className="rounded-xl px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Limpiar
            </button>
          ) : (
            <button
              key="atras"
              type="button"
              onClick={atras}
              disabled={enviando}
              className="rounded-xl px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Atrás
            </button>
          )}
          {pasoActual === "resumen" ? (
            <button
              key="registrar"
              type="submit"
              disabled={!puedeEnviar}
              className="rounded-xl border border-[#BADC1E] bg-[#BADC1E] px-5 py-2 text-sm font-semibold text-[#0A1014] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {enviando ? "Guardando…" : "Registrar compra"}
            </button>
          ) : (
            <button
              key="siguiente"
              type="button"
              onClick={siguiente}
              disabled={!puedeAvanzar}
              className="rounded-xl border border-[#BADC1E] bg-[#BADC1E] px-5 py-2 text-sm font-semibold text-[#0A1014] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Siguiente
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

/** La pantalla "Compra en ruta": el historial de las boletas en primer plano y un
 *  botón para registrar una nueva, que abre el formulario en una ventana. Es lo
 *  mismo que ve el conductor en Tanques, con el botón de registrar. */
export default function CompraEnRuta({
  enOperaciones = false,
}: {
  /** Dentro de «Gestión de operaciones» se dibuja como en la maqueta. El formulario es el mismo. */
  enOperaciones?: boolean;
}) {
  const { usuario } = useAuth();
  const secciones = useMemo(() => seccionesCompraEnRuta(usuario), [usuario]);
  const [abierto, setAbierto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [abierto]);

  if (!secciones.combustible && !secciones.urea) {
    return (
      <div className="p-6 text-sm text-slate-500">
        Tu perfil no registra compras en ruta. Si lo necesitas, pídeselo a un administrador.
      </div>
    );
  }

  const abrir = () => {
    setAviso(null);
    setAbierto(true);
  };

  return (
    <div>
      {enOperaciones ? (
        <div className="mb-4">
          <Encabezado
            ruta="Operaciones / Combustible"
            titulo="Compra en ruta"
            detalle="Compras de combustible y urea que las unidades hacen a un proveedor durante el viaje."
            accion={
              <button type="button" onClick={abrir} className={CLASE_ACCION_PRINCIPAL}>
                <Plus size={16} /> Registrar compra
              </button>
            }
          />
        </div>
      ) : (
        <div className="mb-6 flex flex-col gap-4 lg:mb-10 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          <div className="shrink-0">
            <h1 className="text-lg font-extrabold tracking-tight text-white sm:text-xl lg:text-2xl">
              Compra en ruta
            </h1>
            <p className="text-xs text-[#94a3b8] sm:text-sm">
              {secciones.combustible && secciones.urea
                ? "Una sola boleta o factura, aunque hayas comprado combustible y urea juntos."
                : "Tus boletas o facturas de lo que compraste en el viaje."}
            </p>
          </div>
          <button
            type="button"
            onClick={abrir}
            className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#a3e635] bg-[#192526] px-3 py-2 text-sm font-semibold text-white transition-all hover:bg-[#0D1719] active:scale-95"
          >
            <ClipboardCheck className="h-4 w-4 shrink-0" /> Registrar compra
          </button>
        </div>
      )}

      {aviso && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          {aviso}
        </div>
      )}

      <HistorialComprasRuta enOperaciones={enOperaciones} />

      {abierto && (
        // Cerrar NO borra lo escrito: el borrador se guarda al desmontar. Por eso
        // tocar fuera de la ventana no la cierra (en el celular, un toque de más
        // no debe tirar la ventana); se cierra con la X, Escape o al registrar.
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Registrar compra en ruta"
            className="w-full max-w-xl bg-white shadow-xl sm:rounded-2xl"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3 sm:rounded-t-2xl">
              <h2 className="text-lg font-bold text-slate-800">Registrar compra en ruta</h2>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                aria-label="Cerrar"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <FormularioCompra
              onRegistrada={(mensaje) => {
                setAviso(mensaje);
                setAbierto(false);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
