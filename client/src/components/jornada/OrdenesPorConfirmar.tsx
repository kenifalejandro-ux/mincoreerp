// client/src/components/jornada/OrdenesPorConfirmar.tsx
//
// Las órdenes de trabajo de su equipo que esperan algo del líder, dentro de «Por confirmar»: firmar la recepción (y con eso
// pasarla al jefe) y liberar la unidad que el taller ya cerró. Las reglas las pone el servidor; aquí se muestra lo que toca.
import { Eye, PenLine, Send, Truck, Wrench } from "lucide-react";
import { useState } from "react";

import { NEUTRO, PRINCIPAL } from "./botonesPorConfirmar";
import {
  marcarOrdenesPorConfirmarVistas,
  ordenesPorConfirmarSonNuevas,
} from "./novedadOrdenesDeMina";
import {
  leTocaAlLider,
  pasoDeRecepcion,
  unidadDeLaOrden,
  type OrdenPorConfirmar,
} from "./ordenesDeMina";
import { Seccion, Tarjeta } from "./TarjetaPorConfirmar";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import FirmaDigital from "../firmas/FirmaDigital";
import { cuandoFue } from "../mantenimiento/actividadDelTurno";
import DetalleDeOrden from "../ordenes_trabajo/DetalleDeOrden";

const CHIP = {
  liberar: { texto: "Unidad parada", clase: "bg-red-100 text-red-700" },
  firmar: { texto: "Falta tu firma", clase: "bg-amber-100 text-amber-800" },
  pasar: { texto: "Lista para el jefe", clase: "bg-sky-100 text-sky-800" },
  espera: { texto: "Espera una firma", clase: "bg-slate-100 text-slate-700" },
} as const;

/** Hace el cambio en el servidor. null = quedó hecho; si no, por qué no se pudo. */
async function cambiar(id: number, accion: "pasar-al-jefe" | "liberar-unidad") {
  try {
    const res = await apiFetch(`/api/erp/ordenes_trabajo/${id}/${accion}`, { method: "PATCH" });
    if (res.ok) return null;
    const datos = await res.json().catch(() => ({}));
    return (datos.message as string) || "No se pudo guardar. Inténtalo otra vez.";
  } catch {
    return "Necesitas señal para confirmar.";
  }
}

export default function OrdenesPorConfirmar({
  ordenes,
  sinSenal,
  onHecho,
  onCambio,
}: {
  ordenes: OrdenPorConfirmar[];
  sinSenal: boolean;
  /** Se confirmó algo: el mensaje para el líder. */
  onHecho: (mensaje: string) => void;
  /** Hay que volver a leer. */
  onCambio: () => void;
}) {
  const { usuario } = useAuth();
  const puedeFirmar = tieneModulo(usuario, "firmas");
  const [firmando, setFirmando] = useState<number | null>(null);
  const [ocupada, setOcupada] = useState<number | null>(null);
  const [viendo, setViendo] = useState<number | null>(null);
  const [error, setError] = useState<{ id: number; texto: string } | null>(null);
  const [esNuevo] = useState(ordenesPorConfirmarSonNuevas);

  const empezar = (id: number) => {
    marcarOrdenesPorConfirmarVistas();
    setError(null);
    setOcupada(id);
  };

  const alFirmar = async (o: OrdenPorConfirmar) => {
    empezar(o.id);
    // La firma del líder pasa la orden enseguida; si falta la del conductor, queda esperando.
    const falta = await cambiar(o.id, "pasar-al-jefe");
    setOcupada(null);
    setFirmando(null);
    // Por qué no pasó lo dice la tarjeta, que cambia sola cuando el conductor firma.
    onHecho(
      falta
        ? `Firmaste la recepción de la orden de ${unidadDeLaOrden(o)}.`
        : `Firmaste la orden de ${unidadDeLaOrden(o)} y la pasaste al jefe.`
    );
  };

  const hacer = async (
    o: OrdenPorConfirmar,
    accion: "pasar-al-jefe" | "liberar-unidad",
    mensaje: string
  ) => {
    empezar(o.id);
    const falla = await cambiar(o.id, accion);
    setOcupada(null);
    if (falla) {
      setError({ id: o.id, texto: falla });
      onCambio();
    } else onHecho(mensaje);
  };

  return (
    <>
      <Seccion
        titulo="Órdenes de trabajo"
        Icono={Wrench}
        color="bg-amber-100 text-amber-700"
        cuantos={ordenes.filter(leTocaAlLider).length}
        esNuevo={esNuevo}
      >
        {ordenes.map((o) => {
          const unidad = unidadDeLaOrden(o);
          const paso = pasoDeRecepcion(o);
          const apagado = sinSenal || ocupada !== null;
          return (
            <Tarjeta
              key={o.id}
              nombre={unidad}
              detalle={[`Orden #${o.id}`, o.conductor_nombre, cuandoFue(o.creado_en)]
                .filter(Boolean)
                .join(" · ")}
              chip={CHIP[o.por_liberar ? "liberar" : (paso ?? "firmar")]}
              alerta={o.por_liberar}
            >
              <p className="break-words text-slate-700">{o.titulo}</p>
              {o.por_liberar && (
                <p className="text-slate-700">
                  El taller terminó. La unidad sigue parada hasta que la liberes.
                </p>
              )}
              {paso === "espera" && (
                <p className="break-words text-slate-700">
                  Ya la firmaste.{" "}
                  {o.conductor_id === usuario?.id
                    ? "Falta tu firma de quien llenó el checklist: está en «Mi jornada»."
                    : `Para pasarla al jefe falta la firma de ${o.conductor_nombre}.`}
                </p>
              )}
              {paso === "firmar" && !puedeFirmar && (
                <p className="rounded-xl bg-amber-50 p-3 text-amber-900">
                  Para firmar necesitas el módulo Firmas. Pídelo al administrador.
                </p>
              )}
              {error?.id === o.id && (
                <p role="alert" className="break-words rounded-xl bg-red-50 p-3 text-red-700">
                  {error.texto}
                </p>
              )}
              {firmando === o.id ? (
                <div className="space-y-2">
                  <FirmaDigital
                    registroTipo="ot_recepcion"
                    registroId={String(o.id)}
                    onFirmado={() => void alFirmar(o)}
                  />
                  <button
                    type="button"
                    disabled={ocupada !== null}
                    onClick={() => setFirmando(null)}
                    className={`${NEUTRO} w-full`}
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {o.por_liberar && (
                    <button
                      type="button"
                      disabled={apagado}
                      aria-label={`Liberar la unidad ${unidad}`}
                      onClick={() =>
                        void hacer(o, "liberar-unidad", `Liberaste ${unidad}: ya puede trabajar.`)
                      }
                      className={`${PRINCIPAL} w-full`}
                    >
                      <Truck size={16} aria-hidden />
                      Liberar unidad
                    </button>
                  )}
                  {paso === "firmar" && puedeFirmar && (
                    <button
                      type="button"
                      disabled={apagado}
                      aria-label={`Firmar la recepción de la orden de ${unidad}`}
                      onClick={() => {
                        marcarOrdenesPorConfirmarVistas();
                        setError(null);
                        setFirmando(o.id);
                      }}
                      className={`${o.por_liberar ? NEUTRO : PRINCIPAL} w-full`}
                    >
                      <PenLine size={16} aria-hidden />
                      {o.conductor_firmo ? "Firmar y pasar al jefe" : "Firmar recepción"}
                    </button>
                  )}
                  {paso === "pasar" && (
                    <button
                      type="button"
                      disabled={apagado}
                      aria-label={`Pasar al jefe la orden de ${unidad}`}
                      onClick={() =>
                        void hacer(o, "pasar-al-jefe", `Pasaste al jefe la orden de ${unidad}.`)
                      }
                      className={`${o.por_liberar ? NEUTRO : PRINCIPAL} w-full`}
                    >
                      <Send size={16} aria-hidden />
                      Pasar al jefe
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={apagado}
                    aria-label={`Ver la orden de ${unidad}`}
                    onClick={() => setViendo(o.id)}
                    className={`${NEUTRO} w-full`}
                  >
                    <Eye size={16} aria-hidden />
                    Ver la orden
                  </button>
                </div>
              )}
            </Tarjeta>
          );
        })}
      </Seccion>
      {viendo !== null && (
        <DetalleDeOrden
          id={viendo}
          puedeEscribir={false}
          onCambio={onCambio}
          onCerrar={() => {
            setViendo(null);
            onCambio();
          }}
        />
      )}
    </>
  );
}
