// client/src/components/combustible/tanquetasAcceso.ts
//
// Quién ve la pestaña «Tanquetas» (migración 0229). Es el espejo en el cliente de
// GET /combustible/tanquetas/habilitada: el servidor es el que manda y el 403 sigue siendo la barrera real;
// esto solo evita dibujar lo que daría 403.
//
// Los conductores de ruta, de mina y los operarios tienen su interruptor propio, que la empresa enciende o
// apaga en su configuración. El valor se pide una vez por sesión y lo comparten el menú, la pantalla y la
// pestaña inicial, así que los tres se actualizan a la vez cuando llega la respuesta.

import { useEffect, useSyncExternalStore } from "react";

import { apiFetch } from "../../services/apiClient";

/** Los perfiles que pueden tener tanquetas. El admin y la oficina usan las pantallas de siempre. */
export const ROLES_CON_TANQUETAS = ["conductor_ruta", "conductor_mina", "operario"] as const;

export function esPerfilConTanquetas(rol: string | undefined | null): boolean {
  return (ROLES_CON_TANQUETAS as readonly string[]).includes(rol ?? "");
}

/** El conductor de mina y el operario no tienen grifo ni compras: solo cargan desde su tanqueta. */
export function esPerfilSoloTanqueta(rol: string | undefined | null): boolean {
  return rol === "conductor_mina" || rol === "operario";
}

// ── Valor por sesión ────────────────────────────────────────────────────────────

/** Por usuario: null mientras se pide, true o false cuando llegó la respuesta. */
const valores = new Map<string, boolean>();
const pidiendo = new Set<string>();
const oyentes = new Set<() => void>();

function avisar() {
  oyentes.forEach((o) => o());
}

function suscribir(cb: () => void) {
  oyentes.add(cb);
  return () => {
    oyentes.delete(cb);
  };
}

/** Lectura síncrona: ¿la pestaña es de este usuario? Antes de llegar la respuesta, false. */
export function tanquetasHabilitadasPara(usuarioId: string | undefined | null): boolean {
  if (!usuarioId) return false;
  return valores.get(usuarioId) === true;
}

/** Quita el valor guardado. Al cerrar la sesión, o para volver a leerlo tras un cambio. */
export function olvidarTanquetas() {
  valores.clear();
  pidiendo.clear();
  avisar();
}

async function pedir(usuarioId: string) {
  if (pidiendo.has(usuarioId) || valores.has(usuarioId)) return;
  pidiendo.add(usuarioId);
  try {
    const res = await apiFetch("/api/erp/combustible/tanquetas/habilitada");
    const cuerpo = res.ok ? await res.json() : { habilitada: false };
    valores.set(usuarioId, cuerpo.habilitada === true);
  } catch {
    // Sin señal o con error: se queda sin la pestaña. Se vuelve a pedir al recargar.
    valores.set(usuarioId, false);
  } finally {
    pidiendo.delete(usuarioId);
    avisar();
  }
}

/** Úsese en el menú, en la pantalla y en la app: pide el valor una vez y se actualiza solo al llegar. */
export function useTanquetasHabilitadas(usuario: { id?: string; rol: string } | null | undefined) {
  const usuarioId = usuario?.id && esPerfilConTanquetas(usuario.rol) ? usuario.id : null;

  useEffect(() => {
    if (usuarioId) pedir(usuarioId);
  }, [usuarioId]);

  useSyncExternalStore(suscribir, () => (usuarioId ? valores.get(usuarioId) : undefined));

  return usuarioId ? tanquetasHabilitadasPara(usuarioId) : false;
}
