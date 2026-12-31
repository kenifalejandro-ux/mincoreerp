// client/src/components/combustible/AuditoriaVistaOperaciones.tsx
//
// La Auditoría dentro de «Gestión de operaciones», con el formato de la maqueta: una tarjeta por reporte (controles,
// segregación y consumo). Los datos y las exportaciones son los de CombustiblePanel: aquí solo se dibuja. En una laptop
// se ven las columnas de la maqueta; lo demás sale debajo de su celda, o como columna en una pantalla muy ancha.
import { Download } from "lucide-react";
import type { ReactNode } from "react";

import { ESTILO_DIAGNOSTICO_CONSUMO, pctConSigno } from "./auditoriaDatos";
import type {
  EventoControl,
  FilaConsumoEquipo,
  ReporteConsumoEquipos,
  ReporteControles,
  ReporteSegregacion,
  TanqueVigilado,
} from "./auditoriaDatos";
import Encabezado from "../operaciones/Encabezado";
import {
  CLASE_BOTON,
  CLASE_CABECERA,
  CLASE_CAMPO,
  CLASE_FILA,
  CLASE_ROTULO,
  CLASE_TARJETA,
  SOLO_PANTALLA_ANCHA,
  SOLO_SIN_PANTALLA_ANCHA,
} from "../operaciones/estilos";
import Insignia from "../operaciones/Insignia";
import type { Tono } from "../operaciones/Insignia";

const CELDA = "px-3 py-3";
const CHICO = "block text-xs text-slate-500";

function Tarjeta({
  rotulo,
  titulo,
  nota,
  children,
}: {
  rotulo: string;
  titulo: string;
  nota: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={CLASE_TARJETA}>
      <div className="px-5 pb-3 pt-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">{rotulo}</p>
        <h2 className="mt-1 text-base font-bold text-slate-900">{titulo}</h2>
        <div className="mt-2 space-y-1 text-xs text-slate-500">{nota}</div>
      </div>
      {children}
    </section>
  );
}

function Vacio({ children }: { children: ReactNode }) {
  return (
    <p className="border-t border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
      {children}
    </p>
  );
}

const fechaHora = (iso: string) =>
  new Date(iso)
    .toLocaleString("es-PE", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
    .replace(",", "");

/** Negativo: falta combustible. */
const tonoDelFaltante = (litros: number): Tono =>
  litros < 0 ? "mal" : litros > 0 ? "aviso" : "bien";

function FilaControl({ e, tanque }: { e: EventoControl; tanque?: TanqueVigilado }) {
  const declarado = e.despachado_despues_l > 0 ? `${e.despachado_despues_l} L` : "—";
  return (
    <tr className={CLASE_FILA}>
      <td className={`${CELDA} whitespace-nowrap`}>{fechaHora(e.cuando)}</td>
      <td className={CELDA}>{e.quien}</td>
      <td className={CELDA}>
        {e.aflojados.map((a, i) => (
          <span key={i} className="block">
            {a.control}
            <span className={CHICO}>
              {tanque ? `${tanque.codigo}: ` : ""}
              {a.de} → {a.a}
            </span>
          </span>
        ))}
      </td>
      <td className={CELDA}>{e.motivo ?? "—"}</td>
      <td className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}>
        {declarado}
        {e.vales_despues > 0 && <span className={CHICO}>{e.vales_despues} vale(s)</span>}
      </td>
      <td className={CELDA}>
        {e.descuadre_medido_l === null ? (
          <span className="text-slate-500">
            {e.mediciones_despues === 0 ? "Nadie tomó varilla después" : "Sin medir"}
          </span>
        ) : (
          <>
            <Insignia tono={tonoDelFaltante(e.descuadre_medido_l)}>
              {e.descuadre_medido_l} L
            </Insignia>
            <span className={CHICO}>{e.mediciones_despues} varilla(s)</span>
          </>
        )}
        {e.despachado_despues_l > 0 && (
          <span className={`${CHICO} ${SOLO_SIN_PANTALLA_ANCHA}`}>
            Declarado: {declarado} en {e.vales_despues} vale(s)
          </span>
        )}
      </td>
    </tr>
  );
}

/** Cómo está hoy cada tanque: un control apagado ANTES del período no deja ningún renglón arriba. */
function FotoDeHoy({ tanques }: { tanques: TanqueVigilado[] }) {
  const flojos = tanques.filter((t) => t.vigilancia !== "completa").length;
  return (
    <details className="border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
      <summary className="cursor-pointer font-bold">
        Hoy:{" "}
        {flojos === 0
          ? "todos los tanques con vigilancia completa"
          : `${flojos} de ${tanques.length} tanques sin la vigilancia completa`}
      </summary>
      <div className="mt-3 flex flex-wrap gap-2">
        {tanques.map((t) => (
          <span
            key={t.id}
            title={
              t.controles_apagados.length
                ? `Apagados: ${t.controles_apagados.join(", ")}`
                : "Los cuatro controles configurados"
            }
          >
            <Insignia
              tono={
                t.vigilancia === "completa" ? "bien" : t.vigilancia === "ninguna" ? "mal" : "aviso"
              }
            >
              {t.codigo} · {t.vigilancia}
              {!t.activo && " (desactivado)"}
            </Insignia>
          </span>
        ))}
      </div>
    </details>
  );
}

function FilaConsumo({ e }: { e: FilaConsumoEquipo }) {
  const u = `L/${e.unidad_medida}`;
  const estilo = ESTILO_DIAGNOSTICO_CONSUMO[e.diagnostico];
  const tono: Tono =
    e.diagnostico === "normal"
      ? "bien"
      : e.diagnostico === "bajo"
        ? "info"
        : e.diagnostico === "sin_referencia" || e.diagnostico === "sin_datos"
          ? "neutro"
          : "aviso";
  return (
    <tr className={CLASE_FILA}>
      <td className={CELDA}>
        <b className="text-slate-900">{e.placa_codigo}</b>
        <span className={CHICO}>{[e.tipo, e.marca, e.modelo].filter(Boolean).join(" · ")}</span>
      </td>
      <td className={CELDA}>
        {e.periodo ? (
          <>
            <span
              className={e.supera_maximo ? "font-bold text-red-600" : ""}
              title={
                e.consumo_maximo_l !== null
                  ? `Máximo configurado: ${e.consumo_maximo_l} ${u}`
                  : "Sin máximo configurado"
              }
            >
              {e.periodo.consumo} {u}
            </span>
            <span className={CHICO}>{e.periodo.cargas} cargas</span>
          </>
        ) : (
          "—"
        )}
        {e.pasado && (
          <span className={`${CHICO} ${SOLO_SIN_PANTALLA_ANCHA}`}>
            Antes: {e.pasado.consumo} {u} ({pctConSigno(e.vs_pasado_pct)})
          </span>
        )}
      </td>
      <td className={CELDA}>
        {e.pares ? (
          <>
            {e.pares.mediana} {u}
            <span className={CHICO}>{e.pares.cantidad} equipos</span>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className={CELDA}>
        {e.vs_pares_pct === null ? (
          "—"
        ) : (
          <Insignia tono={tono}>{pctConSigno(e.vs_pares_pct)}</Insignia>
        )}
      </td>
      <td className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}>
        {e.pasado ? (
          <>
            {e.pasado.consumo} {u}
            <span className={CHICO}>{pctConSigno(e.vs_pasado_pct)}</span>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className={CELDA}>
        {estilo.etiqueta}
        <span className={CHICO}>{e.lectura}</span>
      </td>
    </tr>
  );
}

interface Props {
  desde: string;
  hasta: string;
  cambiarDesde: (v: string) => void;
  cambiarHasta: (v: string) => void;
  verPeriodo: () => void;
  cargando: boolean;
  controles: ReporteControles | null;
  segregacion: ReporteSegregacion | null;
  consumo: ReporteConsumoEquipos | null;
  exportarControles: () => void;
  exportarSegregacion: () => void;
  exportarConsumo: () => void;
}

export default function AuditoriaVistaOperaciones(p: Props) {
  const { controles, segregacion, consumo } = p;
  const peor = controles?.resumen.peor_descuadre_medido_l ?? null;
  const exportaciones = [
    ["Exportar controles", p.exportarControles, !controles?.tanques.length],
    ["Exportar segregación", p.exportarSegregacion, !segregacion?.personas.length],
    ["Exportar consumo", p.exportarConsumo, !consumo?.equipos.length],
  ] as const;

  return (
    <div className="space-y-4">
      <Encabezado
        ruta="Operaciones / Combustible"
        titulo="Auditoría del período"
        detalle="Qué controles estuvieron flojos mientras salía combustible, y quién revisa a quién."
        accion={
          <div className="ml-auto flex max-w-[26rem] flex-wrap justify-end gap-2">
            {exportaciones.map(([texto, exportar, sinDatos]) => (
              <button
                key={texto}
                type="button"
                onClick={exportar}
                disabled={sinDatos}
                className={CLASE_BOTON}
              >
                <Download className="h-4 w-4" /> {texto}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <label className={CLASE_ROTULO}>
          Desde
          <input
            type="date"
            value={p.desde}
            onChange={(e) => p.cambiarDesde(e.target.value)}
            className={CLASE_CAMPO}
          />
        </label>
        <label className={CLASE_ROTULO}>
          Hasta
          <input
            type="date"
            value={p.hasta}
            onChange={(e) => p.cambiarHasta(e.target.value)}
            className={CLASE_CAMPO}
          />
        </label>
        <button type="button" onClick={p.verPeriodo} disabled={p.cargando} className={CLASE_BOTON}>
          {p.cargando ? "Armando..." : "Ver período"}
        </button>
      </div>

      {p.cargando ? (
        <p className="py-8 text-center text-sm text-slate-500">Armando los reportes...</p>
      ) : (
        <>
          <Tarjeta
            rotulo="Controles"
            titulo="Vigilancia durante el período"
            nota={
              <>
                <p>
                  Cada vez que alguien redujo un control, y cuánto faltaba en el tanque después. La
                  columna que cuenta es el faltante medido.
                </p>
                {!!controles?.resumen.eventos && (
                  <p>
                    {peor === null ? (
                      "Nadie tomó varilla después de estos cambios: no hay con qué medir qué pasó."
                    ) : (
                      <>
                        El peor faltante medido con la vigilancia baja fue{" "}
                        <strong className={peor < 0 ? "text-red-600" : "text-slate-900"}>
                          {peor} L
                        </strong>
                        .
                        {controles.resumen.sin_mediciones > 0 &&
                          ` ${controles.resumen.sin_mediciones} cambio(s) sin varilla posterior.`}
                      </>
                    )}
                  </p>
                )}
              </>
            }
          >
            {!controles?.eventos.length ? (
              <Vacio>Nadie redujo ningún control en este período.</Vacio>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-sm">
                  <thead>
                    <tr className={CLASE_CABECERA}>
                      <th className={CELDA}>Cuándo</th>
                      <th className={CELDA}>Quién</th>
                      <th className={CELDA}>Qué se aflojó</th>
                      <th className={CELDA}>Motivo</th>
                      <th className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}>Declarado</th>
                      <th
                        className={CELDA}
                        title="Lo que dice la varilla, calculado sin mirar el umbral. Es lo que el aflojamiento habilita: sacar sin emitir vale."
                      >
                        Faltante medido
                      </th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-700">
                    {controles.eventos.map((e, i) => (
                      <FilaControl
                        key={`${e.cuando}-${i}`}
                        e={e}
                        tanque={controles.tanques.find((t) => t.id === e.combustible_id)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!!controles?.tanques.length && <FotoDeHoy tanques={controles.tanques} />}
          </Tarjeta>

          <Tarjeta
            rotulo="Segregación"
            titulo="Quién hace y quién controla"
            nota={
              <>
                <p>
                  No acusa a nadie: cuenta. Si una sola persona carga, anula y da por revisado,
                  ningún control interno alcanza.
                </p>
                {segregacion && segregacion.resumen.concentracion_pct !== null && (
                  <p>
                    <strong className="text-slate-900">
                      {segregacion.resumen.concentracion_pct}%
                    </strong>{" "}
                    de los movimientos los cargó una sola persona.
                    {segregacion.resumen.autorevisiones > 0 && (
                      <span className="text-red-600">
                        {" "}
                        {segregacion.resumen.autorevisiones} alerta(s) cerrada(s) por quien la
                        generó.
                      </span>
                    )}
                  </p>
                )}
              </>
            }
          >
            {!segregacion?.personas.length ? (
              <Vacio>Sin movimientos en este período.</Vacio>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-sm">
                  <thead>
                    <tr className={CLASE_CABECERA}>
                      <th className={CELDA}>Persona</th>
                      <th className={CELDA}>Vales</th>
                      <th className={CELDA}>Recepciones</th>
                      <th className={CELDA}>Varillas</th>
                      <th
                        className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}
                        title="Precintos que colocó"
                      >
                        Precintos
                      </th>
                      <th
                        className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}
                        title="Conteos físicos de urea"
                      >
                        Conteos urea
                      </th>
                      <th
                        className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}
                        title="Contó la urea y también registró vales o entradas de urea en el período: el conteo deja de ser un control independiente"
                      >
                        …sobre lo propio
                      </th>
                      <th className={CELDA}>Anulaciones</th>
                      <th className={CELDA} title="Anuló algo que había cargado él mismo">
                        …propias
                      </th>
                      <th className={CELDA}>Alertas cerradas</th>
                      <th
                        className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}
                        title="Cerró una alerta que generó su propio movimiento"
                      >
                        …propias
                      </th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-700">
                    {segregacion.personas.map((f) => (
                      <tr key={f.usuario_id} className={CLASE_FILA}>
                        <td className={CELDA}>
                          <b className="text-slate-900">{f.persona}</b>
                          {f.conteos_urea_sobre_lo_propio > 0 && (
                            <span
                              className={`block text-xs text-amber-600 ${SOLO_SIN_PANTALLA_ANCHA}`}
                            >
                              Contó urea sobre lo propio: {f.conteos_urea_sobre_lo_propio}
                            </span>
                          )}
                        </td>
                        <td className={CELDA}>{f.vales_cargados}</td>
                        <td className={CELDA}>{f.recepciones_cargadas}</td>
                        <td className={CELDA}>{f.lecturas_cargadas}</td>
                        <td className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}>
                          {f.precintos_colocados}
                        </td>
                        <td className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}>{f.conteos_urea}</td>
                        <td className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}>
                          {f.conteos_urea_sobre_lo_propio}
                        </td>
                        <td className={CELDA}>{f.anulaciones}</td>
                        <td
                          className={`${CELDA} ${f.anulaciones_propias > 0 ? "font-bold text-amber-600" : ""}`}
                        >
                          {f.anulaciones_propias}
                        </td>
                        <td className={CELDA}>
                          {f.alertas_revisadas}
                          {f.autorevisiones > 0 && (
                            <span
                              className={`block text-xs text-red-600 ${SOLO_SIN_PANTALLA_ANCHA}`}
                            >
                              {f.autorevisiones} propia(s)
                            </span>
                          )}
                        </td>
                        <td
                          className={`${CELDA} ${SOLO_PANTALLA_ANCHA} ${f.autorevisiones > 0 ? "font-bold text-red-600" : ""}`}
                        >
                          {f.autorevisiones}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>

          <Tarjeta
            rotulo="Consumo"
            titulo="Consumo por equipo"
            nota={
              <>
                <p>
                  El único control que ve el robo que sale con vale: se marca lo que se aparta de
                  sus pares o de su pasado.
                </p>
                {consumo && (
                  <p>
                    Se marca lo que se aparta más de ±{consumo.criterio.tolerancia_pct}%. Hacen
                    falta {consumo.criterio.min_cargas} cargas con medidor en el período y{" "}
                    {consumo.criterio.min_pares} pares del mismo modelo para comparar. Los vales de
                    proveedores externos se toman en litros.
                  </p>
                )}
              </>
            }
          >
            {!consumo?.equipos.length ? (
              <Vacio>Ningún equipo cargó combustible en este período.</Vacio>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse text-sm">
                  <thead>
                    <tr className={CLASE_CABECERA}>
                      <th className={CELDA}>Equipo</th>
                      <th className={CELDA}>Consumo</th>
                      <th className={CELDA}>Mediana de sus pares</th>
                      <th className={CELDA}>vs pares</th>
                      <th
                        className={`${CELDA} ${SOLO_PANTALLA_ANCHA}`}
                        title="El año anterior al período"
                      >
                        Su pasado
                      </th>
                      <th className={CELDA}>Lectura</th>
                    </tr>
                  </thead>
                  <tbody className="text-slate-700">
                    {consumo.equipos.map((e) => (
                      <FilaConsumo key={e.equipo_id} e={e} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>
        </>
      )}
    </div>
  );
}
