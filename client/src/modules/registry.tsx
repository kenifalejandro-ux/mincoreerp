// client/src/modules/registry.tsx
//
// Fuente única del cliente para "qué módulos existen" — ver
// docs/adr/0002-contrato-de-modulo.md. Antes de este archivo, Sidebar.tsx
// y App.tsx tenían cada uno su propia lista hardcodeada, y quedaron
// desincronizadas: Equipos/Checklists/IPERC tenían backend completo pero
// nunca se agregaron acá, así que eran invisibles para cualquier usuario.
//
// `id` DEBE coincidir con un id de src/modules/registry.ts (backend) — o
// sea, con un valor del enum modulo_erp. No se comparte el archivo entre
// server y cliente (son dos builds de Vite/tsx separados); mantener este
// archivo sin ninguna lógica, solo datos + import perezoso, es lo que
// hace barato ese único punto de duplicación.
//
// El componente se carga con React.lazy (code-splitting): el chunk de un
// módulo solo viaja al navegador si ese usuario realmente lo tiene
// habilitado y lo abre — ver App.tsx (<Suspense>).
import {
  Building2,
  ClipboardCheck,
  FileText,
  Fingerprint,
  Fuel,
  Hammer,
  LayoutDashboard,
  Route,
  ShieldAlert,
  Tractor,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { lazy, type LazyExoticComponent, type ComponentType } from "react";

// Qué escrituras de cada módulo participan de la cola offline se declara en
// ./offlineRegistry.ts, no acá: este archivo es .tsx (React.lazy) y tanto el
// motor de client/src/offline/ como el test que compara ambos registries
// corren donde no hay JSX. Ver el comentario de ese archivo.

export interface ModuloCliente {
  id: string;
  label: string;
  // De trazo (lucide), no emoji: coherente con el resto de la app y con
  // Administración/Facturación, que ya vivían hardcodeadas en Sidebar.tsx
  // con íconos de este mismo tipo.
  icono: LucideIcon;
  componente: LazyExoticComponent<ComponentType>;
}

export const MODULOS_CLIENTE: ModuloCliente[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icono: LayoutDashboard,
    componente: lazy(() => import("../components/dashboard/Dashboard")),
  },
  {
    id: "repuestos",
    // Se muestra como «Almacén»; el id interno sigue siendo `repuestos` (cambiarlo exige migración).
    label: "Almacén",
    icono: Wrench,
    componente: lazy(() => import("../components/repuestos/RepuestosTable")),
  },
  {
    id: "combustible",
    label: "Combustible",
    icono: Fuel,
    componente: lazy(() => import("../components/combustible/CombustiblePanel")),
  },
  {
    id: "documentos",
    label: "Documentos",
    icono: FileText,
    componente: lazy(() => import("../components/documentos/DocumentosTable")),
  },
  {
    // Gestión operacional de flota (era `equipos`, ver migración 0165). Hoy
    // abre Registro de unidades y Viajes (ver FlotaPanel).
    id: "flota",
    label: "Gestión operacional de flota",
    icono: Tractor,
    componente: lazy(() => import("../components/flota/FlotaPanel")),
  },
  {
    id: "checklists",
    label: "Checklists",
    icono: ClipboardCheck,
    // El conductor de mina y el líder de mina entran por «Mi jornada»; el resto, por la pantalla de Checklists.
    componente: lazy(() => import("../components/jornada/ChecklistsEntrada")),
  },
  {
    id: "iperc",
    label: "IPERC",
    icono: ShieldAlert,
    // El conductor y el líder de mina entran a su llenado (#771); el resto, a la pantalla de IPERC de escritorio.
    componente: lazy(() => import("../components/iperc/IpercEntrada")),
  },
  {
    id: "ordenes_trabajo",
    label: "Órdenes de Trabajo",
    icono: Hammer,
    componente: lazy(() => import("../components/ordenes_trabajo/OrdenesTrabajoView")),
  },
  {
    // Ecosistema «Gestión de proveedores»: un espacio aparte con su propio menú. App.tsx lo dibuja
    // FUERA del Layout del ERP (ver EcosistemaProveedores).
    id: "proveedores",
    label: "Gestión de proveedores",
    icono: Building2,
    componente: lazy(() => import("../components/proveedores/EcosistemaProveedores")),
  },
  {
    // Ecosistema «Gestión de mantenimiento»: módulo propio y autónomo, con su propio menú. App.tsx lo dibuja
    // FUERA del Layout del ERP (ver EcosistemaMantenimiento).
    id: "mantenimiento",
    label: "Gestión de mantenimiento",
    icono: Wrench,
    componente: lazy(() => import("../components/mantenimiento/EcosistemaMantenimiento")),
  },
  {
    // Ecosistema «Gestión de operaciones». Es la excepción a la regla del `id`: no existe como módulo en el
    // servidor (no se contrata ni se asigna), solo reúne pantallas de Flota, Viajes y Combustible. Quién lo ve:
    // components/operaciones/operacionesAcceso.ts.
    id: "operaciones",
    label: "Gestión de operaciones",
    icono: Route,
    componente: lazy(() => import("../components/operaciones/EcosistemaOperaciones")),
  },
  {
    id: "firmas",
    label: "Firmas digitales",
    icono: Fingerprint,
    componente: lazy(() => import("../components/firmas/FirmasView")),
  },
];

/** Módulos que existen en el servidor pero todavía no tienen pantalla propia
 *  en el menú: solo les falta el nombre para mostrarlos en Configuración y en
 *  los avisos. Sin esto aparecerían con su id ("viajes"). */
export const ETIQUETAS_SIN_PANTALLA: Record<string, string> = {
  viajes: "Viajes",
  fatiga: "Fatiga y somnolencia",
};
