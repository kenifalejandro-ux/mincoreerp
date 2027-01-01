// client/src/components/ordenes_trabajo/PasosDeFalla.tsx
//
// Los pasos de la orden que nació de un checklist (F4): qué firma falta, quién firma y, si la empresa lo pide,
// el líder firma y la pasa al jefe. Lo pendiente no detiene el taller; solo completar pide la firma de quien
// llenó el checklist. Sin pasos (orden manual o regla apagada) no muestra nada.
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo } from "../../modules/tieneModulo";
import { apiFetch } from "../../services/apiClient";
import { useEnVivo } from "../comunes/useEnVivo";
import { usePuedeEscribir } from "../comunes/usePuedeEscribir";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";
import FirmaDigital from "../firmas/FirmaDigital";

interface Pasos {
  recepcion: "lider" | "jefe";
  conductor: { id: string; nombre: string };
  conductor_firmo_en: string | null;
  lider_firmo_en: string | null;
  /** Quien mira ya firmó la recepción. */
  firme_recepcion: boolean;
  pasada_al_jefe_en: string | null;
}

const NOVEDAD = "ot-falla-pasos-2026-12";
/** Las firmas y el pase al jefe de otra persona se ven sin cerrar la ventana. */
const EVENTOS = ["ordenes_trabajo.firmada", "ordenes_trabajo.actualizada"] as const;
const cuando = (iso: string) => new Date(iso).toLocaleString("es-PE");
const boton =
  "min-h-[44px] rounded-lg bg-[#BADC1E] px-4 text-sm font-bold text-[#0A1014] hover:brightness-95 disabled:opacity-50";

export default function PasosDeFalla({
  ordenId,
  version,
  cancelada,
}: {
  ordenId: number;
  /** Cambia cuando la orden cambió: se releen los pasos. */
  version?: unknown;
  cancelada: boolean;
}) {
  const { usuario } = useAuth();
  const puedeFirmar = usePuedeEscribir("firmas") && tieneModulo(usuario, "firmas");
  const [pasos, setPasos] = useState<Pasos | null>(null);
  const [firmando, setFirmando] = useState<"conductor" | "lider" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasando, setPasando] = useState(false);
  const [esNuevo] = useState(() => novedadVigente(Date.now(), undefined, NOVEDAD));
  /** Solo vale la última lectura pedida. */
  const ultima = useRef(0);

  const cargar = useCallback(async () => {
    const esta = ++ultima.current;
    try {
      const res = await apiFetch(`/api/erp/ordenes_trabajo/${ordenId}/pasos`);
      const datos = await res.json();
      if (!res.ok) throw new Error(datos.message || "No se pudieron leer los pasos.");
      if (esta === ultima.current) {
        setPasos(datos.pasos);
        setError(null);
      }
    } catch (e) {
      // Sin señal fetch lanza TypeError: la ventana ya lo avisa, aquí no se repite.
      if (esta === ultima.current && !(e instanceof TypeError)) {
        setError(e instanceof Error ? e.message : "No se pudieron leer los pasos.");
      }
    }
  }, [ordenId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar, version]);

  useEnVivo(EVENTOS, cargar);

  const hayPasos = pasos !== null;
  useEffect(() => {
    if (hayPasos) marcarNovedadVista(Date.now(), undefined, NOVEDAD);
  }, [hayPasos]);

  const pasar = async () => {
    setPasando(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/erp/ordenes_trabajo/${ordenId}/pasar-al-jefe`, {
        method: "PATCH",
      });
      const datos = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(datos.message || "No se pudo pasar la orden.");
      setFirmando(null);
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo pasar la orden.");
      await cargar();
    } finally {
      setPasando(false);
    }
  };

  if (!pasos) {
    return error ? (
      <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
        {error}
      </p>
    ) : null;
  }

  const firmaDeConductor = !pasos.conductor_firmo_en && usuario?.id === pasos.conductor.id;
  const pasoDeLider =
    pasos.recepcion === "lider" && !pasos.pasada_al_jefe_en && esLider(usuario?.rol);
  const meToca = !cancelada && (firmaDeConductor || pasoDeLider);

  return (
    <section
      aria-label="Pasos de la falla"
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <h3 className="font-semibold text-slate-900">
        Pasos de la falla
        {esNuevo && (
          <span className="ml-2 rounded-full bg-[#BADC1E] px-2 py-0.5 align-middle text-[10px] font-extrabold text-[#0A1014]">
            Nuevo
          </span>
        )}
      </h3>
      <ul className="space-y-2 text-sm">
        <li>
          <b className="block text-slate-900">
            Firma de {pasos.conductor.nombre}, que llenó el checklist
          </b>
          <span className={pasos.conductor_firmo_en ? "text-emerald-700" : "text-amber-700"}>
            {pasos.conductor_firmo_en
              ? `Firmó el ${cuando(pasos.conductor_firmo_en)}`
              : "Pendiente"}
          </span>
        </li>
        {pasos.recepcion === "lider" && (
          <li>
            <b className="block text-slate-900">El líder firma y la pasa al jefe</b>
            <span className={pasos.pasada_al_jefe_en ? "text-emerald-700" : "text-amber-700"}>
              {pasos.pasada_al_jefe_en
                ? `Pasada el ${cuando(pasos.pasada_al_jefe_en)}`
                : pasos.lider_firmo_en
                  ? "Firmada, falta pasarla"
                  : "Pendiente del líder"}
            </span>
          </li>
        )}
      </ul>
      {!pasos.conductor_firmo_en && !cancelada && (
        <p className="text-xs text-slate-500">
          La orden se puede asignar y trabajar. Para completarla falta esa firma.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {meToca && !puedeFirmar && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Para firmar necesitas el módulo Firmas. Pídelo al administrador.
        </p>
      )}
      {meToca && puedeFirmar && (
        <div className="flex flex-wrap gap-2">
          {firmaDeConductor && (
            <button type="button" className={boton} onClick={() => setFirmando("conductor")}>
              Firmar mi confirmación
            </button>
          )}
          {pasoDeLider && !pasos.firme_recepcion && (
            <button type="button" className={boton} onClick={() => setFirmando("lider")}>
              Firmar recepción
            </button>
          )}
          {pasoDeLider && pasos.firme_recepcion && (
            <button type="button" className={boton} disabled={pasando} onClick={pasar}>
              Pasar al jefe
            </button>
          )}
        </div>
      )}
      {meToca && puedeFirmar && firmando && (
        <FirmaDigital
          key={firmando}
          registroTipo={firmando === "lider" ? "ot_recepcion" : "ot_confirmacion_conductor"}
          registroId={String(ordenId)}
          onFirmado={() => {
            setError(null);
            // La firma del líder pasa la orden enseguida; si falta la del conductor, el servidor lo dice.
            if (firmando === "lider") void pasar();
            else {
              setFirmando(null);
              void cargar();
            }
          }}
        />
      )}
    </section>
  );
}
