// client/src/components/operaciones/EcosistemaOperaciones.tsx
//
// El ecosistema «Gestión de operaciones»: un espacio aparte dentro del ERP, con su propia cabecera y su propio
// menú, igual que los demás. Va FUERA del Layout del ERP (ver App.tsx).
//
// Las pantallas de Flota, Viajes y Combustible se suman una por una y hasta entonces siguen en el menú del ERP.
// Se reutilizan tal cual: aquí solo cambian el encabezado y el menú.
import {
  History,
  LayoutGrid,
  LogOut,
  Menu,
  Route,
  ScrollText,
  SearchCheck,
  Tag,
  X,
  type LucideIcon,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";

import Encabezado from "./Encabezado";
import { puedeAbrirSeccion } from "./operacionesAcceso";
import {
  leerSeccion,
  PREFIJO_DE_RUTA,
  rutaDe,
  tituloDeRuta,
  type SeccionDeRuta,
} from "./rutaOperaciones";
import { useAuth } from "../../context/AuthContext";
import { useBarraLima } from "../comunes/useBarraLima";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";
import HistoricoCliente from "../HistoricoCliente";

// Precios, Auditoría y Bitácora viven dentro del panel de Combustible, que es pesado: se descarga al abrirlas.
const CombustiblePanel = lazy(() => import("../combustible/CombustiblePanel"));

/** El menú, agrupado como en la maqueta. `novedad` enciende la etiqueta «Nuevo» de lo recién trasladado. */
const MENU: {
  grupo?: string;
  entradas: { seccion: SeccionDeRuta; label: string; Icono: LucideIcon; novedad?: string }[];
}[] = [
  { entradas: [{ seccion: "centro", label: "Centro de operaciones", Icono: LayoutGrid }] },
  {
    grupo: "Combustible",
    entradas: [
      { seccion: "precios", label: "Precios", Icono: Tag, novedad: "operaciones-precios-2026-12" },
      {
        seccion: "historico",
        label: "Histórico",
        Icono: History,
        novedad: "operaciones-historico-2026-12",
      },
      {
        seccion: "auditoria",
        label: "Auditoría",
        Icono: SearchCheck,
        novedad: "operaciones-auditoria-2026-12",
      },
      {
        seccion: "bitacora",
        label: "Bitácora",
        Icono: ScrollText,
        novedad: "operaciones-bitacora-2026-12",
      },
    ],
  },
];

/** Las pantallas que viven dentro del panel de Combustible, con el encabezado que ponemos aquí. */
const DEL_PANEL = {
  auditoria: {
    titulo: "Auditoría del período",
    detalle: "Qué controles estuvieron flojos mientras salía combustible, y quién revisa a quién.",
  },
  bitacora: {
    titulo: "Bitácora del módulo",
    detalle: "Quién cambió qué, y cuándo. Los cambios que reducen la vigilancia van marcados.",
  },
} as const;

/** Los perfiles que entran aquí (ver operacionesAcceso.ts). */
const NOMBRE_DEL_PERFIL: Record<string, string> = {
  admin: "Administrador",
  operador: "Operador",
  lectura: "Lectura",
};

function inicialesDe(nombre: string | undefined): string {
  const partes = (nombre ?? "").trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[1][0]).toUpperCase();
}

export default function EcosistemaOperaciones({ onSalir }: { onSalir?: () => void }) {
  const { usuario, logout } = useAuth();
  const [menuAbierto, setMenuAbierto] = useState(false);
  useBarraLima();
  const [seccion, setSeccion] = useState<SeccionDeRuta>(
    () => leerSeccion(window.location.pathname) ?? "centro"
  );
  // Una dirección guardada de algo que ya no puede ver cae en el Centro.
  const visible = puedeAbrirSeccion(usuario, seccion) ? seccion : "centro";

  // Al abrir, la dirección queda bien escrita y al salir se devuelve el título del ERP.
  useEffect(() => {
    const tituloDelErp = document.title;
    const ruta = rutaDe(visible);
    const actual = window.location.pathname;
    if (actual !== ruta) {
      // Una dirección de más adentro que no existe se corrige sin sumar un paso al historial.
      if (actual === PREFIJO_DE_RUTA || actual.startsWith(`${PREFIJO_DE_RUTA}/`)) {
        window.history.replaceState(null, "", ruta);
      } else {
        window.history.pushState(null, "", ruta);
      }
    }
    return () => {
      document.title = tituloDelErp;
    };
    // Solo al montar: de ahí en adelante la mueven el menú y el botón «atrás».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.title = tituloDeRuta(visible);
  }, [visible]);

  // «Atrás» y «adelante» dentro del ecosistema. Si la dirección ya no es del ecosistema, lo atiende App.
  useEffect(() => {
    const alVolver = () => {
      const destino = leerSeccion(window.location.pathname);
      if (!destino) return;
      setSeccion(destino);
      setMenuAbierto(false);
    };
    window.addEventListener("popstate", alVolver);
    return () => window.removeEventListener("popstate", alVolver);
  }, []);

  const mostrar = useCallback((destino: SeccionDeRuta) => {
    setSeccion(destino);
    setMenuAbierto(false);
    if (window.location.pathname !== rutaDe(destino)) {
      window.history.pushState(null, "", rutaDe(destino));
    }
  }, []);

  return (
    <div className="min-h-screen bg-[#f4f6f9] text-slate-700 font-sans">
      <header className="fixed inset-x-0 top-0 z-40 h-16 bg-white border-b border-slate-200 flex items-center gap-3 px-4 sm:px-6">
        <button
          onClick={() => setMenuAbierto(true)}
          aria-label="Abrir el menú"
          className="lg:hidden p-2 -ml-2 rounded-md text-slate-600 hover:bg-slate-100"
        >
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-3 lg:w-56 shrink-0">
          <span className="w-9 h-9 rounded-lg bg-[#0A1014] grid place-items-center">
            <img src="/logos/mincore-logo-512-sin-fondo.png" alt="MinCore" className="w-7 h-7" />
          </span>
          <span className="hidden sm:block font-semibold tracking-wide text-slate-900">
            MINCORE{" "}
            <span className="text-[9px] font-extrabold tracking-[0.16em] text-[#4d7c0f]">ERP</span>
          </span>
        </div>
        <div className="hidden md:flex flex-col leading-tight pl-5 border-l border-slate-200">
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Gestión empresarial
          </span>
          <b className="text-sm text-slate-900">Operaciones</b>
        </div>

        <div className="ml-auto flex items-center gap-3">
          <div className="flex items-center gap-2" title={usuario?.nombre}>
            <span className="w-8 h-8 rounded-full bg-[#BADC1E]/30 text-[#3f6212] grid place-items-center text-xs font-bold">
              {inicialesDe(usuario?.nombre)}
            </span>
            <span className="hidden md:block leading-tight">
              <b className="block text-sm font-medium text-slate-800">{usuario?.nombre}</b>
              <small className="text-[11px] text-slate-500">
                {NOMBRE_DEL_PERFIL[usuario?.rol ?? ""] ?? ""}
              </small>
            </span>
          </div>
          <button
            onClick={() => logout()}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {menuAbierto && (
        <button
          aria-label="Cerrar el menú"
          onClick={() => setMenuAbierto(false)}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        />
      )}

      <aside
        aria-label="Menú de Gestión de operaciones"
        className={`fixed top-16 bottom-0 left-0 z-50 w-64 overflow-y-auto bg-[#192526] border-l-[3px] border-[#BADC1E] flex flex-col transition-transform duration-300 lg:translate-x-0 ${
          menuAbierto ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="p-4 border-b border-white/10">
          <div className="flex items-center justify-between">
            {onSalir ? (
              <button
                onClick={onSalir}
                className="flex items-center gap-2 text-xs text-slate-400 hover:text-[#BADC1E]"
              >
                <span aria-hidden>←</span> Volver al ERP
              </button>
            ) : (
              <span />
            )}
            <button
              onClick={() => setMenuAbierto(false)}
              aria-label="Cerrar el menú"
              className="lg:hidden text-slate-400 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex items-center gap-3 mt-4 rounded-xl bg-black/25 border border-white/10 p-3">
            <span className="w-9 h-9 rounded-lg bg-[#BADC1E]/15 text-[#BADC1E] grid place-items-center">
              <Route size={18} />
            </span>
            <div>
              <small className="block text-[9px] font-bold tracking-[0.14em] text-slate-400">
                ECOSISTEMA
              </small>
              <b className="text-sm text-slate-50">Gestión de operaciones</b>
            </div>
          </div>
        </div>

        <nav className="flex-1 py-3 flex flex-col gap-0.5">
          {MENU.map(({ grupo, entradas }) => {
            const suyas = entradas.filter((e) => puedeAbrirSeccion(usuario, e.seccion));
            if (suyas.length === 0) return null;
            return (
              <div key={grupo ?? "inicio"} className="mb-2">
                {grupo && (
                  <p className="px-6 pt-3 pb-1.5 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    {grupo}
                  </p>
                )}
                {suyas.map(({ seccion: destino, label, Icono, novedad }) => {
                  const activo = visible === destino;
                  return (
                    <button
                      key={destino}
                      onClick={() => {
                        if (novedad) marcarNovedadVista(undefined, undefined, novedad);
                        mostrar(destino);
                      }}
                      aria-current={activo ? "page" : undefined}
                      className={`group w-full text-left px-6 py-3 flex items-center gap-3 text-sm transition-all ${
                        activo
                          ? "bg-[#BADC1E] text-[#0A1014] font-semibold"
                          : "text-slate-400 hover:bg-[#BADC1E] hover:text-[#0A1014] font-medium"
                      }`}
                    >
                      <Icono
                        size={18}
                        strokeWidth={2}
                        className={`shrink-0 ${
                          activo ? "text-[#0A1014]" : "text-slate-500 group-hover:text-[#0A1014]"
                        }`}
                      />
                      <span className="tracking-tight flex-1">{label}</span>
                      {novedad && novedadVigente(undefined, undefined, novedad) && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            activo ? "bg-[#0A1014] text-[#BADC1E]" : "bg-[#BADC1E] text-[#0A1014]"
                          }`}
                        >
                          Nuevo
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </aside>

      <main className="pt-16 lg:pl-64">
        <div className="p-4 sm:p-6 lg:p-8 max-w-[1500px]">
          {visible === "centro" && (
            <>
              <Encabezado ruta="Operaciones" titulo="Centro de operaciones" />
              <section className="mt-6 rounded-xl bg-white border border-slate-200 p-8 text-center">
                <span className="mx-auto w-14 h-14 rounded-xl bg-[#BADC1E]/20 text-[#4d7c0f] grid place-items-center">
                  <Route size={26} />
                </span>
                <p className="mt-4 text-sm text-slate-600">
                  Aquí se irán sumando las pantallas de Operaciones. Las que todavía no estén siguen
                  en el menú del ERP.
                </p>
              </section>
            </>
          )}
          {visible === "historico" && (
            <>
              <Encabezado
                ruta="Operaciones / Combustible"
                titulo="Histórico"
                detalle="Lo despachado, recibido y comprado, por período."
              />
              {/* Las filas de la tabla no tienen color de línea propio: en el ERP oscuro salen claras y aquí,
                  sobre blanco, saldrían casi negras. */}
              <div className="mt-6 [&_tr]:border-slate-200">
                <HistoricoCliente />
              </div>
            </>
          )}
          {/* Precios pone su propio encabezado: el botón «Nuevo precio» es suyo. */}
          {visible === "precios" && (
            <Suspense fallback={<p className="text-sm text-slate-500">Cargando…</p>}>
              <CombustiblePanel pestanaInicial="precios" sinEncabezado />
            </Suspense>
          )}
          {(visible === "auditoria" || visible === "bitacora") && (
            <>
              <Encabezado ruta="Operaciones / Combustible" {...DEL_PANEL[visible]} />
              <div className="mt-6 [&_.border-b]:border-slate-200">
                <Suspense fallback={<p className="text-sm text-slate-500">Cargando…</p>}>
                  <CombustiblePanel pestanaInicial={visible} sinEncabezado />
                </Suspense>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
