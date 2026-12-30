// client/src/components/iperc/IpercView.tsx
//
// La pantalla de IPERC de escritorio, ordenada por tipo (#860) y con el formato de los ecosistemas:
//   · IPERC continuo: lo que llenó cada trabajador, qué se le muestra al llenar y cuándo puede salir el conductor.
//   · IPERC de línea base: las tareas con sus peligros.
//   · IPERC específico: su propia lista.
// La usan el menú del ERP (IpercEntrada) y Gestión de mantenimiento (IpercDelEquipo).
import { useCallback, useEffect, useState, type ReactNode } from "react";

import ComoSeLlena from "./ComoSeLlena";
import { EVENTOS_DE_LINEA_BASE } from "./ipercCelular";
import LineasBase, { type LineaBase } from "./LineasBase";
import { comoSeLlenaEsNuevo, marcarComoSeLlenaVisto } from "./novedadComoSeLlena";
import { especificoEsNuevo, marcarEspecificoVisto } from "./novedadPorTipo";
import { marcarReglasVistas, reglasEsNuevo } from "./novedadReglas";
import { Pestanas, type PestanaDeIperc } from "./PiezasIperc";
import RegistrosDeIperc from "./RegistrosDeIperc";
import ReglasDeSalida from "./ReglasDeSalida";
import { useAuth } from "../../context/AuthContext";
import { esLider } from "../../modules/rolesDeLider";
import { apiFetch } from "../../services/apiClient";
import { useEnVivo } from "../comunes/useEnVivo";
import { usePuedeEscribir } from "../comunes/usePuedeEscribir";

type Tipo = "continuo" | "base" | "especifico" | "ordenes";
type DelContinuo = "registros" | "llenado" | "salida";

const ENCABEZADO: Record<Tipo, { titulo: string; detalle: string }> = {
  continuo: {
    titulo: "IPERC continuo",
    detalle: "El que llena cada trabajador antes de empezar su tarea.",
  },
  base: {
    titulo: "IPERC de línea base",
    detalle:
      "Las tareas con sus peligros y controles. Las aprobadas son las que el trabajador elige en su IPERC continuo.",
  },
  especifico: {
    titulo: "IPERC específico",
    detalle: "El de una tarea puntual, que no es de todos los días.",
  },
  ordenes: {
    titulo: "Por orden de trabajo",
    detalle: "Qué órdenes de trabajo tienen su IPERC.",
  },
};

/** `porOrden`: la pestaña «Por orden de trabajo», que solo existe dentro de Gestión de mantenimiento. */
export default function IpercView({ porOrden }: { porOrden?: ReactNode }) {
  const { usuario } = useAuth();
  const puedeEscribir = usePuedeEscribir("iperc");
  // El líder y el supervisor SSOMA operan IPERC (#771: el líder llena el suyo, SSOMA arma las líneas base) pero en esta
  // pantalla no arman un IPERC a mano ni lo borran: eso es de la oficina. SSOMA sí crea y aprueba líneas base.
  const rolDeCampo =
    esLider(usuario?.rol) ||
    usuario?.rol === "supervisor_ssoma" ||
    usuario?.rol === "conductor_mina";
  const puedeCrear = puedeEscribir && !rolDeCampo;
  // «Qué se llena» (#837) la usan SSOMA y el administrador. «Salida del conductor» (#817): la cambia el administrador y
  // SSOMA la mira.
  const veReglas = usuario?.rol === "admin" || usuario?.rol === "supervisor_ssoma";

  const [tipo, setTipo] = useState<Tipo>("continuo");
  const [delContinuo, setDelContinuo] = useState<DelContinuo>("registros");
  const [lineasBase, setLineasBase] = useState<LineaBase[] | null>(null);

  const cargarLineasBase = useCallback(async () => {
    const res = await apiFetch("/api/erp/iperc/lineas-base?page=1&pageSize=50");
    if (!res.ok) return setLineasBase((antes) => antes ?? []);
    const body = await res.json();
    setLineasBase(Array.isArray(body.data) ? body.data : []);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargarLineasBase();
  }, [cargarLineasBase]);
  useEnVivo(EVENTOS_DE_LINEA_BASE, cargarLineasBase);

  const pestanas: PestanaDeIperc<Tipo>[] = [
    { id: "continuo", texto: "IPERC continuo" },
    { id: "base", texto: "IPERC de línea base" },
    { id: "especifico", texto: "IPERC específico", nuevo: especificoEsNuevo() },
  ];
  if (porOrden) pestanas.push({ id: "ordenes", texto: "Por orden de trabajo" });

  const cargando = <p className="py-8 text-center text-sm text-slate-500">Cargando…</p>;

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
          Seguridad / IPERC
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">{ENCABEZADO[tipo].titulo}</h1>
        <p className="mt-1 text-sm text-slate-600">{ENCABEZADO[tipo].detalle}</p>
      </header>

      <Pestanas
        principal
        nombre="Tipo de IPERC"
        pestanas={pestanas}
        activa={tipo}
        onElegir={(id) => {
          if (id === "especifico") marcarEspecificoVisto();
          setTipo(id);
        }}
      />

      {tipo === "continuo" && (
        <>
          {veReglas && (
            <Pestanas
              nombre="IPERC continuo"
              pestanas={[
                { id: "registros", texto: "Registros" },
                { id: "llenado", texto: "Qué se llena", nuevo: comoSeLlenaEsNuevo() },
                { id: "salida", texto: "Salida del conductor", nuevo: reglasEsNuevo() },
              ]}
              activa={delContinuo}
              onElegir={(id: DelContinuo) => {
                if (id === "llenado") marcarComoSeLlenaVisto();
                if (id === "salida") marcarReglasVistas();
                setDelContinuo(id);
              }}
            />
          )}
          {delContinuo === "registros" && (
            <RegistrosDeIperc
              tipo="continuo"
              puedeEscribir={puedeEscribir}
              puedeCrear={puedeCrear}
            />
          )}
          {delContinuo === "llenado" &&
            (lineasBase === null ? (
              cargando
            ) : (
              <ComoSeLlena
                lineasBase={lineasBase}
                puedeEditar={puedeEscribir}
                onCambio={cargarLineasBase}
              />
            ))}
          {delContinuo === "salida" && (
            <ReglasDeSalida puedeEditar={usuario?.rol === "admin" && puedeEscribir} />
          )}
        </>
      )}

      {tipo === "base" &&
        (lineasBase === null ? (
          cargando
        ) : (
          <LineasBase
            lineasBase={lineasBase}
            puedeArmar={puedeEscribir && (!rolDeCampo || usuario?.rol === "supervisor_ssoma")}
            puedeCorregir={veReglas && puedeEscribir}
            puedeEliminar={puedeCrear}
            onCambio={cargarLineasBase}
          />
        ))}

      {tipo === "especifico" && (
        <RegistrosDeIperc
          key="especifico"
          tipo="especifico"
          puedeEscribir={puedeEscribir}
          puedeCrear={puedeCrear}
        />
      )}

      {tipo === "ordenes" && porOrden}
    </div>
  );
}
