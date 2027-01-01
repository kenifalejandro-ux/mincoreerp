// client/src/components/jornada/PorConfirmar.tsx
//
// «Por confirmar» del líder de mina en el celular (#778): en una sola pantalla, lo de su gente que espera su respuesta.
// Salidas (autorizar o no, y firmar), fatiga (firmar la revisión), IPERC (aprobar y firmar, o rechazar) y checklists (firmar). Las ventanas con que se
// decide son las mismas de la laptop. Confirmar necesita señal: sin ella los botones se apagan y la pantalla lo dice. El
// historial y los filtros están en Gestión de mantenimiento.
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Eye,
  Moon,
  PenLine,
  Truck,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { Suspense, lazy, useState, type ReactNode } from "react";

import type { FatigaDeLaJornada } from "./fatigaDeLaJornada";
import { unidadDe } from "./jornadaAcceso";
import {
  contarPorConfirmar,
  DIAS_POR_CONFIRMAR,
  type PorConfirmar as Lista,
  type ChecklistPorFirmar,
  type SalidaPorConfirmar,
} from "./porConfirmar";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import DecidirSalida from "../checklists/DecidirSalida";
import FirmarChecklist from "../checklists/FirmarChecklist";
import { firmaLiderEsNueva, marcarFirmaLiderVista } from "../checklists/novedadFirmaLider";
import { resultadoDe, SALIDAS } from "../checklists/registro";
import FirmaDigital from "../firmas/FirmaDigital";
import AprobarIperc from "../iperc/AprobarIperc";
import type { IpercPorConfirmar } from "../iperc/ipercCelular";
import RechazarIperc from "../iperc/RechazarIperc";
import { cuandoFue } from "../mantenimiento/actividadDelTurno";
import { RESULTADO_DE_FATIGA, unidadDeFatiga } from "../mantenimiento/fatigaMantenimiento";
import { rutaDelPdfDeIperc } from "../mantenimiento/mantenimientoApi";

// pdf.js pesa: se baja solo al abrir una vista previa.
const VistaPreviaPdf = lazy(() => import("../comunes/VistaPreviaPdf"));

const BOTON =
  "flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-bold disabled:opacity-50";
const PRINCIPAL = `${BOTON} bg-[#BADC1E] text-[#0A1014]`;
const NEUTRO = `${BOTON} border border-slate-300 text-slate-700`;
const NEGAR = `${BOTON} border border-red-300 text-red-700`;

const SALIDA_DEL_IPERC = {
  espera: { texto: "Espera para empezar", clase: "bg-amber-100 text-amber-800" },
  no_sale: { texto: "No sale", clase: "bg-red-100 text-red-700" },
  sale: { texto: "Por aprobar", clase: "bg-slate-100 text-slate-700" },
} as const;

function Seccion({
  titulo,
  Icono,
  color,
  cuantos,
  esNuevo = false,
  children,
}: {
  titulo: string;
  Icono: LucideIcon;
  color: string;
  cuantos: number;
  esNuevo?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-label={titulo}>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-900">
        <span className={`grid h-8 w-8 place-items-center rounded-lg ${color}`}>
          <Icono size={18} aria-hidden />
        </span>
        {titulo}
        {cuantos > 0 && (
          <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
            {cuantos}
          </span>
        )}
        {esNuevo && (
          <span className="rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
            Nuevo
          </span>
        )}
      </h2>
      <ul className="space-y-2">{children}</ul>
    </section>
  );
}

/** Una tarjeta: quién, qué unidad o lugar, cuándo, cómo está y qué se puede hacer. */
function Tarjeta({
  nombre,
  detalle,
  chip,
  alerta = false,
  children,
}: {
  nombre: string;
  detalle: string;
  chip: { texto: string; clase: string };
  alerta?: boolean;
  children?: ReactNode;
}) {
  return (
    <li
      className={`space-y-3 rounded-2xl border bg-white p-4 text-sm shadow-sm ${
        alerta ? "border-red-300" : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <b className="block break-words text-[15px] text-slate-900">{nombre}</b>
          <span className="block break-words text-xs text-slate-500">{detalle}</span>
        </span>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${chip.clase}`}
        >
          {chip.texto}
        </span>
      </div>
      {children}
    </li>
  );
}

export default function PorConfirmar({
  lista,
  alertasDeHoy,
  sinSenal,
  onCambio,
  onCerrar,
}: {
  /** null = todavía no se pudo leer. */
  lista: Lista | null;
  /** Quién de su equipo no puede conducir hoy, lo haya firmado ya o no. */
  alertasDeHoy: FatigaDeLaJornada[];
  sinSenal: boolean;
  /** Se confirmó algo: hay que volver a leer. */
  onCambio: () => void;
  onCerrar: () => void;
}) {
  const { usuario } = useAuth();
  const [decidiendo, setDecidiendo] = useState<SalidaPorConfirmar | null>(null);
  const [firmando, setFirmando] = useState<number | null>(null);
  const [firmandoChecklist, setFirmandoChecklist] = useState<ChecklistPorFirmar | null>(null);
  const [firmaEsNueva] = useState(firmaLiderEsNueva);
  const [aprobando, setAprobando] = useState<IpercPorConfirmar | null>(null);
  const [rechazando, setRechazando] = useState<IpercPorConfirmar | null>(null);
  const [verPdf, setVerPdf] = useState<number | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  const listo = (mensaje: string) => {
    setDecidiendo(null);
    setFirmando(null);
    setFirmandoChecklist(null);
    setAprobando(null);
    setRechazando(null);
    setHecho(mensaje);
    onCambio();
  };

  // Las alertas ya firmadas siguen a la vista todo el día: el líder tiene que saber quién no conduce.
  const firmadas = alertasDeHoy.filter((a) => !lista?.fatigas.some((f) => f.id === a.id));
  const total = lista ? contarPorConfirmar(lista).total : 0;

  return (
    <>
      <div
        role="dialog"
        aria-label="Por confirmar"
        className="fixed inset-0 z-50 flex flex-col bg-slate-50 text-slate-900"
      >
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <b className="flex-1 text-base">Por confirmar</b>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200"
          >
            <X size={20} aria-hidden />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-xl space-y-6 p-4 pb-10">
            {sinSenal && (
              <p
                role="alert"
                className="flex items-start gap-3 rounded-2xl border-l-4 border-amber-400 bg-amber-50 p-4 text-sm text-amber-900"
              >
                <WifiOff size={20} className="mt-0.5 shrink-0" aria-hidden />
                <span>
                  <b className="block">Necesitas señal para confirmar</b>
                  {lista
                    ? "Ves lo último que se leyó. Los botones se activan solos al volver la señal."
                    : "La lista aparece sola al volver la señal."}
                </span>
              </p>
            )}
            {hecho && (
              <p
                role="status"
                className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900"
              >
                <CheckCircle2 size={18} className="shrink-0" aria-hidden />
                <span className="min-w-0 break-words">{hecho}</span>
              </p>
            )}
            {!lista && !sinSenal && <p className="text-sm text-slate-500">Cargando…</p>}
            {lista && total === 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                <CheckCircle2 size={32} className="mx-auto text-emerald-600" aria-hidden />
                <b className="mt-2 block">Nada por confirmar</b>
                <span className="text-sm text-slate-500">
                  Lo que registre tu equipo aparece aquí solo.
                </span>
              </div>
            )}

            {lista && lista.salidas.length > 0 && (
              <Seccion
                titulo="Salida de unidades"
                Icono={Truck}
                color="bg-sky-100 text-sky-700"
                cuantos={lista.salidas.length}
              >
                {lista.salidas.map((c) => (
                  <Tarjeta
                    key={c.id}
                    nombre={unidadDe(c)}
                    detalle={`${c.usuario_nombre} · ${cuandoFue(c.creado_en)}`}
                    chip={{ texto: "Espera para salir", clase: "bg-amber-100 text-amber-800" }}
                  >
                    {c.fallas && (
                      <p className="break-words text-slate-700">
                        <b>Falló:</b> {c.fallas}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={sinSenal}
                      aria-label={`Decidir la salida de ${unidadDe(c)}`}
                      onClick={() => setDecidiendo(c)}
                      className={`${PRINCIPAL} w-full`}
                    >
                      Revisar y decidir
                    </button>
                  </Tarjeta>
                ))}
              </Seccion>
            )}

            {((lista && lista.fatigas.length > 0) || firmadas.length > 0) && (
              <Seccion
                titulo="Fatiga"
                Icono={Moon}
                color="bg-violet-100 text-violet-700"
                cuantos={lista?.fatigas.length ?? 0}
              >
                {lista?.fatigas.map((f) => (
                  <Tarjeta
                    key={f.id}
                    nombre={f.usuario_nombre}
                    detalle={`${unidadDeFatiga(f)} · ${cuandoFue(f.creado_en)}`}
                    chip={RESULTADO_DE_FATIGA[f.resultado]}
                    alerta={f.resultado !== "apto"}
                  >
                    {firmando === f.id ? (
                      <div className="space-y-2">
                        <FirmaDigital
                          registroTipo="fatiga_revision"
                          registroId={String(f.id)}
                          onFirmado={() => listo(`Firmaste la fatiga de ${f.usuario_nombre}.`)}
                        />
                        <button
                          type="button"
                          onClick={() => setFirmando(null)}
                          className={`${NEUTRO} w-full`}
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={sinSenal}
                        aria-label={`Firmar la fatiga de ${f.usuario_nombre}`}
                        onClick={() => setFirmando(f.id)}
                        className={`${PRINCIPAL} w-full`}
                      >
                        <PenLine size={16} aria-hidden />
                        Firmar
                      </button>
                    )}
                  </Tarjeta>
                ))}
                {firmadas.map((f) => (
                  <Tarjeta
                    key={`alerta-${f.id}`}
                    nombre={f.usuario_nombre ?? "—"}
                    detalle={`${cuandoFue(f.creado_en)}${f.revision ? " · ya firmada" : ""}`}
                    chip={RESULTADO_DE_FATIGA[f.resultado]}
                    alerta
                  />
                ))}
              </Seccion>
            )}

            {lista && lista.ipercs.length > 0 && (
              <Seccion
                titulo="IPERC"
                Icono={ClipboardList}
                color="bg-orange-100 text-orange-700"
                cuantos={lista.ipercs.length}
              >
                {lista.ipercs.map((i) => (
                  <Tarjeta
                    key={i.id}
                    nombre={i.usuario_nombre}
                    detalle={`${i.lugar || i.area_frente} · ${cuandoFue(i.creado_en)}`}
                    chip={SALIDA_DEL_IPERC[i.salida ?? "sale"]}
                    alerta={i.salida === "no_sale"}
                  >
                    {(i.salida_motivos ?? []).length > 0 && (
                      <ul className="space-y-1 text-slate-700">
                        {i.salida_motivos!.map((m) => (
                          <li key={m} className="flex items-start gap-2">
                            <AlertTriangle
                              size={15}
                              className="mt-0.5 shrink-0 text-amber-600"
                              aria-hidden
                            />
                            <span className="min-w-0 break-words">{m}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      {/* El que no deja salir no se aprueba: se rechaza con el motivo para que lo corrija (#803). */}
                      {i.salida !== "no_sale" && (
                        <button
                          type="button"
                          disabled={sinSenal}
                          aria-label={`Aprobar el IPERC de ${i.usuario_nombre}`}
                          onClick={() => setAprobando(i)}
                          className={`${PRINCIPAL} col-span-2`}
                        >
                          {tieneModulo(usuario, "firmas") ? "Aprobar y firmar" : "Aprobar"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={sinSenal}
                        aria-label={`Ver el IPERC de ${i.usuario_nombre}`}
                        onClick={() => setVerPdf(i.id)}
                        className={NEUTRO}
                      >
                        <Eye size={16} aria-hidden />
                        Ver IPERC
                      </button>
                      <button
                        type="button"
                        disabled={sinSenal}
                        aria-label={`Rechazar el IPERC de ${i.usuario_nombre}`}
                        onClick={() => setRechazando(i)}
                        className={NEGAR}
                      >
                        Rechazar
                      </button>
                    </div>
                  </Tarjeta>
                ))}
              </Seccion>
            )}

            {lista && lista.checklists.length > 0 && (
              <Seccion
                titulo="Checklists por firmar"
                Icono={ClipboardCheck}
                color="bg-emerald-100 text-emerald-700"
                cuantos={lista.checklists.length}
                esNuevo={firmaEsNueva}
              >
                {lista.checklists.map((c) => (
                  <Tarjeta
                    key={c.id}
                    nombre={unidadDe(c)}
                    detalle={`${c.usuario_nombre} · ${cuandoFue(c.creado_en)}`}
                    chip={resultadoDe(c.resultado)}
                    alerta={c.resultado === "no_apta"}
                  >
                    {c.fallas && (
                      <p className="break-words text-slate-700">
                        <b>Falló:</b> {c.fallas}
                        {c.salida && SALIDAS[c.salida] && (
                          <span className={`block text-xs font-bold ${SALIDAS[c.salida].clase}`}>
                            {SALIDAS[c.salida].texto}
                          </span>
                        )}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={sinSenal}
                      aria-label={`Firmar el checklist de ${unidadDe(c)}`}
                      onClick={() => {
                        marcarFirmaLiderVista();
                        setFirmandoChecklist(c);
                      }}
                      className={`${PRINCIPAL} w-full`}
                    >
                      <PenLine size={16} aria-hidden />
                      Revisar y firmar
                    </button>
                  </Tarjeta>
                ))}
              </Seccion>
            )}

            {lista && (
              <p className="text-center text-xs text-slate-500">
                Se muestra lo de los últimos {DIAS_POR_CONFIRMAR} días. Lo anterior está en Gestión
                de mantenimiento.
              </p>
            )}
          </div>
        </div>
      </div>

      {decidiendo && (
        <DecidirSalida
          id={decidiendo.id}
          unidad={unidadDe(decidiendo)}
          conOrdenes={tieneModulo(usuario, "ordenes_trabajo")}
          onDecidida={(firmado) =>
            listo(
              firmado
                ? `Decidiste la salida de ${unidadDe(decidiendo)} y firmaste su checklist.`
                : `Quedó guardada tu decisión sobre ${unidadDe(decidiendo)}.`
            )
          }
          onCerrar={() => {
            setDecidiendo(null);
            // Si otra persona ya la decidió, al cerrar la lista queda al día.
            onCambio();
          }}
        />
      )}
      {firmandoChecklist && (
        <FirmarChecklist
          id={firmandoChecklist.id}
          unidad={unidadDe(firmandoChecklist)}
          onFirmado={() => listo(`Firmaste el checklist de ${unidadDe(firmandoChecklist)}.`)}
          onCerrar={() => {
            setFirmandoChecklist(null);
            onCambio();
          }}
        />
      )}
      {aprobando && (
        <AprobarIperc
          iperc={aprobando}
          conFirma={tieneModulo(usuario, "firmas")}
          onCerrar={() => {
            setAprobando(null);
            onCambio();
          }}
          onAprobado={() => listo(`Aprobaste el IPERC de ${aprobando.usuario_nombre}.`)}
        />
      )}
      {rechazando && (
        <RechazarIperc
          iperc={rechazando}
          onCerrar={() => {
            setRechazando(null);
            onCambio();
          }}
          onRechazado={() => listo(`Rechazaste el IPERC de ${rechazando.usuario_nombre}.`)}
        />
      )}
      {verPdf !== null && (
        <Suspense fallback={null}>
          <VistaPreviaPdf
            ruta={rutaDelPdfDeIperc(verPdf)}
            nombre={`iperc-${verPdf}.pdf`}
            titulo={`IPERC #${verPdf}`}
            onCerrar={() => setVerPdf(null)}
          />
        </Suspense>
      )}
    </>
  );
}
