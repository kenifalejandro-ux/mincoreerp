import {
  ChevronDown,
  ChevronsLeft,
  Cylinder,
  Droplets,
  Fuel,
  History,
  Inbox,
  LayoutDashboard,
  Navigation,
  Receipt,
  Route,
  ScrollText,
  SearchCheck,
  ShieldCheck,
  Tag,
  Tractor,
  Truck,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Fragment, useState } from "react";

import { conEcosistemasBajoBandeja, conMiJornadaPrimero } from "./ordenDelMenu";
import { useAuth } from "../../context/AuthContext";
import {
  ecosistemaDeLaPestana,
  ecosistemaDeModulo,
  modulosDeEcosistemas,
  pestaniaTrasladada,
} from "../../ecosistemas/ecosistemas";
import { iconoDe } from "../../ecosistemas/iconos";
import { MODULOS_CLIENTE } from "../../modules/registry";
import { puedeVerBandeja } from "../bandeja/bandejaAcceso";
import { useContadorBandeja } from "../bandeja/useContadorBandeja";
import { checklistsSoloEnEcosistema } from "../checklists/soloEnEcosistema";
import { puedeVerAuditoria } from "../combustible/auditoriaAcceso";
import { puedeVerBitacora } from "../combustible/bitacoraAcceso";
import { puedeVerCisternas } from "../combustible/cisternasAcceso";
import { puedeCompraEnRuta, puedeVerDespachoGrifo } from "../combustible/compraEnRutaAcceso";
import { puedeVerPrecios } from "../combustible/preciosAcceso";
import { edicionDeProveedoresEnElEcosistema } from "../combustible/proveedoresEnEcosistema";
import {
  esPerfilConTanquetas,
  esPerfilSoloTanqueta,
  useTanquetasHabilitadas,
} from "../combustible/tanquetasAcceso";
import { SubmenuDesplegable } from "../comunes/SubmenuDesplegable";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";
import {
  destinoDeFlota,
  miViajeVaEnFlota,
  puedeVerFlota,
  puedeVerMiViaje,
  puedeVerUnidades,
  puedeVerViajes,
} from "../flota/flotaAcceso";
import { etiquetaDeEntrada } from "../jornada/jornadaAcceso";
import { jornadaDeRutaEsNueva, marcarJornadaDeRutaVista } from "../jornada/novedadRuta";

// Submenú de Combustible. Los íconos son de trazo (lucide), los mismos que
// usan las acciones de la tabla de tanques. El orden sigue el flujo: primero el alta (proveedores
// y sus precios), luego la cisterna que recibe, el tanque y la tanqueta que reparten, la urea y
// la compra en ruta; al final lo que se consulta (histórico, auditoría, bitácora).
const SUBMENU_COMBUSTIBLE_BASE: { tab: string; label: string; Icono: LucideIcon }[] = [
  { tab: "combustible:mi_viaje", label: "Mi viaje", Icono: Navigation },
  { tab: "combustible:despacho_grifo", label: "Despacho grifo", Icono: Fuel },
  { tab: "combustible:proveedores", label: "Proveedores", Icono: Wrench },
  { tab: "combustible:precios", label: "Precios", Icono: Tag },
  { tab: "combustible:cisternas", label: "Cisternas", Icono: Truck },
  { tab: "combustible", label: "Tanques", Icono: Fuel },
  { tab: "combustible:tanquetas", label: "Tanquetas", Icono: Cylinder },
  { tab: "combustible:urea", label: "Urea", Icono: Droplets },
  { tab: "combustible:compra_ruta", label: "Compra en ruta", Icono: Receipt },
  { tab: "combustible:historico", label: "Histórico", Icono: History },
  { tab: "combustible:auditoria", label: "Auditoría", Icono: SearchCheck },
  { tab: "combustible:bitacora", label: "Bitácora", Icono: ScrollText },
];

// El grifero y el conductor ven pocas pestañas y las conocen en este orden: se les deja como estaba,
// el orden por flujo de arriba es el de quien administra.
const ORDEN_DE_CAMPO = [
  "combustible:mi_viaje",
  "combustible:despacho_grifo",
  "combustible:compra_ruta",
  "combustible",
  "combustible:tanquetas",
  "combustible:cisternas",
  "combustible:historico",
  "combustible:urea",
  "combustible:precios",
  "combustible:proveedores",
  "combustible:auditoria",
  "combustible:bitacora",
];

// Submenú de Gestión operacional de flota: Registro de unidades (lo que antes era
// "Equipos") y Viajes, que salió de Combustible.
const SUBMENU_FLOTA: { tab: string; label: string; Icono: LucideIcon }[] = [
  { tab: "flota", label: "Registro de unidades", Icono: Tractor },
  { tab: "flota:viajes", label: "Viajes", Icono: Route },
];

// Los ecosistemas (ver ecosistemas/ecosistemas.ts) son espacios aparte con su propio menú. Acá solo está la
// puerta de cada uno: la entrada del ERP y un submenú con el acceso, que salen de su declaración.

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: any) => void;
  abierto: boolean;
  onToggle: () => void;
}

export default function Sidebar({ activeTab, setActiveTab, abierto, onToggle }: SidebarProps) {
  const { usuario } = useAuth();
  // «Tanquetas» (0229): el interruptor de su perfil en la empresa. Sin él, el conductor no ve la pestaña.
  const tanquetasOn = useTanquetasHabilitadas(usuario);

  // Flota aparece si hay algo adentro: quien solo tiene Viajes (sin Registro de
  // unidades) también ve el grupo.
  // Los ecosistemas van justo debajo de «Bandeja» (ver ordenDelMenu.ts).
  const tabs = conMiJornadaPrimero(
    conEcosistemasBajoBandeja(
      MODULOS_CLIENTE.filter((modulo) =>
        modulo.id === "flota"
          ? puedeVerFlota(usuario)
          : ecosistemaDeModulo(modulo.id)
            ? ecosistemaDeModulo(modulo.id)!.puedeVer(usuario)
            : modulo.id === "checklists" && checklistsSoloEnEcosistema(usuario)
              ? false
              : usuario?.modulosPermitidos.includes(modulo.id)
      ),
      modulosDeEcosistemas()
    ),
    usuario?.rol
  );
  const submenusFlota = SUBMENU_FLOTA.filter(({ tab }) =>
    tab === "flota" ? puedeVerUnidades(usuario) : puedeVerViajes(usuario)
  );
  const deCampo = usuario?.rol === "grifero" || usuario?.rol === "conductor_ruta";
  const submenuCombustible = deCampo
    ? [...SUBMENU_COMBUSTIBLE_BASE].sort(
        (a, b) => ORDEN_DE_CAMPO.indexOf(a.tab) - ORDEN_DE_CAMPO.indexOf(b.tab)
      )
    : SUBMENU_COMBUSTIBLE_BASE;
  const submenusVisibles = submenuCombustible.filter(({ tab }) => {
    // Lo que ya vive dentro de un ecosistema no se repite en este menú (ver ecosistemas.ts).
    if (pestaniaTrasladada(tab, usuario)) return false;
    // El conductor de mina y el operario solo tienen «Tanquetas», y solo si su empresa la enciende.
    if (esPerfilSoloTanqueta(usuario?.rol)) return tab === "combustible" && tanquetasOn;
    // «Tanquetas» del conductor de ruta (la pestaña «Tanques» para él): depende del interruptor, aunque
    // tenga el permiso a mano, porque el servidor le respondería 403.
    if (tab === "combustible" && esPerfilConTanquetas(usuario?.rol)) return tanquetasOn;
    // No tiene pestaña propia en la matriz de permisos: junta dos que sí (ver
    // compraEnRutaAcceso.ts).
    if (tab === "combustible:compra_ruta") return puedeCompraEnRuta(usuario);
    // Cisternas tiene su permiso propio: el grifero la ve aunque su fallback solo muestre dos.
    if (tab === "combustible:cisternas") return puedeVerCisternas(usuario);
    // Auditoría es solo del administrador y Bitácora, del administrador y el operador (ver sus *Acceso.ts).
    if (tab === "combustible:auditoria") return puedeVerAuditoria(usuario);
    if (tab === "combustible:bitacora") return puedeVerBitacora(usuario);
    // Precios une combustible y urea: se decide con los dos permisos (no hay
    // un permiso "combustible:precios"), igual que la pantalla.
    if (tab === "combustible:precios") return puedeVerPrecios(usuario);
    // Mi viaje llama al módulo Viajes: sin él no se muestra (el servidor daría 403).
    if (tab === "combustible:mi_viaje") return puedeVerMiViaje(usuario);
    // Despacho grifo es solo del conductor (habilitado por su perfil, sin casilla propia por ahora).
    if (tab === "combustible:despacho_grifo") return puedeVerDespachoGrifo(usuario);
    // Con Gestión de proveedores (y permiso para escribir en él) los proveedores se manejan allá: la
    // pestaña de Combustible se oculta, aunque tuviera un permiso puesto a mano.
    if (tab === "combustible:proveedores" && edicionDeProveedoresEnElEcosistema(usuario))
      return false;
    const pestana = tab === "combustible" ? "tanques" : tab.split(":")[1];
    const override = usuario?.permisosPestanas?.[`combustible:${pestana}`];
    if (override !== undefined) return override;
    // Era un botón de Tanques: se respeta su permiso anterior si existe.
    if (tab === "combustible:proveedores") {
      const antiguo = usuario?.permisosPestanas?.["combustible:tanques:proveedores"];
      return antiguo ?? (usuario?.rol === "admin" || usuario?.rol === "operador");
    }
    // El conductor compra y consulta sus compras (urea incluida) en "Compra en
    // ruta": no ve la pestaña Urea, que es del almacén. Un permiso que el admin
    // le dio a mano sí manda (más arriba).
    if (usuario?.rol === "conductor_ruta")
      return tab === "combustible" || tab === "combustible:mi_viaje";
    // Tanquetas: es donde recibe la tanqueta de vuelta (0143).
    if (usuario?.rol === "grifero") return tab === "combustible" || tab === "combustible:tanquetas";
    if (usuario?.rol === "encargado_urea") return tab === "combustible:urea";
    // Operador y Lectura parten con acceso amplio a Combustible (matriz
    // robusta de perfiles): sin override, ven todos los submenús.
    return true;
  });
  // La Bandeja junta las alertas de todos los módulos: es un ítem propio y no
  // un submenú de Combustible. Quién la ve: bandejaAcceso.ts.
  const verBandeja = puedeVerBandeja(usuario);
  const contador = useContadorBandeja(verBandeja);
  const hayDashboard = tabs.some((m) => m.id === "dashboard");
  const botonBandeja = verBandeja ? (
    <button
      key="bandeja"
      onClick={() => setActiveTab("bandeja")}
      className={`w-full text-left px-6 py-3 flex items-center gap-3 text-sm transition-all relative ${
        activeTab === "bandeja"
          ? "bg-[#BADC1E] text-[#0A1014] font-semibold"
          : "text-slate-500 hover:bg-[#BADC1E] hover:text-[#0A1014] font-medium"
      }`}
    >
      {activeTab === "bandeja" && (
        <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#BADC1E]" />
      )}
      <span className={activeTab === "bandeja" ? "text-[#0A1014]" : "text-slate-400"}>
        <Inbox size={18} strokeWidth={2} />
      </span>
      <span className="tracking-tight">Bandeja</span>
      {contador.pendientes > 0 && (
        <span
          className={`ml-auto min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums flex items-center justify-center ${
            contador.criticas > 0 ? "bg-red-600 text-white" : "bg-slate-600 text-white"
          }`}
          title={
            contador.criticas > 0
              ? `${contador.pendientes} sin resolver, ${contador.criticas} crítica(s)`
              : `${contador.pendientes} sin resolver`
          }
          aria-label={
            contador.criticas > 0
              ? `${contador.pendientes} alertas sin resolver, ${contador.criticas} críticas`
              : `${contador.pendientes} alertas sin resolver`
          }
        >
          {contador.pendientes > 99 ? "99+" : contador.pendientes}
        </span>
      )}
    </button>
  ) : null;

  const puedeVerFacturacion = (() => {
    if (usuario?.rol === "admin") return true;
    const override = usuario?.permisosPestanas?.["facturacion:principal"];
    if (override !== undefined) return override;
    // Exclusiva de Admin por defecto (confirmado por Kenif, 2026-10-01); el
    // admin del tenant puede habilitarla por usuario desde Configuración.
    return false;
  })();

  // El submenú de Combustible se abre/cierra con la flechita, no con el
  // click de navegar -- antes se abría solo porque isActive lo forzaba, y
  // Kenif pidió separarlos: click en "Combustible" navega, click en la
  // flecha despliega/pliega, cada uno su gesto.
  const [combustibleDesplegado, setCombustibleDesplegado] = useState(false);
  // Igual el de Gestión operacional de flota.
  const [flotaDesplegada, setFlotaDesplegada] = useState(false);
  // Y el de cada ecosistema, por su id: la entrada solo despliega, el submenú abre el ecosistema.
  const [ecosistemasDesplegados, setEcosistemasDesplegados] = useState<Record<string, boolean>>({});
  const alternarEcosistema = (id: string) =>
    setEcosistemasDesplegados((actual) => ({ ...actual, [id]: !actual[id] }));

  return (
    <aside
      data-menu-lateral
      className={`absolute inset-y-0 left-0 z-40 w-64 max-w-[85vw] shrink-0 overflow-y-auto pb-6 bg-[#192526] border-l-3 border-[#BADC1E] flex flex-col shadow-[4px_0_24px_rgba(0,0,0,0.02)] transition-transform duration-300 ease-out lg:static lg:transition-[width] ${
        abierto
          ? "translate-x-0 lg:w-64"
          : "-translate-x-full lg:translate-x-0 lg:w-0 lg:overflow-hidden lg:border-l-0"
      }`}
    >
      <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">
          Módulos Operativos
        </span>
        <button
          onClick={onToggle}
          aria-label="Ocultar menú"
          title="Ocultar menú"
          className="p-1 rounded text-slate-400 hover:text-[#BADC1E] hover:bg-white/5 transition-colors shrink-0"
        >
          <ChevronsLeft size={18} />
        </button>
      </div>

      <nav className="flex-1 py-4 flex flex-col gap-1">
        {!hayDashboard && botonBandeja}
        {tabs.map((tab) => {
          // Combustible (y, aparte, Gestión operacional de flota) tiene submenú: adentro
          // viven el Histórico que pidió el cliente (consumo, recepciones,
          // compras externas, por conductor, por vehículo -- ver
          // HistoricoCliente.tsx), Urea (migración 0092, mismas tablas,
          // pestaña propia -- decisión de Kenif 2026-09-10), y Auditoría /
          // Bitácora, que ANTES eran botones dentro de "Tanques" que abrían
          // un panel flotante o un modal -- pasaron a sub-pestañas propias
          // para que "Tanques" deje de cargar con acciones que no son de
          // ABM (2026-09-16). activeTab codifica la sub-pestaña como
          // "combustible:<nombre>" -- CombustiblePanel la lee vía la prop
          // pestanaInicial (ver App.tsx). isActive compara por prefijo para
          // que el resaltado del ítem padre siga encendido con cualquiera
          // de sus sub-pestañas.
          const esCombustible = tab.id === "combustible";
          const esFlota = tab.id === "flota";
          // El conductor de ruta no sabe de "módulos": ve sus pantallas (Mi viaje, Compra en
          // ruta, Tanquetas) sueltas, sin el encabezado "Combustible" ni el submenú.
          if (esCombustible && esPerfilConTanquetas(usuario?.rol)) {
            return (
              <Fragment key={tab.id}>
                {submenusVisibles.map(({ tab: destino, label, Icono }) => {
                  const activo = activeTab === destino;
                  // "Tanques" es lo que el conductor carga desde su tanqueta: para él es "Tanquetas".
                  // Si además se le dio a mano la pantalla de tanquetas de la oficina, esa conserva
                  // otro nombre para que no haya dos botones iguales.
                  const tieneSuTanqueta = submenusVisibles.some((i) => i.tab === "combustible");
                  const etiqueta =
                    destino === "combustible"
                      ? "Tanquetas"
                      : destino === "combustible:tanquetas" && tieneSuTanqueta
                        ? "Todas las tanquetas"
                        : label;
                  return (
                    <button
                      key={destino}
                      onClick={() => setActiveTab(destino)}
                      aria-current={activo ? "page" : undefined}
                      className={`group w-full text-left px-6 py-3 flex items-center gap-3 text-sm transition-all relative ${
                        activo
                          ? "bg-[#BADC1E] text-[#0A1014] hover:bg-[#BADC1E] font-semibold"
                          : "text-slate-500 hover:bg-[#BADC1E] hover:text-[#0A1014] font-medium"
                      }`}
                    >
                      {activo && (
                        <div className="absolute left-0 top-0 bottom-0 w-1.5 z-2 bg-[#BADC1E]" />
                      )}
                      <Icono
                        size={18}
                        strokeWidth={2}
                        className={`shrink-0 ${activo ? "text-[#0A1014]" : "text-slate-400 group-hover:text-[#0A1014]"}`}
                      />
                      <span className="tracking-tight">{etiqueta}</span>
                    </button>
                  );
                })}
              </Fragment>
            );
          }
          // Si todo lo suyo de Combustible ya vive en Gestión de operaciones, el grupo quedaría vacío: no se dibuja.
          if (esCombustible && submenusVisibles.length === 0) return null;
          const ecosistema = ecosistemaDeModulo(tab.id);
          const tieneSubmenu = esCombustible || esFlota || ecosistema !== undefined;
          const isActive = esCombustible
            ? activeTab === "combustible" || activeTab.startsWith("combustible:")
            : esFlota
              ? activeTab === "flota" || activeTab.startsWith("flota:")
              : ecosistema
                ? ecosistemaDeLaPestana(activeTab)?.id === ecosistema.id
                : activeTab === tab.id;
          const desplegado = esCombustible
            ? combustibleDesplegado
            : ecosistema
              ? !!ecosistemasDesplegados[ecosistema.id]
              : flotaDesplegada;
          const alternarDespliegue = () =>
            esCombustible
              ? setCombustibleDesplegado((v) => !v)
              : ecosistema
                ? alternarEcosistema(ecosistema.id)
                : setFlotaDesplegada((v) => !v);
          return (
            <Fragment key={tab.id}>
              <div>
                <button
                  onClick={() => {
                    // La entrada de un ecosistema solo despliega su submenú; se entra por él.
                    if (ecosistema) {
                      alternarEcosistema(ecosistema.id);
                      return;
                    }
                    if (esCombustible) setCombustibleDesplegado(true);
                    // Con «Tanques» ya en Gestión de operaciones, «Combustible» solo despliega lo que queda.
                    if (esCombustible && pestaniaTrasladada("combustible", usuario)) return;
                    if (esFlota) setFlotaDesplegada(true);
                    if (tab.id === "checklists") marcarJornadaDeRutaVista(usuario?.rol);
                    setActiveTab(
                      esCombustible && usuario?.rol === "encargado_urea"
                        ? "combustible:urea"
                        : esCombustible
                          ? "combustible"
                          : esFlota
                            ? destinoDeFlota(usuario)
                            : tab.id
                    );
                  }}
                  className={`group w-full text-left px-6 py-3 flex items-center gap-3 text-sm transition-all relative ${
                    isActive
                      ? "bg-[#BADC1E] text-[#0A1014] hover:bg-[#BADC1E] font-semibold"
                      : "text-slate-500  hover:bg-[#BADC1E] font-medium"
                  }`}
                >
                  {isActive && (
                    <div className="absolute left-0 top-0 bottom-0 w-1.5 z-2 bg-[#BADC1E]" />
                  )}

                  <tab.icono
                    size={18}
                    strokeWidth={2}
                    className={`shrink-0 ${isActive ? "text-[#0A1014]" : "text-slate-400 group-hover:text-[#0A1014]"}`}
                  />
                  <span className="tracking-tight flex-1">
                    {etiquetaDeEntrada(tab.id, tab.label, usuario?.rol)}
                  </span>
                  {ecosistema?.novedad &&
                    novedadVigente(undefined, undefined, ecosistema.novedad) && (
                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-[#BADC1E] text-[#0A1014] group-hover:bg-[#0A1014] group-hover:text-[#BADC1E]">
                        Nuevo
                      </span>
                    )}
                  {tab.id === "checklists" && jornadaDeRutaEsNueva(usuario?.rol) && (
                    <span
                      className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full ${
                        isActive
                          ? "bg-[#0A1014] text-[#BADC1E]"
                          : "bg-[#BADC1E] text-[#0A1014] group-hover:bg-[#0A1014] group-hover:text-[#BADC1E]"
                      }`}
                    >
                      Nuevo
                    </span>
                  )}
                  {tieneSubmenu && (
                    <span
                      role="button"
                      aria-label={desplegado ? "Cerrar submenú" : "Abrir submenú"}
                      onClick={(e) => {
                        e.stopPropagation();
                        alternarDespliegue();
                      }}
                      className={`p-1 rounded transition-transform ${desplegado ? "rotate-180" : ""}`}
                    >
                      <ChevronDown
                        size={16}
                        className={
                          isActive ? "text-[#0A1014]" : "text-slate-400 group-hover:text-[#0A1014]"
                        }
                      />
                    </span>
                  )}
                </button>
                {tieneSubmenu && (
                  <SubmenuDesplegable
                    items={
                      esCombustible
                        ? submenusVisibles
                        : ecosistema
                          ? ecosistema.submenu.map((s) => ({
                              tab: s.tab,
                              label: s.label,
                              Icono: iconoDe(s.icono),
                            }))
                          : submenusFlota
                    }
                    desplegado={desplegado}
                    activeTab={activeTab}
                    setActiveTab={(destino) => {
                      if (ecosistema?.novedad)
                        marcarNovedadVista(undefined, undefined, ecosistema.novedad);
                      setActiveTab(destino);
                    }}
                  />
                )}
              </div>
              {tab.id === "dashboard" && botonBandeja}
            </Fragment>
          );
        })}

        {/* «Mi viaje» vive dentro de Combustible; sin ese módulo va suelto (ver miViajeVaEnFlota). */}
        {miViajeVaEnFlota(usuario) && (
          <button
            onClick={() => setActiveTab("flota:mi_viaje")}
            aria-current={activeTab === "flota:mi_viaje" ? "page" : undefined}
            className={`group w-full text-left px-6 py-3 flex items-center gap-3 text-sm transition-all relative ${
              activeTab === "flota:mi_viaje"
                ? "bg-[#BADC1E] text-[#0A1014] font-semibold"
                : "text-slate-500 hover:bg-[#BADC1E] hover:text-[#0A1014] font-medium"
            }`}
          >
            {activeTab === "flota:mi_viaje" && (
              <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#BADC1E]" />
            )}
            <Navigation
              size={18}
              strokeWidth={2}
              className={`shrink-0 ${activeTab === "flota:mi_viaje" ? "text-[#0A1014]" : "text-slate-400 group-hover:text-[#0A1014]"}`}
            />
            <span className="tracking-tight">Mi viaje</span>
          </button>
        )}

        <div className="my-2 mx-6 h-px bg-slate-100" />

        {/* Solo para el admin del tenant: acá se decide quién entra al
            sistema y con qué. El backend lo exige igual
            (requireRole("admin")), esto es para no mostrar una puerta que va
            a estar cerrada. */}
        {usuario?.rol === "admin" && (
          <button
            onClick={() => setActiveTab("administracion")}
            className={`w-full text-left px-6 py-3 flex items-center gap-3 text-sm transition-all relative ${
              activeTab === "administracion"
                ? "bg-[#BADC1E] text-[#0A1014] font-semibold"
                : "text-slate-500 hover:bg-[#BADC1E] hover:text-[#0A1014] font-medium"
            }`}
          >
            {activeTab === "administracion" && (
              <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#BADC1E]" />
            )}
            <span
              className={`${activeTab === "administracion" ? "text-[#0A1014]" : "text-slate-400"}`}
            >
              <ShieldCheck size={20} strokeWidth={2} />
            </span>
            <span className="tracking-tight">Administración</span>
          </button>
        )}

        {puedeVerFacturacion && (
          <button
            onClick={() => setActiveTab("facturacion")}
            className={`w-full text-left px-6 py-3 flex items-center gap-3 text-sm transition-all relative ${
              activeTab === "facturacion"
                ? "bg-[#BADC1E] text-[#0A1014] font-semibold"
                : "text-slate-500 hover:bg-[#BADC1E] hover:text-[#0A1014] font-medium"
            }`}
          >
            {activeTab === "facturacion" && (
              <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#BADC1E]" />
            )}
            <span
              className={`${activeTab === "facturacion" ? "text-[#0A1014]" : "text-slate-400"}`}
            >
              <Receipt size={20} strokeWidth={2} />
            </span>
            <span className="tracking-tight">Facturación</span>
          </button>
        )}
      </nav>
    </aside>
  );
}
