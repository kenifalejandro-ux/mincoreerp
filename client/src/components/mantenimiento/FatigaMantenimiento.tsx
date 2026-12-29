// client/src/components/mantenimiento/FatigaMantenimiento.tsx
//
// «Fatiga» en el escritorio del ecosistema (#749): la lista de los tests de fatiga y somnolencia que llenaron los
// conductores y los líderes. El supervisor SSOMA y el administrador ven la de todos; SSOMA da su revisión (firma
// digital) a la fatiga de un líder. La fatiga de un conductor la revisa su líder: desde «Mi jornada» en el celular o
// desde aquí (#776), donde ve lo suyo y lo de su equipo, con las alertas de hoy arriba y filtros por persona y fecha.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { cuandoFue } from "./actividadDelTurno";
import BotonPdf from "./BotonPdf";
import { rangoDelResumen } from "./checklistsMantenimiento";
import {
  consultaDeFatiga,
  estadoDeRevision,
  EVENTOS_DE_FATIGA,
  puedeRevisar,
  RESULTADO_DE_FATIGA,
  SIN_FILTROS_DE_FATIGA,
  unidadDeFatiga,
  type FiltrosDeFatiga,
  type RegistroDeFatiga,
} from "./fatigaMantenimiento";
import { hoyLima } from "./hoyLima";
import {
  descargarFatigaPdf,
  descargarResumenDeFatigaPdf,
  fatigasDelDia,
  leerFatiga,
  listarFatigas,
  personasDeFatiga,
} from "./mantenimientoApi";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { tieneModulo } from "../../modules/tieneModulo";
import { useEnVivo } from "../comunes/useEnVivo";
import FirmaDigital from "../firmas/FirmaDigital";
import {
  fatigasDelEquipo,
  PREGUNTAS_DE_FATIGA,
  TEXTO_DEL_RESULTADO,
} from "../jornada/fatigaDeLaJornada";
import { diaDeLima, vigenteDesde } from "../jornada/jornadaTurnos";
import { useTurnos } from "../jornada/useTurnos";
import PanelDeDetalle from "../proveedores/PanelDeDetalle";

const control =
  "min-h-[44px] sm:min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800";
const chip = "rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap";

function PanelDeFatiga({
  id,
  onCerrar,
  onRevisada,
}: {
  id: number;
  onCerrar: () => void;
  onRevisada: () => void;
}) {
  const { usuario } = useAuth();
  const [f, setF] = useState<RegistroDeFatiga | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(() => {
    setError(null);
    leerFatiga(id)
      .then(setF)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Error"));
  }, [id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  // Si firma quien la llenó, o la revisa otro, se ve sin cerrar el panel.
  useEnVivo(EVENTOS_DE_FATIGA, () => leerFatiga(id).then(setF));

  const revision = f ? estadoDeRevision(f) : null;
  // La de un conductor la revisa su líder y la de un líder, SSOMA, con su firma; nunca sobre lo suyo.
  const reviso = !!f && puedeRevisar(f, usuario) && tieneModulo(usuario, "firmas");

  return (
    <PanelDeDetalle
      etiqueta="Detalle de la fatiga"
      titulo="Fatiga y somnolencia"
      onCerrar={onCerrar}
    >
      {error ? (
        <p role="alert" className="py-8 text-center text-sm text-red-700">
          No se pudo abrir la fatiga. {error}
        </p>
      ) : !f || !revision ? (
        <p className="py-8 text-center text-sm text-slate-500">Cargando…</p>
      ) : (
        <div className="space-y-4">
          <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-2xl font-semibold text-slate-900">#{f.id}</h2>
              <span className={`${chip} ${RESULTADO_DE_FATIGA[f.resultado].clase}`}>
                {RESULTADO_DE_FATIGA[f.resultado].texto}
              </span>
            </div>
            <p className="mt-1 break-words text-sm text-slate-600">
              {f.usuario_nombre} · {unidadDeFatiga(f)} · licencia {f.licencia} ·{" "}
              {cuandoFue(f.creado_en)}
            </p>
            {f.aviso_registro && (
              <p
                role="status"
                className="mt-2 rounded-lg border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"
              >
                {f.aviso_registro}
              </p>
            )}
            <BotonPdf etiqueta="Descargar PDF" onClick={() => descargarFatigaPdf(f.id)} />
          </header>

          <section
            aria-label="Firmas de la fatiga"
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <b className="block text-sm text-slate-900">
              {f.firmada_en ? "Firmada por quien la llenó" : "Sin la firma de quien la llenó"}
            </b>
            <b
              className={`mt-1 block text-sm ${revision.dada ? "text-emerald-700" : "text-amber-700"}`}
            >
              {revision.texto}
            </b>
            {reviso && (
              <div className="mt-2 space-y-2">
                <span className="block text-xs text-slate-600">
                  Es una constancia: no cambia el resultado ni frena la jornada.
                </span>
                <FirmaDigital
                  registroTipo="fatiga_revision"
                  registroId={String(f.id)}
                  onFirmado={() => {
                    cargar();
                    onRevisada();
                  }}
                />
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <h3 className="border-b border-slate-200 px-5 py-3 font-semibold text-slate-900">
              Lo que respondió
            </h3>
            <ul>
              {PREGUNTAS_DE_FATIGA.map((p, i) => {
                const r = f.respuestas[i];
                const pesa = !!p.pesa && r?.respuesta === p.pesa.con;
                return (
                  <li
                    key={p.n}
                    className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-5 py-3 last:border-b-0"
                  >
                    <div className="min-w-0 flex-1">
                      <b className="block break-words text-sm text-slate-900">
                        {p.n}. {p.texto}
                      </b>
                      {r?.detalle && (
                        <span className="block break-words text-xs text-slate-500">
                          {r.detalle}
                        </span>
                      )}
                    </div>
                    <span
                      className={`${chip} ${pesa ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}
                    >
                      {r?.respuesta === "si" ? "Sí" : "No"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </PanelDeDetalle>
  );
}

export default function FatigaMantenimiento({
  filtrosIniciales,
  onCambio,
}: {
  /** Con qué abre filtrada (viene de un aviso del Centro). */
  filtrosIniciales?: Partial<FiltrosDeFatiga>;
  /** Se dio una revisión: el ecosistema vuelve a leer su resumen. */
  onCambio: () => void;
}) {
  const { usuario } = useAuth();
  const [filtros, setFiltros] = useState<FiltrosDeFatiga>({
    ...SIN_FILTROS_DE_FATIGA,
    ...filtrosIniciales,
  });
  const [cursores, setCursores] = useState<(number | null)[]>([null]);
  const [pagina, setPagina] = useState<{
    filas: RegistroDeFatiga[];
    siguiente: number | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<number | null>(null);
  const [desde, setDesde] = useState(hoyLima);
  const [hasta, setHasta] = useState(hoyLima);
  const cursor = cursores[cursores.length - 1];
  const esSsoma = usuario?.rol === "supervisor_ssoma";
  const lider = esLider(usuario?.rol);
  const conFirmas = tieneModulo(usuario, "firmas");

  // Solo vale la última lectura pedida: una respuesta lenta de antes no pisa a la nueva.
  const ultima = useRef(0);
  const cargar = useCallback(() => {
    const esta = ++ultima.current;
    setError(null);
    setPagina(null);
    listarFatigas(consultaDeFatiga(filtros, cursor))
      .then((p) => {
        if (esta === ultima.current) setPagina(p);
      })
      .catch((e: unknown) => {
        if (esta === ultima.current) setError(e instanceof Error ? e.message : "Error");
      });
  }, [filtros, cursor]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  // Del líder: quién de su gente no está apto hoy y las personas que puede elegir. Sin señal queda lo leído.
  const [deHoy, setDeHoy] = useState<RegistroDeFatiga[]>([]);
  const [personas, setPersonas] = useState<{ id: string; nombre: string }[]>([]);
  const turnos = useTurnos();
  const cargarDelEquipo = useCallback(() => {
    if (!lider) return;
    // Desde ayer si hay una noche abierta (#813).
    fatigasDelDia(diaDeLima(vigenteDesde(new Date(), turnos)), hoyLima())
      .then(setDeHoy)
      .catch(() => undefined);
    personasDeFatiga()
      .then(setPersonas)
      .catch(() => undefined);
  }, [lider, turnos]);
  useEffect(cargarDelEquipo, [cargarDelEquipo]);
  const alertas = fatigasDelEquipo(deHoy, usuario?.id, new Date(), turnos)
    .alertasDeHoy as RegistroDeFatiga[];

  // En vivo: la misma página se vuelve a leer sin vaciar lo que ya se ve. Si falla, se queda como estaba.
  useEnVivo(EVENTOS_DE_FATIGA, async () => {
    const esta = ultima.current;
    cargarDelEquipo();
    onCambio();
    const leida = await listarFatigas(consultaDeFatiga(filtros, cursor));
    if (esta !== ultima.current) return;
    setError(null);
    setPagina(leida);
  });

  const filtrar = (parcial: Partial<FiltrosDeFatiga>) => {
    setCursores([null]);
    setFiltros((f) => ({ ...f, ...parcial }));
  };

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
          Seguridad / Fatiga
        </p>
        <h1 className="text-3xl font-semibold text-slate-900 mt-1">Fatiga y somnolencia</h1>
        <p className="text-sm text-slate-500 mt-1">
          {lider
            ? "Los tests tuyos y de tu equipo. Aquí firmas la revisión de la fatiga de tus conductores."
            : "El test que llenan los conductores y los líderes antes de conducir. Quien no está apto no conduce hoy o pasa por evaluación médica."}
        </p>
      </header>

      {alertas.length > 0 && (
        <section aria-label="Alertas de hoy" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {alertas.map((f) => (
            <div
              key={f.id}
              role="alert"
              className={`rounded-xl border-l-4 p-4 text-sm ${
                f.resultado === "no_conduce"
                  ? "border-red-500 bg-red-50 text-red-900"
                  : "border-amber-400 bg-amber-50 text-amber-900"
              }`}
            >
              <b className="block break-words">
                {f.usuario_nombre}: {TEXTO_DEL_RESULTADO[f.resultado].titulo.toLowerCase()}
              </b>
              <span className="block text-xs">
                {f.resultado === "no_conduce"
                  ? "Su actividad del día queda paralizada."
                  : "Debe pasar por evaluación médica antes de conducir."}{" "}
                {cuandoFue(f.creado_en)}
              </span>
              <button
                type="button"
                aria-label={`Ver la alerta de ${f.usuario_nombre}`}
                onClick={() => setAbierta(f.id)}
                className="mt-2 min-h-[44px] sm:min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700"
              >
                {conFirmas && puedeRevisar(f, usuario) ? "Ver y firmar" : "Ver"}
              </button>
            </div>
          ))}
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-200">
          <select
            aria-label="Resultado"
            className={control}
            value={filtros.resultado}
            onChange={(e) => filtrar({ resultado: e.target.value as FiltrosDeFatiga["resultado"] })}
          >
            <option value="">Todos los resultados</option>
            <option value="alerta">Los que no están aptos</option>
            <option value="apto">Aptos</option>
            <option value="no_conduce">No conducen</option>
            <option value="evaluacion_medica">Evaluación médica</option>
          </select>
          <button
            type="button"
            aria-pressed={lider ? filtros.porMiFirma : filtros.sinRevision}
            onClick={() =>
              filtrar(
                lider ? { porMiFirma: !filtros.porMiFirma } : { sinRevision: !filtros.sinRevision }
              )
            }
            className={`min-h-[44px] sm:min-h-10 rounded-lg border px-4 text-sm font-semibold ${
              (lider ? filtros.porMiFirma : filtros.sinRevision)
                ? "bg-[#BADC1E] border-[#BADC1E] text-[#0A1014]"
                : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            {lider
              ? "Pendientes de mi firma"
              : esSsoma
                ? "Pendientes de mi revisión"
                : "Sin revisar"}
          </button>
          {lider && (
            <div className="flex w-full flex-wrap items-center gap-2">
              <select
                aria-label="Persona"
                className={control}
                value={filtros.usuarioId}
                onChange={(e) => filtrar({ usuarioId: e.target.value })}
              >
                <option value="">Todas las personas</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                Desde
                <input
                  type="date"
                  className={control}
                  value={filtros.desde}
                  max={filtros.hasta || undefined}
                  onChange={(e) => filtrar({ desde: e.target.value })}
                />
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                Hasta
                <input
                  type="date"
                  className={control}
                  value={filtros.hasta}
                  min={filtros.desde || undefined}
                  onChange={(e) => filtrar({ hasta: e.target.value })}
                />
              </label>
              <div className="ml-auto">
                <BotonPdf
                  etiqueta={
                    filtros.desde || filtros.hasta ? "Resumen en PDF" : "Resumen de hoy en PDF"
                  }
                  onClick={() => {
                    const rango = rangoDelResumen(filtros, hoyLima());
                    return descargarResumenDeFatigaPdf(rango.desde, rango.hasta);
                  }}
                />
              </div>
            </div>
          )}
          {!lider && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Resumen desde"
                className={control}
                value={desde}
                max={hasta}
                onChange={(e) => e.target.value && setDesde(e.target.value)}
              />
              <input
                type="date"
                aria-label="Resumen hasta"
                className={control}
                value={hasta}
                min={desde}
                onChange={(e) => e.target.value && setHasta(e.target.value)}
              />
              <BotonPdf
                etiqueta="Resumen en PDF"
                onClick={() => descargarResumenDeFatigaPdf(desde, hasta)}
              />
            </div>
          )}
        </div>

        {error ? (
          <div role="alert" className="px-5 py-8 text-center text-sm text-red-700">
            No se pudo leer la lista. {error}
            <button
              type="button"
              onClick={cargar}
              className="mx-auto mt-2 block min-h-[44px] sm:min-h-9 px-4 rounded-lg border border-slate-300 bg-white font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reintentar
            </button>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-200">
                  <th className="px-4 py-3">Fatiga</th>
                  <th className="px-4 py-3">Persona</th>
                  <th className="px-4 py-3">Unidad</th>
                  <th className="px-4 py-3">Resultado</th>
                  <th className="px-4 py-3">Firma</th>
                  <th className="px-4 py-3">Revisión</th>
                </tr>
              </thead>
              <tbody>
                {(pagina === null || pagina.filas.length === 0) && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {pagina === null ? "Cargando…" : "Sin resultados"}
                    </td>
                  </tr>
                )}
                {pagina?.filas.map((f) => {
                  const r = RESULTADO_DE_FATIGA[f.resultado];
                  const rev = estadoDeRevision(f);
                  return (
                    <tr
                      key={f.id}
                      onClick={() => setAbierta(f.id)}
                      className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          aria-label={`Ver la fatiga ${f.id}`}
                          className="text-left"
                        >
                          <b className="block text-slate-900">#{f.id}</b>
                          <small className="text-slate-500">{cuandoFue(f.creado_en)}</small>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{f.usuario_nombre}</td>
                      <td className="px-4 py-3 max-w-[200px] break-words text-slate-600">
                        {unidadDeFatiga(f)}
                        {f.aviso_registro && (
                          <span className="mt-1 block whitespace-normal text-xs font-semibold text-amber-700">
                            {f.aviso_registro}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`${chip} ${r.clase}`}>{r.texto}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {f.firmada_en ? "Firmada" : <span className="text-slate-400">—</span>}
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-semibold ${
                          rev.dada ? "text-emerald-700" : "text-amber-700"
                        }`}
                      >
                        {rev.texto}
                        {lider && conFirmas && puedeRevisar(f, usuario) && (
                          <button
                            type="button"
                            aria-label={`Firmar la fatiga de ${f.usuario_nombre}`}
                            className="ml-2 min-h-[44px] sm:min-h-9 rounded-lg bg-[#BADC1E] px-3 text-sm font-semibold text-[#0A1014]"
                          >
                            Firmar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
          <button
            type="button"
            disabled={cursores.length <= 1}
            onClick={() => setCursores((c) => c.slice(0, -1))}
            className="flex min-h-[44px] sm:min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 disabled:opacity-40"
          >
            <ChevronLeft size={16} aria-hidden /> Anterior
          </button>
          <button
            type="button"
            disabled={!pagina?.siguiente}
            onClick={() => pagina?.siguiente && setCursores((c) => [...c, pagina.siguiente])}
            className="flex min-h-[44px] sm:min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 disabled:opacity-40"
          >
            Siguiente <ChevronRight size={16} aria-hidden />
          </button>
        </div>
      </section>

      {abierta !== null && (
        <PanelDeFatiga
          key={abierta}
          id={abierta}
          onCerrar={() => setAbierta(null)}
          onRevisada={() => {
            cargar();
            cargarDelEquipo();
            onCambio();
          }}
        />
      )}
    </div>
  );
}
