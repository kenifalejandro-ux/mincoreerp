// client/src/main.tsx

// PRIMER import a propósito: Sentry.init() tiene que correr antes de que
// React monte, o los errores que ocurren durante el arranque no se capturan.
// Mismo criterio que server.ts en el backend.
import "./config/sentry";
// Antes que la app: sin https (celular por la red local) falta `crypto.randomUUID` y no se puede registrar.
import "./config/uuidSinHttps";

import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";

import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { puedeVerControlTv } from "./components/flota/flotaAcceso";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { iniciarSincronizacionOffline } from "./offline/offlineSync";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import PlatformApp from "./platform/PlatformApp";

// Importaciones globales (mantén solo las que realmente uses)
import "./styles/globals.css"; // estilos globales
import "./styles/index.css"; // si lo necesitas
import "./styles/tema-oscuro.css"; // paleta oscura del ERP (ver el archivo)
import "./styles/dialogos-claros.css"; // ventanas en claro dentro de Operaciones
import "./styles/responsive.css"; // adaptación a pantalla común a todo el ERP

// El Control TV (pantalla de la gerencia) se carga aparte: el ERP de todos los días no la baja.
// eslint-disable-next-line react-refresh/only-export-components
const ControlViajesTv = lazy(() => import("./pages/ControlViajesTv"));

// Opcional: si vas a usar íconos (Lucide, Heroicons, etc.)
// import './lib/icons';

// Registra el Service Worker generado por vite-plugin-pwa (app shell +
// catálogos de Checklists — ver vite.config.js). No-op en `vite dev`, porque
// devOptions no está habilitado ahí: solo hace algo real contra el build de
// `vite build`/`vite preview` o producción.
registerSW({ immediate: true });

// Arranca el monitoreo de conexión y drena la cola de escrituras pendientes
// al recuperar la señal. Fuera de React a propósito: la cola tiene que
// sincronizar aunque el operario esté parado en una pantalla que no sea la
// del módulo que encoló, y no depende de ningún componente montado. A
// diferencia del SW, esto SÍ funciona en `vite dev`.
iniciarSincronizacionOffline();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error('Root element not found. Make sure <div id="root"></div> exists in index.html');
}

// No hay router instalado a propósito (ver ResetPasswordPage.tsx) — un
// chequeo manual del pathname alcanza para las pocas rutas "especiales"
// que no son parte del ERP normal de un tenant. Estas páginas quedan
// FUERA de <AuthProvider>: no dependen de (ni deben tocar) la sesión de
// ningún tenant.
//
// Es un COMPONENTE (<RutaActual />) y no una función invocada como
// `{renderizarApp()}`, y la diferencia no es de estilo: invocarla dejaría
// su código corriendo al construir el árbol de elementos, o sea ANTES de
// que el ErrorBoundary renderice, y un error acá se escaparía del boundary
// dejando la pantalla en blanco igual que sin boundary. Como componente,
// React la ejecuta dentro del subárbol protegido. Comprobado con un error
// inyectado a propósito: con la invocación directa el fallback NO aparecía.
//
// El disable es porque main.tsx es el punto de entrada, no un módulo que
// Fast Refresh vaya a recargar en caliente: mover este componente a otro
// archivo solo para callar la regla separaría el ruteo de donde se usa sin
// ganar nada. Mismo criterio que el disable de AuthContext.tsx.
// eslint-disable-next-line react-refresh/only-export-components
function RutaActual() {
  if (window.location.pathname === "/reset-password") {
    return <ResetPasswordPage />;
  }

  if (window.location.pathname === "/plataforma") {
    return <PlatformApp />;
  }

  if (window.location.pathname === "/control-tv") {
    return (
      <AuthProvider>
        <ControlTvRuta />
      </AuthProvider>
    );
  }

  return (
    <AuthProvider>
      <App />
    </AuthProvider>
  );
}

// /control-tv: pantalla propia, fuera del menú del ERP, pero con la sesión del tenant. Sin sesión
// muestra el inicio de sesión de siempre y, al entrar, la pantalla; sin el permiso «Control TV»,
// un aviso.
// eslint-disable-next-line react-refresh/only-export-components
function ControlTvRuta() {
  const { usuario, cargando } = useAuth();
  if (cargando) return null;
  if (!usuario) return <App />;
  if (!puedeVerControlTv(usuario)) {
    return (
      <p className="p-8 text-center text-slate-300">
        Tu perfil no tiene acceso al Control TV.{" "}
        <a href="/" className="underline">
          Volver
        </a>
      </p>
    );
  }
  return (
    <Suspense fallback={null}>
      <ControlViajesTv />
    </Suspense>
  );
}

// El ErrorBoundary envuelve a las TRES rutas, no solo al ERP: un error de
// render en /reset-password o en el panel de plataforma deja la misma
// pantalla en blanco que uno en el ERP.
createRoot(rootElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RutaActual />
    </ErrorBoundary>
  </React.StrictMode>
);
