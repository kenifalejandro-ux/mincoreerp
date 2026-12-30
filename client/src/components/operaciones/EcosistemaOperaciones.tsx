// client/src/components/operaciones/EcosistemaOperaciones.tsx
//
// El ecosistema «Gestión de operaciones»: un espacio aparte dentro del ERP, con su propia cabecera y su propio
// menú, igual que los demás. Va FUERA del Layout del ERP (ver App.tsx).
//
// Por ahora es la base: solo el Centro. Las pantallas de Flota, Viajes y Combustible se suman una por una y hasta
// entonces siguen en el menú del ERP.
import { LayoutGrid, LogOut, Menu, Route, X } from "lucide-react";
import { useEffect, useState } from "react";

import { PREFIJO_DE_RUTA, TITULO_DEL_CENTRO } from "./rutaOperaciones";
import { useAuth } from "../../context/AuthContext";
import { useBarraLima } from "../comunes/useBarraLima";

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

  // Al abrir, la dirección queda bien escrita y al salir se devuelve el título del ERP.
  useEffect(() => {
    const tituloDelErp = document.title;
    const actual = window.location.pathname;
    if (actual !== PREFIJO_DE_RUTA) {
      // Una dirección de más adentro que no existe se corrige sin sumar un paso al historial.
      if (actual.startsWith(`${PREFIJO_DE_RUTA}/`)) {
        window.history.replaceState(null, "", PREFIJO_DE_RUTA);
      } else {
        window.history.pushState(null, "", PREFIJO_DE_RUTA);
      }
    }
    document.title = TITULO_DEL_CENTRO;
    return () => {
      document.title = tituloDelErp;
    };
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
          <button
            onClick={() => setMenuAbierto(false)}
            aria-current="page"
            className="w-full text-left px-6 py-3 flex items-center gap-3 text-sm bg-[#BADC1E] text-[#0A1014] font-semibold"
          >
            <LayoutGrid size={18} strokeWidth={2} className="shrink-0" />
            <span className="tracking-tight flex-1">Centro de operaciones</span>
          </button>
        </nav>
      </aside>

      <main className="pt-16 lg:pl-64">
        <div className="p-4 sm:p-6 lg:p-8 max-w-[1500px]">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
            Operaciones
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Centro de operaciones</h1>
          <section className="mt-6 rounded-xl bg-white border border-slate-200 p-8 text-center">
            <span className="mx-auto w-14 h-14 rounded-xl bg-[#BADC1E]/20 text-[#4d7c0f] grid place-items-center">
              <Route size={26} />
            </span>
            <p className="mt-4 text-sm text-slate-600">
              Aquí se irán sumando las pantallas de Operaciones. Mientras tanto siguen en el menú
              del ERP.
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
