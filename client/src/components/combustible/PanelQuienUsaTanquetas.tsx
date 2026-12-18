// client/src/components/combustible/PanelQuienUsaTanquetas.tsx
//
// «Quién usa tanquetas» (migración 0229): tres interruptores que la empresa enciende o apaga por perfil.
// Cushuro usa tanquetas en los volquetes de mina y la maquinaria de cantera, así que el conductor de ruta
// queda apagado y el de mina y el operario encendidos. Es solo para el administrador; el servidor también lo
// exige (GET y PUT /combustible/config/tanquetas).

import { useEffect, useState } from "react";

import { apiFetch } from "../../services/apiClient";
import { marcarNovedadVista, novedadVigente } from "../controlTv/novedad";

/** La etiqueta «Nuevo» de esta sección, 24 horas desde el primer clic (ver controlTv/novedad.ts). */
export const NOVEDAD_QUIEN_USA_TANQUETAS = "combustible-quien-usa-tanquetas-2026-12";

type Valores = {
  conductor_ruta: boolean;
  conductor_mina: boolean;
  operario: boolean;
};

const FILAS: { clave: keyof Valores; titulo: string; detalle: string }[] = [
  {
    clave: "conductor_ruta",
    titulo: "Conductor de ruta",
    detalle: "Carga en grifos. Enciéndelo solo si sus cargas salen de una tanqueta.",
  },
  {
    clave: "conductor_mina",
    titulo: "Conductor de mina",
    detalle: "Carga desde la tanqueta que le asignan y la lleva a mina o cantera.",
  },
  {
    clave: "operario",
    titulo: "Operario (maquinaria pesada)",
    detalle: "Carga desde la tanqueta de la maquinaria de cantera.",
  },
];

export default function PanelQuienUsaTanquetas() {
  const [valores, setValores] = useState<Valores | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [nuevo] = useState(() =>
    novedadVigente(Date.now(), undefined, NOVEDAD_QUIEN_USA_TANQUETAS)
  );

  useEffect(() => {
    let vigente = true;
    apiFetch("/api/erp/combustible/config/tanquetas")
      .then((r) => (r.ok ? r.json() : null))
      .then((cuerpo) => {
        if (vigente && cuerpo) setValores(cuerpo as Valores);
      })
      .catch(() => {
        if (vigente) setMensaje("No se pudo leer la configuración de tanquetas.");
      });
    return () => {
      vigente = false;
    };
  }, []);

  const guardar = async () => {
    if (!valores || guardando) return;
    marcarNovedadVista(Date.now(), undefined, NOVEDAD_QUIEN_USA_TANQUETAS);
    setGuardando(true);
    setMensaje(null);
    try {
      const res = await apiFetch("/api/erp/combustible/config/tanquetas", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(valores),
      });
      const cuerpo = await res.json().catch(() => null);
      if (!res.ok) {
        setMensaje(cuerpo?.error ?? cuerpo?.message ?? "No se pudo guardar.");
        return;
      }
      setValores(cuerpo as Valores);
      setMensaje("Guardado. Cada perfil lo ve en su próxima acción.");
    } catch {
      setMensaje("Sin señal: no se guardó. Vuelve a intentarlo con conexión.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section
      aria-labelledby="quien-usa-tanquetas"
      className="px-6 py-4 bg-slate-50 border-b shrink-0 space-y-3"
    >
      <div className="flex items-center gap-2">
        <h3 id="quien-usa-tanquetas" className="text-xs font-bold text-slate-700 uppercase">
          Quién usa tanquetas
        </h3>
        {nuevo && (
          <span className="rounded-full bg-[#BADC1E] px-2 py-0.5 text-[10px] font-extrabold text-[#0A1014]">
            Nuevo
          </span>
        )}
      </div>
      {!valores ? (
        <p className="text-sm text-slate-500">{mensaje ?? "Cargando…"}</p>
      ) : (
        <>
          <ul className="space-y-2">
            {FILAS.map((f) => (
              <li key={f.clave}>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4"
                    checked={valores[f.clave]}
                    onChange={(e) => {
                      setValores({ ...valores, [f.clave]: e.target.checked });
                      setMensaje(null);
                    }}
                  />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">{f.titulo}</span>
                    <span className="block text-xs text-slate-500">{f.detalle}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            {/* «Guardar tanquetas» y no «Guardar»: la ventana de alertas ya tiene su propio «Guardar», y con dos botones
                iguales los specs que buscan ese nombre exacto dejan de encontrar uno solo. */}
            <button
              type="button"
              onClick={guardar}
              disabled={guardando}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {guardando ? "Guardando…" : "Guardar tanquetas"}
            </button>
            {mensaje && <span className="text-xs text-slate-600">{mensaje}</span>}
          </div>
        </>
      )}
    </section>
  );
}
