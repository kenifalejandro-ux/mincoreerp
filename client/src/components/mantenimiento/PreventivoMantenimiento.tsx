// client/src/components/mantenimiento/PreventivoMantenimiento.tsx
//
// «Mantenimiento preventivo» dentro del ecosistema, como la maqueta: Resumen (cumplimiento y próximo servicio de
// cada equipo, con «Registrar servicio») y Planes (uno por tipo de equipo; admin y operador los crean, editan y
// quitan) y Calendario (lo programado y lo que vence, solo lectura por ahora). Es propio de Mantenimiento: no necesita ningún otro módulo. Se lee y se
// guarda con señal.
import { Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";

import AnotarLectura from "./AnotarLectura";
import AnularRegistro from "./AnularRegistro";
import { calendarioEsNuevo, marcarCalendarioVisto } from "./calendarioPreventivo";
import CalendarioPreventivoView from "./CalendarioPreventivo";
import DetalleDelPlan from "./DetalleDelPlan";
import FormularioPlan from "./FormularioPlan";
import { anularLectura, anularServicio, listarPlanes, resumenPreventivo } from "./mantenimientoApi";
import PanelDeEquipo from "./PanelDeEquipo";
import PanelDeNivel from "./PanelDeNivel";
import {
  antetitulo,
  caja,
  cantidad,
  editarPlanesEsNuevo,
  fechaYHora,
  marcarEditarPlanesVisto,
  marcarHistorialVisto,
  marcarLecturasVisto,
  marcarPanelDeEquipoVisto,
  numero,
  preventivoEsNuevo,
  unidadDe,
  type EquipoConPlan,
  type ListaDePlanes,
  type Nivel,
  type ResumenPreventivo,
} from "./planesPreventivo";
import QuitarPlan from "./QuitarPlan";
import RegistrarServicio from "./RegistrarServicio";
import ResumenPreventivoView from "./ResumenPreventivo";
import type { ServicioInicial } from "./serviciosFormulario";
import { useAuth } from "../../context/AuthContext";
import { usePuedeEscribir } from "../comunes/usePuedeEscribir";

/** En el celular las tres pestañas caben en una línea. */
const PESTANA =
  "flex min-h-[44px] items-center gap-1 whitespace-nowrap px-1 text-xs font-semibold sm:gap-2 sm:px-3 sm:text-sm";

const NOMBRE_DE_PESTANA = { resumen: "Resumen", calendario: "Calendario", planes: "Planes" };
const TITULO = {
  resumen: "Mantenimiento preventivo",
  calendario: "Calendario del preventivo",
  planes: "Planes MP1 · MP2 · MP3",
};
const SUBTITULO = {
  resumen:
    "Servicios MP1, MP2 y MP3 por horas de motor o kilómetros: cumplimiento y estado de cada equipo.",
  calendario:
    "Los servicios programados y los que vencen pronto, semana por semana. Toca uno para ver el equipo.",
  planes:
    "Elige un tipo de equipo para ver cada cuánto le toca servicio. Toca un nivel para ver sus tareas y repuestos.",
};

export default function PreventivoMantenimiento() {
  const [datos, setDatos] = useState<(ListaDePlanes & { equipos: EquipoConPlan[] }) | null>(null);
  const [resumen, setResumen] = useState<ResumenPreventivo | null>(null);
  const [pestana, setPestana] = useState<"resumen" | "calendario" | "planes">("resumen");
  const [registrando, setRegistrando] = useState<EquipoConPlan | null>(null);
  // Si el registro viene de una orden completada, lo que ella decía; si no, nada.
  const [inicialDeRegistro, setInicialDeRegistro] = useState<ServicioInicial | null>(null);
  // El equipo cuyo panel está abierto: se guarda el id para pintar siempre lo último del servidor.
  const [viendo, setViendo] = useState<number | null>(null);
  // Lo que se está por anular (un servicio o una lectura) y el equipo al que se le está anotando una lectura.
  const [anulando, setAnulando] = useState<Pick<
    ComponentProps<typeof AnularRegistro>,
    "de" | "titulo" | "explicacion" | "anular"
  > | null>(null);
  const [anotando, setAnotando] = useState<EquipoConPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actualizando, setActualizando] = useState(false);
  const [elegido, setElegido] = useState<number | null>(null);
  const [nivel, setNivel] = useState<Nivel | null>(null);

  // Solo vale la última lectura pedida.
  const ultima = useRef(0);
  const cargar = useCallback(() => {
    const esta = ++ultima.current;
    setError(null);
    setActualizando(true);
    Promise.all([listarPlanes(), resumenPreventivo()])
      .then(([lista, resumen]) => {
        if (esta === ultima.current) {
          setDatos({ ...lista, equipos: resumen.equipos });
          setResumen(resumen);
          // Si el equipo salió de la lista (le quitaron el plan), su panel no debe reabrirse solo más tarde.
          setViendo((id) => (resumen.equipos.some((e) => e.equipo_id === id) ? id : null));
        }
      })
      .catch((e: unknown) => {
        if (esta === ultima.current) setError(e instanceof Error ? e.message : "Error");
      })
      .finally(() => {
        if (esta === ultima.current) setActualizando(false);
      });
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [cargar]);

  const { usuario } = useAuth();
  // Registrar un servicio: admin y operador (el servidor es la barrera real).
  // Escriben admin y operador con el módulo en «operar» (el servidor es la barrera real).
  const puede =
    usePuedeEscribir("mantenimiento") &&
    ["admin", "operador", "jefe_mantenimiento"].includes(usuario?.rol ?? "");
  // Qué formulario está abierto: uno nuevo (quizá para un tipo) o la edición del plan elegido.
  const [formulario, setFormulario] = useState<{ editar?: number; tipo?: string } | null>(null);
  const [quitando, setQuitando] = useState<number | null>(null);
  const abrirFormulario = (con: { editar?: number; tipo?: string }) => {
    marcarEditarPlanesVisto();
    setNivel(null);
    setFormulario(con);
  };

  const abrirRegistro = (equipo: EquipoConPlan, inicial?: ServicioInicial) => {
    setInicialDeRegistro(inicial ?? null);
    setRegistrando({ ...equipo });
  };
  const abrirPanelDeEquipo = (equipoId: number) => {
    marcarPanelDeEquipoVisto();
    marcarHistorialVisto();
    marcarLecturasVisto();
    setViendo(equipoId);
  };

  const plan = datos?.planes.find((p) => p.id === elegido) ?? datos?.planes[0];
  const suyos = datos?.equipos.filter((e) => e.plan_id === plan?.id) ?? [];
  const visto = datos?.equipos.find((e) => e.equipo_id === viendo);
  const planDelVisto = datos?.planes.find((p) => p.id === visto?.plan_id);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className={antetitulo}>Preventivo / {NOMBRE_DE_PESTANA[pestana]}</p>
          <h1 className="text-2xl font-semibold text-slate-900">{TITULO[pestana]}</h1>
          <p className="text-sm text-slate-600">{SUBTITULO[pestana]}</p>
        </div>
        {puede && pestana === "planes" && (
          <button
            type="button"
            disabled={!datos}
            onClick={() => abrirFormulario({})}
            className="flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#a3e635] px-4 text-sm font-semibold text-black hover:bg-[#bef264] disabled:opacity-50"
          >
            <Plus size={16} /> Nuevo plan
            {editarPlanesEsNuevo() && (
              <span className="rounded-full bg-[#0A1014] px-2 py-0.5 text-[10px] font-extrabold text-[#BADC1E]">
                Nuevo
              </span>
            )}
          </button>
        )}
      </header>

      <div
        role="tablist"
        aria-label="Preventivo"
        className="flex overflow-x-auto border-b border-slate-200 sm:gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={pestana === "resumen"}
          onClick={() => setPestana("resumen")}
          className={`${PESTANA} ${pestana === "resumen" ? "-mb-px border-b-2 border-[#BADC1E] text-slate-900" : "text-slate-500 hover:text-slate-800"}`}
        >
          Resumen
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pestana === "calendario"}
          onClick={() => {
            marcarCalendarioVisto();
            setPestana("calendario");
            // Lo que otra persona cambió (un plan, un equipo) se lee de nuevo al entrar.
            cargar();
          }}
          className={`${PESTANA} ${pestana === "calendario" ? "-mb-px border-b-2 border-[#BADC1E] text-slate-900" : "text-slate-500 hover:text-slate-800"}`}
        >
          Calendario
          {calendarioEsNuevo() && (
            <span className="rounded-full bg-[#BADC1E] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0A1014] sm:px-2">
              Nuevo
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pestana === "planes"}
          onClick={() => setPestana("planes")}
          className={`${PESTANA} ${pestana === "planes" ? "-mb-px border-b-2 border-[#BADC1E] text-slate-900" : "text-slate-500 hover:text-slate-800"}`}
        >
          Planes
          {datos && (
            <span className="rounded-full bg-slate-100 px-2 text-[11px] text-slate-600 max-sm:hidden">
              {datos.planes.length}
            </span>
          )}
          {preventivoEsNuevo() && (
            <span className="rounded-full bg-[#BADC1E] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0A1014] sm:px-2">
              Nuevo
            </span>
          )}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-700"
        >
          <span>No se pudieron cargar los planes. {error}</span>
          <button
            type="button"
            onClick={cargar}
            className="min-h-[44px] rounded-lg border border-red-300 bg-white px-4 font-semibold sm:min-h-9"
          >
            Reintentar
          </button>
        </div>
      )}
      {!datos && !error && <p className="text-sm text-slate-500">Cargando…</p>}

      {pestana === "calendario" && (
        <CalendarioPreventivoView
          version={resumen}
          puedeAbrir={(id) => datos?.equipos.some((e) => e.equipo_id === id) ?? false}
          onAbrirEquipo={(id) => {
            abrirPanelDeEquipo(id);
            // El panel se abre con lo que había y se corrige en cuanto llega la lectura nueva.
            cargar();
          }}
          esperar={actualizando}
          puede={puede}
          onRegistrar={(r) => {
            const e = datos?.equipos.find((x) => x.equipo_id === r.equipo_id);
            if (e) abrirRegistro(e, { nivel: r.nivel, paso: r.paso, hechoEn: r.cerrada_en });
          }}
        />
      )}

      {pestana === "planes" && datos && !plan && (
        <section className={`${caja} p-8 text-center`}>
          <h2 className="font-semibold text-slate-900">Todavía no hay planes</h2>
          <p className="mt-1 text-sm text-slate-600">
            {!puede
              ? "Los crea un administrador u operador."
              : datos.tiposSinPlan.length === 0
                ? "Crea uno con «Nuevo plan». Cada plan es para un tipo de equipo."
                : "Crea el primero con «Nuevo plan» o toca un tipo de equipo de abajo."}
          </p>
        </section>
      )}

      {pestana === "resumen" && resumen && (
        <ResumenPreventivoView
          resumen={resumen}
          puedeRegistrar={puede}
          onRegistrar={(e) => abrirRegistro(e)}
          onAbrir={(e) => abrirPanelDeEquipo(e.equipo_id)}
          onVerPlanes={() => setPestana("planes")}
        />
      )}

      {pestana === "planes" && datos && plan && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
          {/* Dos columnas recién desde `xl`: con el menú al lado, en 1024 px la tabla se cortaba. */}
          <nav
            aria-label="Planes por tipo de equipo"
            className="flex min-w-0 gap-2 overflow-x-auto pb-1 xl:flex-col xl:overflow-visible"
          >
            {datos.planes.map((p) => {
              const activo = p.id === plan.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-current={activo ? "true" : undefined}
                  onClick={() => setElegido(p.id)}
                  className={`flex max-w-[260px] shrink-0 items-center gap-3 rounded-xl border p-3 text-left ${
                    activo
                      ? "border-lime-700 bg-lime-100"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-[11px] font-extrabold text-lime-700">
                    {p.tipo_equipo.slice(0, 3)}
                  </span>
                  <span className="min-w-0">
                    <b className="block break-words text-sm text-slate-900">{p.tipo_equipo}</b>
                    <small className="text-[11px] text-slate-500">
                      {cantidad(p.equipos, "equipo", "equipos")} · cada {numero(p.intervalo)}{" "}
                      {unidadDe(p.medida)}
                    </small>
                  </span>
                </button>
              );
            })}
          </nav>
          <DetalleDelPlan
            key={plan.id}
            plan={plan}
            equipos={suyos}
            onAbrirNivel={setNivel}
            onEditar={puede ? () => abrirFormulario({ editar: plan.id }) : undefined}
            onQuitar={puede ? () => setQuitando(plan.id) : undefined}
          />
        </div>
      )}

      {pestana === "planes" && datos && datos.tiposSinPlan.length > 0 && (
        <section aria-label="Tipos sin plan" className={`${caja} p-4`}>
          <p className={antetitulo}>Tipos de equipo sin plan</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {datos.tiposSinPlan.map((t) => {
              const texto = `${t.tipo} · ${cantidad(t.equipos, "equipo", "equipos")}`;
              const tono =
                "max-w-full break-words rounded-lg bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800";
              return (
                <li key={t.tipo} className="max-w-full">
                  {puede ? (
                    <button
                      type="button"
                      aria-label={`Crear el plan de ${t.tipo}`}
                      onClick={() => abrirFormulario({ tipo: t.tipo })}
                      className={`${tono} flex min-h-[44px] items-center gap-1.5 text-left hover:bg-amber-100 sm:min-h-9`}
                    >
                      <Plus size={13} className="shrink-0" />
                      <span className="min-w-0 break-words">{texto}</span>
                    </button>
                  ) : (
                    <span className={`${tono} inline-block`}>{texto}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {plan && nivel && (
        <PanelDeNivel
          plan={plan}
          nivel={nivel}
          equipos={suyos}
          conAlmacen={datos?.con_almacen ?? false}
          onCerrar={() => setNivel(null)}
          onEditar={puede ? () => abrirFormulario({ editar: plan.id }) : undefined}
        />
      )}
      {pestana !== "planes" && visto && planDelVisto && (
        <PanelDeEquipo
          equipo={visto}
          plan={planDelVisto}
          conAlmacen={datos?.con_almacen ?? false}
          actualizando={actualizando}
          conFormulario={registrando !== null || anulando !== null || anotando !== null}
          onAnular={
            puede
              ? (s) =>
                  setAnulando({
                    de: visto.placa_codigo,
                    titulo: "Anular servicio",
                    explicacion: `MP${s.nivel} a ${numero(s.lectura)} ${unidadDe(s.medida)}, del ${fechaYHora(s.hecho_en)}. Deja de contar y la lectura que dejó también se anula. Queda en el historial con el motivo.`,
                    anular: (motivo) => anularServicio(s.id, motivo),
                  })
              : undefined
          }
          onAnotarLectura={puede ? () => setAnotando({ ...visto }) : undefined}
          onAnularLectura={
            puede
              ? (l) =>
                  setAnulando({
                    de: visto.placa_codigo,
                    titulo: "Anular lectura",
                    explicacion: `${numero(l.valor)} ${unidadDe(l.tipo)}, del ${fechaYHora(l.leido_en)}. Deja de contar como lectura del equipo. Queda en la lista con el motivo.`,
                    anular: (motivo) => anularLectura(visto.equipo_id, l.id, motivo),
                  })
              : undefined
          }
          // Si no se pudo volver a leer, lo que se ve puede estar atrasado.
          desactualizado={error !== null}
          onReintentar={cargar}
          onRegistrar={puede ? () => abrirRegistro(visto) : undefined}
          onCerrar={() => setViendo(null)}
        />
      )}
      {registrando && datos && (
        <RegistrarServicio
          equipo={registrando}
          unidad={registrando.medidor_del_equipo}
          inicial={inicialDeRegistro ?? undefined}
          plan={datos.planes.find((x) => x.id === registrando.plan_id)}
          onGuardado={() => {
            setRegistrando((abierta) => (abierta === registrando ? null : abierta));
            cargar();
          }}
          onRechazado={cargar}
          onCerrar={() => setRegistrando(null)}
        />
      )}
      {anulando && (
        <AnularRegistro
          {...anulando}
          onAnulado={() => {
            // La respuesta tardía de una ventana ya cerrada no cierra la que se abrió después.
            setAnulando((abierta) => (abierta === anulando ? null : abierta));
            cargar();
          }}
          onRechazado={cargar}
          onCerrar={() => setAnulando(null)}
        />
      )}
      {anotando && (
        <AnotarLectura
          equipo={anotando}
          onGuardado={() => {
            setAnotando((abierta) => (abierta === anotando ? null : abierta));
            cargar();
          }}
          onRechazado={cargar}
          onCerrar={() => setAnotando(null)}
        />
      )}
      {datos && formulario && (
        <FormularioPlan
          plan={datos.planes.find((p) => p.id === formulario.editar)}
          tipoInicial={formulario.tipo}
          tiposSinPlan={datos.tiposSinPlan.map((t) => t.tipo)}
          conAlmacen={datos.con_almacen}
          onGuardado={(id) => {
            setFormulario(null);
            setElegido(id);
            cargar();
          }}
          onRechazado={cargar}
          onCerrar={() => setFormulario(null)}
        />
      )}
      {datos?.planes
        .filter((p) => p.id === quitando)
        .map((p) => (
          <QuitarPlan
            key={p.id}
            plan={p}
            onQuitado={() => {
              setQuitando(null);
              cargar();
            }}
            onRechazado={cargar}
            onCerrar={() => setQuitando(null)}
          />
        ))}
    </div>
  );
}
