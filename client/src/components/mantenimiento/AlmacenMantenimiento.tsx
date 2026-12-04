// client/src/components/mantenimiento/AlmacenMantenimiento.tsx
//
// «Recursos conectados · Almacén» del ecosistema (M12): tres cifras, los repuestos que piden las órdenes de
// trabajo y el kit de cada servicio próximo contra el stock de hoy. Solo lectura: el stock, las entradas y las
// salidas se trabajan en el módulo Almacén («Abrir en Almacén»). Solo dibuja: los cálculos son del servidor.
//
// Autonomía: la entrada del menú solo existe si la persona tiene Almacén. Sin Órdenes de trabajo las cifras de
// las órdenes salen como «—» y se avisa; el kit de los servicios es de este mismo ecosistema y se sigue viendo.
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { recursosDeAlmacen } from "./mantenimientoApi";
import { ESTADO_DE_ORDEN } from "./ordenesMantenimiento";
import { Panel } from "./PanelesDelCentro";
import {
  almacenEsNuevo,
  avisoDeAlerta,
  cifrasDeAlmacen,
  irAAlmacen,
  marcarAlmacenVisto,
  notaDeTope,
  textoDeCifra,
  textoDelItem,
  textoDelServicio,
  unidadDeLinea,
  type RecursosDeAlmacen,
} from "./recursosAlmacen";
import { ESTADO_DE_LINEA } from "./repuestosDeOrden";

const celda = "px-4 py-3 align-top text-sm text-slate-700";
const cabecera =
  "px-4 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500";

function Tope({ mostradas, total }: { mostradas: number; total: number }) {
  const nota = notaDeTope(mostradas, total);
  return nota ? (
    <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">{nota}</p>
  ) : null;
}

export default function AlmacenMantenimiento() {
  const [datos, setDatos] = useState<RecursosDeAlmacen | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  // Solo vale la última lectura pedida: una respuesta lenta de antes no pisa a la nueva.
  const ultima = useRef(0);

  const cargar = useCallback(() => {
    const esta = ++ultima.current;
    setFallo(null);
    recursosDeAlmacen()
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

  const aviso = datos ? avisoDeAlerta(datos) : null;

  return (
    <div className="grid min-w-0 gap-5">
      <Panel
        kicker="Recursos conectados"
        titulo="Almacén"
        extra={
          <div className="flex items-center gap-2">
            {almacenEsNuevo() && (
              <span className="rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
                Nuevo
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                marcarAlmacenVisto();
                irAAlmacen();
              }}
              className="flex min-h-[44px] items-center gap-2 rounded-lg bg-[#BADC1E] px-4 text-sm font-semibold text-[#0A1014] hover:brightness-95 sm:min-h-10"
            >
              Abrir en Almacén <ExternalLink size={15} aria-hidden />
            </button>
          </div>
        }
      >
        <p className="px-5 py-4 text-sm text-slate-600">
          El stock, las entradas y las salidas se gestionan en el módulo Almacén. Aquí solo ves lo
          que le importa a mantenimiento: lo que piden las órdenes de trabajo y lo que necesitan los
          próximos servicios.
        </p>
      </Panel>

      {fallo ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
        >
          No se pudo leer lo de Almacén: {fallo}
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
      ) : (
        <>
          {aviso && (
            <p
              role="status"
              className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600"
            >
              {aviso}
            </p>
          )}
          {!datos.con_ordenes && (
            <p
              role="status"
              className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600"
            >
              Las cifras de las órdenes se calculan con Órdenes de trabajo. Esta cuenta no tiene ese
              módulo; solo se muestra el kit de los servicios.
            </p>
          )}

          <section aria-label="Cifras de Almacén" className="grid gap-4 sm:grid-cols-3">
            {cifrasDeAlmacen(datos).map((c) => (
              <article
                key={c.id}
                className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h3 className="text-sm font-semibold text-slate-700">{c.etiqueta}</h3>
                <p
                  className={`mt-2 text-3xl font-bold ${
                    c.tono === "alerta" ? "text-amber-600" : "text-slate-900"
                  }`}
                >
                  {textoDeCifra(c.valor)}
                </p>
                <p className="mt-1 text-xs text-slate-500">{c.nota}</p>
              </article>
            ))}
          </section>

          {datos.con_ordenes && (
            <Panel kicker="Salidas ligadas a órdenes" titulo="Repuestos de las órdenes de trabajo">
              {datos.lineas.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-slate-500">
                  Ninguna orden ha pedido repuestos.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200">
                        <th className={cabecera}>Orden</th>
                        <th className={cabecera}>Unidad</th>
                        <th className={cabecera}>Repuesto</th>
                        <th className={cabecera}>Cantidad</th>
                        <th className={cabecera}>Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {datos.lineas.map((l) => (
                        <tr key={l.id}>
                          <td className={celda}>
                            <b>#{l.orden_id}</b>
                            <span className="block text-xs text-slate-500">
                              {ESTADO_DE_ORDEN[l.orden_estado].texto} · {l.titulo}
                            </span>
                          </td>
                          <td className={celda}>{unidadDeLinea(l)}</td>
                          <td className={`${celda} break-words`}>{l.descripcion}</td>
                          <td className={celda}>
                            <b>{l.cantidad}</b>
                          </td>
                          <td className={celda}>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${ESTADO_DE_LINEA[l.estado].clase}`}
                            >
                              {ESTADO_DE_LINEA[l.estado].texto}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Tope mostradas={datos.lineas.length} total={datos.total_lineas} />
            </Panel>
          )}

          <Panel kicker="Para los próximos servicios" titulo="Kit de repuestos por servicio">
            {datos.servicios.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500">
                Ningún servicio próximo.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className={cabecera}>Unidad</th>
                      <th className={cabecera}>Servicio</th>
                      <th className={cabecera}>Repuestos del kit</th>
                      <th className={cabecera}>Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {datos.servicios.map((s) => (
                      <tr key={s.equipo_id}>
                        <td className={celda}>
                          <b>{s.placa_codigo}</b>
                          <span className="block text-xs text-slate-500">{s.tipo}</span>
                        </td>
                        <td className={celda}>{textoDelServicio(s)}</td>
                        <td className={celda}>
                          {s.kit.length === 0 ? (
                            <span className="text-slate-500">Sin repuestos fijos</span>
                          ) : (
                            <ul className="flex flex-wrap gap-1.5">
                              {s.kit.map((i) => (
                                <li
                                  key={i.codigo}
                                  title={i.nombre ?? undefined}
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                    i.falta
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-emerald-100 text-emerald-700"
                                  }`}
                                >
                                  {textoDelItem(i)}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className={celda}>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              s.faltan > 0
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {s.faltan > 0 ? `Falta ${s.faltan}` : "Completo"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Tope mostradas={datos.servicios.length} total={datos.total_servicios} />
          </Panel>
        </>
      )}
    </div>
  );
}
