// client/src/components/mantenimiento/RepuestosDeLaOrden.tsx
//
// La sección «Repuestos» del panel de una orden (E5-11): lo que se usó, con su cantidad, su precio y qué pasó con el
// stock, el costo de la orden y, mientras la orden está abierta, agregar y quitar. Sin Almacén se anota escrito y la
// orden cierra igual. Se lee y se guarda con señal.
import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import AgregarRepuesto from "./AgregarRepuesto";
import { quitarRepuestoDeOrden, repuestosDeOrden } from "./mantenimientoApi";
import {
  costoDeLaOrden,
  ESTADO_DE_LINEA,
  marcarRepuestosVisto,
  repuestosEsNuevo,
  sePuedeQuitar,
  soles,
  subtotalDe,
  textoDelCosto,
  type RepuestosDeLaOrden as Datos,
} from "./repuestosDeOrden";

const caja = "rounded-xl border border-slate-200 bg-white shadow-sm";

export default function RepuestosDeLaOrden({
  ordenId,
  abierta,
  puedeEscribir,
  version,
  aviso,
  onRelerOrden,
  onLineas,
}: {
  ordenId: number;
  /** La orden sigue abierta o en progreso: se puede agregar y quitar. */
  abierta: boolean;
  puedeEscribir: boolean;
  /** Cambia cuando la orden se vuelve a leer: los repuestos también (al cerrarla cambian de estado). */
  version: unknown;
  /** Lo que pasó con los repuestos al cerrar la orden (viene del cambio de estado). */
  aviso: string | null;
  /** El servidor rechazó un cambio (la orden pudo cerrarse): el panel vuelve a leer la orden entera. */
  onRelerOrden: () => void;
  /** Cada vez que se leen los repuestos: el costo total de la orden los necesita. */
  onLineas?: (lineas: Datos["lineas"]) => void;
}) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [agregando, setAgregando] = useState(false);
  const [quitando, setQuitando] = useState<number | null>(null);
  const [errorAlQuitar, setErrorAlQuitar] = useState<string | null>(null);
  // Por qué el servidor rechazó anotar. Si la orden se cerró, el formulario desaparece al releerla y su mensaje con él:
  // se dice aquí para que quien escribía sepa qué pasó.
  const [rechazo, setRechazo] = useState<string | null>(null);
  const botonAgregar = useRef<HTMLButtonElement>(null);
  const seccionRef = useRef<HTMLElement>(null);
  // Después de agregar, cancelar o quitar, la fila o el formulario que tenía el foco desaparece: el foco vuelve al botón
  // «Agregar repuesto» en cuanto se pinta, y no cae a la página de atrás.
  const devolverFoco = useRef(false);

  // Solo vale la última lectura pedida.
  const ultima = useRef(0);
  const cargar = useCallback(() => {
    const esta = ++ultima.current;
    setError(null);
    repuestosDeOrden(ordenId)
      .then((d) => {
        if (esta !== ultima.current) return;
        setDatos(d);
        onLineas?.(d.lineas);
      })
      .catch((e: unknown) => {
        if (esta === ultima.current) setError(e instanceof Error ? e.message : "Error");
      });
  }, [ordenId, onLineas]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar, version]);

  useEffect(() => {
    if (!devolverFoco.current || !botonAgregar.current) return;
    devolverFoco.current = false;
    if (
      document.activeElement === document.body ||
      !seccionRef.current?.contains(document.activeElement)
    ) {
      botonAgregar.current.focus();
    }
  });

  // La orden se cerró con el formulario abierto: ya no se agrega.
  const puedeCambiar = abierta && puedeEscribir;
  const mostrandoFormulario = agregando && puedeCambiar && datos !== null;

  const quitar = (id: number) => {
    if (quitando !== null) return;
    setQuitando(id);
    setErrorAlQuitar(null);
    quitarRepuestoDeOrden(ordenId, id)
      .then(() => {
        devolverFoco.current = true;
        cargar();
      })
      .catch((e: unknown) => {
        setErrorAlQuitar(e instanceof Error ? e.message : "Error");
        if (navigator.onLine) {
          cargar();
          onRelerOrden();
        }
      })
      .finally(() => setQuitando(null));
  };

  const lineas = datos?.lineas ?? [];
  const costo = textoDelCosto(costoDeLaOrden(lineas));
  const sinStock = lineas.some((l) => l.estado === "sin_stock");

  return (
    <section ref={seccionRef} aria-label="Repuestos" className={`${caja} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-slate-900">
          Repuestos
          {repuestosEsNuevo() && (
            <span className="rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
              Nuevo
            </span>
          )}
        </h3>
        {puedeCambiar && datos && !mostrandoFormulario && (
          <button
            type="button"
            ref={botonAgregar}
            onClick={() => {
              marcarRepuestosVisto();
              setRechazo(null);
              setAgregando(true);
            }}
            className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-9"
          >
            <Plus size={14} /> Agregar repuesto
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          No se pudieron leer los repuestos. {error}
          <button
            type="button"
            onClick={cargar}
            className="ml-2 min-h-[44px] rounded-lg border border-red-300 bg-white px-3 font-semibold sm:min-h-9"
          >
            Volver a leer
          </button>
        </div>
      )}
      {aviso && (
        <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {aviso}
        </p>
      )}
      {!datos && !error && <p className="mt-3 text-sm text-slate-500">Cargando…</p>}
      {rechazo && !mostrandoFormulario && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          No se anotó el repuesto. {rechazo}
        </p>
      )}
      {errorAlQuitar && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {errorAlQuitar}
        </p>
      )}

      {datos && lineas.length === 0 && !mostrandoFormulario && (
        <p className="mt-3 text-sm text-slate-500">Todavía no se anotó ningún repuesto.</p>
      )}
      {lineas.length > 0 && (
        <ul aria-label="Repuestos de la orden" className="mt-3 divide-y divide-slate-100">
          {lineas.map((l) => {
            const e = ESTADO_DE_LINEA[l.estado];
            const subtotal = subtotalDe(l);
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1">
                  <b className="block break-words text-sm text-slate-900">{l.descripcion}</b>
                  <span className="text-xs text-slate-600">
                    {l.cantidad} {l.cantidad === 1 ? "unidad" : "unidades"} ·{" "}
                    {l.precio_unitario === null
                      ? "sin precio"
                      : `${soles(l.precio_unitario)} c/u · ${soles(subtotal ?? 0)}`}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${e.clase}`}
                >
                  {e.texto}
                </span>
                {puedeCambiar && sePuedeQuitar(l) && (
                  <button
                    type="button"
                    disabled={quitando !== null}
                    aria-label={`Quitar ${l.descripcion}`}
                    onClick={() => quitar(l.id)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 sm:h-9 sm:w-9"
                  >
                    <X size={16} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {costo && <p className="mt-3 text-sm font-semibold text-slate-900">{costo}</p>}
      {sinStock && (
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          «Usado sin stock» quiere decir que se usó un repuesto que el almacén no tenía registrado.
          La orden se cerró igual y no se movió el stock: queda pendiente de conciliar. Es normal
          mientras no se cargue el inventario.
        </p>
      )}

      {mostrandoFormulario && datos && (
        <AgregarRepuesto
          ordenId={ordenId}
          conAlmacen={datos.con_almacen}
          onAnotado={() => {
            devolverFoco.current = true;
            setAgregando(false);
            cargar();
          }}
          onRechazado={(mensaje) => {
            setRechazo(mensaje);
            cargar();
            onRelerOrden();
          }}
          onCancelar={() => {
            devolverFoco.current = true;
            setAgregando(false);
          }}
        />
      )}
    </section>
  );
}
