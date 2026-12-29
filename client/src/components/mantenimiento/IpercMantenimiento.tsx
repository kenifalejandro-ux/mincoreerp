// client/src/components/mantenimiento/IpercMantenimiento.tsx
//
// «Recursos conectados · Seguridad · IPERC» del ecosistema (M12): tres cifras y, por orden de trabajo, si su
// IPERC está autorizado, pendiente o se inició sin autorización. Solo lectura: el IPERC se llena, se firma y se
// autoriza en su módulo («Abrir en IPERC»). Solo dibuja: los cálculos son del servidor.
// El líder y el supervisor SSOMA tienen el IPERC completo en la misma sección (IpercDelEquipo): al supervisor esta
// parte le sale sin el botón («enElEcosistema»).
//
// Autonomía: la entrada del menú solo existe si la persona tiene IPERC. Sin Órdenes de trabajo no hay órdenes que
// mostrar: se dice y el IPERC sigue funcionando en su propio módulo.
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { recursosDeIperc } from "./mantenimientoApi";
import { ESTADO_DE_ORDEN } from "./ordenesMantenimiento";
import { Panel } from "./PanelesDelCentro";
import {
  cifrasDeIperc,
  detalleDelIperc,
  estadoDeOrden,
  ipercEsNuevo,
  irAIperc,
  marcarIpercVisto,
  notaDeTope,
  textoDeCifra,
  textoDeLaRegla,
  unidadDeOrden,
  type CifraDeIperc,
  type RecursosDeIperc,
} from "./recursosIperc";

const celda = "px-4 py-3 align-top text-sm text-slate-700";
const cabecera =
  "px-4 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500";
const COLOR_DE_CIFRA: Record<CifraDeIperc["tono"], string> = {
  bueno: "text-emerald-700",
  alerta: "text-amber-600",
  grave: "text-red-600",
  normal: "text-slate-900",
};

export default function IpercMantenimiento({
  enElEcosistema = false,
}: {
  enElEcosistema?: boolean;
}) {
  const [datos, setDatos] = useState<RecursosDeIperc | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  // Solo vale la última lectura pedida: una respuesta lenta de antes no pisa a la nueva.
  const ultima = useRef(0);

  const cargar = useCallback(() => {
    const esta = ++ultima.current;
    setFallo(null);
    recursosDeIperc()
      .then((d) => {
        if (esta === ultima.current) setDatos(d);
      })
      .catch((e: unknown) => {
        if (esta === ultima.current) setFallo(e instanceof Error ? e.message : "Error");
      });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  return (
    <div className="grid min-w-0 gap-5">
      <Panel
        kicker="Recursos conectados"
        titulo="Seguridad · IPERC"
        extra={
          !enElEcosistema && (
            <div className="flex items-center gap-2">
              {ipercEsNuevo() && (
                <span className="rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                  Nuevo
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  marcarIpercVisto();
                  irAIperc();
                }}
                className="flex min-h-[44px] items-center gap-2 rounded-lg bg-[#BADC1E] px-4 text-sm font-semibold text-[#0A1014] hover:brightness-95 sm:min-h-10"
              >
                Abrir en IPERC <ExternalLink size={15} aria-hidden />
              </button>
            </div>
          )
        }
      >
        <p className="px-5 py-4 text-sm text-slate-600">
          {enElEcosistema
            ? "Aquí ves cuáles órdenes de trabajo tienen su IPERC."
            : "El IPERC se llena, se firma y se autoriza en su módulo. Aquí solo ves cuáles órdenes de trabajo lo tienen."}
        </p>
      </Panel>

      {fallo ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
        >
          No se pudo leer lo de IPERC: {fallo}
          <button
            type="button"
            onClick={cargar}
            className="mt-2 block min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-9"
          >
            Reintentar
          </button>
        </div>
      ) : datos === null ? (
        <p className="py-10 text-center text-sm text-slate-500">Cargando…</p>
      ) : !datos.con_ordenes ? (
        <section className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h3 className="text-base font-semibold text-slate-800">
            Sin órdenes de trabajo que mostrar
          </h3>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            Esta cuenta no tiene el módulo de Órdenes de trabajo. El IPERC sigue funcionando en su
            propio módulo.
          </p>
        </section>
      ) : (
        <>
          <section aria-label="Cifras de IPERC" className="grid gap-4 sm:grid-cols-3">
            {cifrasDeIperc(datos).map((c) => (
              <article
                key={c.id}
                className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h3 className="text-sm font-semibold text-slate-700">{c.etiqueta}</h3>
                <p className={`mt-2 text-3xl font-bold ${COLOR_DE_CIFRA[c.tono]}`}>
                  {textoDeCifra(c.valor)}
                </p>
                <p className="mt-1 text-xs text-slate-500">{c.nota}</p>
              </article>
            ))}
          </section>

          <Panel
            kicker="Por orden de trabajo"
            titulo="Estado del IPERC"
            extra={
              <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-500">
                {textoDeLaRegla(datos.regla_bloquea)}
              </span>
            }
          >
            {datos.ordenes.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500">
                No hay órdenes abiertas ni terminadas en los últimos {datos.ventana_dias} días.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className={cabecera}>Orden</th>
                      <th className={cabecera}>Unidad</th>
                      <th className={cabecera}>Mecánico</th>
                      <th className={cabecera}>IPERC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {datos.ordenes.map((o) => {
                      const estado = estadoDeOrden(o, datos.regla_bloquea);
                      const detalle = detalleDelIperc(o);
                      return (
                        <tr key={o.id}>
                          <td className={celda}>
                            <b>#{o.id}</b>
                            <span className="block text-xs text-slate-500">
                              {ESTADO_DE_ORDEN[o.orden_estado].texto} · {o.titulo}
                            </span>
                          </td>
                          <td className={celda}>{unidadDeOrden(o)}</td>
                          <td className={celda}>
                            {o.mecanico ?? <span className="text-slate-500">Sin asignar</span>}
                          </td>
                          <td className={celda}>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${estado.clase}`}
                            >
                              {estado.texto}
                            </span>
                            {detalle && (
                              <span className="mt-1 block text-xs text-slate-500">{detalle}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {notaDeTope(datos.ordenes.length, datos.total_ordenes) && (
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                {notaDeTope(datos.ordenes.length, datos.total_ordenes)}
              </p>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
