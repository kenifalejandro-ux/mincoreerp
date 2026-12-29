// client/src/components/mantenimiento/JornadasMantenimiento.tsx
//
// «Jornadas» del ecosistema (#774): por día, quién llenó qué (fatiga, checklist, IPERC, salida) y su PDF único.
// SSOMA y el administrador ven a todos; el líder, lo suyo y lo de su equipo (lo decide el servidor). Se
// actualiza sola.
import { Download } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { bajarPdf } from "./mantenimientoApi";
import { useAuth } from "../../context/AuthContext";
import { tieneModulo } from "../../modules/tieneModulo";
import { useEnVivo } from "../comunes/useEnVivo";
import { diaEnLima } from "../jornada/jornadaAcceso";
import {
  CHIP_DE_RESUMEN,
  EVENTOS_DE_JORNADA,
  leerJornadas,
  lineasDelResumen,
  NADA_POR_ENVIAR,
  type JornadaDelDia,
} from "../jornada/resumenDeJornada";

export default function JornadasMantenimiento() {
  const { usuario } = useAuth();
  const [fecha, setFecha] = useState(() => diaEnLima(new Date()));
  // Con la fecha a la que corresponde: al cambiar de día no se muestra la lista del anterior.
  const [leido, setLeido] = useState<{ fecha: string; filas: JornadaDelDia[] | null } | null>(null);
  const [problema, setProblema] = useState<string | null>(null);

  const recargar = useCallback(
    () =>
      leerJornadas(fecha).then((filas) => {
        // Un fallo al repasar no borra lo que ya se ve.
        setLeido((antes) => (filas || antes?.fecha !== fecha ? { fecha, filas } : antes));
      }),
    [fecha]
  );
  useEffect(() => {
    let vigente = true;
    void leerJornadas(fecha).then((filas) => {
      if (vigente) setLeido({ fecha, filas });
    });
    return () => {
      vigente = false;
    };
  }, [fecha]);
  useEnVivo(EVENTOS_DE_JORNADA, recargar);

  const actual = leido?.fecha === fecha ? leido : null;
  const con = {
    fatiga: tieneModulo(usuario, "fatiga"),
    checklists: tieneModulo(usuario, "checklists"),
    iperc: tieneModulo(usuario, "iperc"),
  };

  const descargar = async (j: JornadaDelDia) => {
    setProblema(null);
    try {
      await bajarPdf(
        `/api/erp/jornada/pdf?fecha=${fecha}&usuarioId=${j.usuario_id}`,
        `jornada-${fecha}-${j.usuario_nombre}.pdf`
      );
    } catch (e) {
      setProblema(e instanceof Error ? e.message : "No se pudo descargar el PDF.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Jornadas</h1>
          <p className="text-sm text-slate-500">
            Lo que llenó cada persona en el día y su resumen en PDF.
          </p>
        </div>
        <label className="text-sm font-semibold text-slate-600">
          Día
          <input
            type="date"
            value={fecha}
            max={diaEnLima(new Date())}
            onChange={(e) => e.target.value && setFecha(e.target.value)}
            className="mt-1 block min-h-[44px] rounded-xl border border-slate-300 bg-white px-3"
          />
        </label>
      </div>

      {problema && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900">
          {problema}
        </p>
      )}

      {!actual ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : !actual.filas ? (
        <p role="alert" className="text-sm text-red-700">
          No se pudieron leer las jornadas.
        </p>
      ) : actual.filas.length === 0 ? (
        <p className="text-sm text-slate-500">Nadie ha registrado nada en este día.</p>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {actual.filas.map((j) => (
            <li
              key={j.usuario_id}
              aria-label={j.usuario_nombre}
              className="flex flex-wrap items-center gap-3 px-4 py-3"
            >
              <b className="w-full text-slate-900 sm:w-48">{j.usuario_nombre}</b>
              <div className="flex flex-1 flex-wrap gap-2">
                {lineasDelResumen({
                  jornada: j,
                  porEnviar: NADA_POR_ENVIAR,
                  propio: false,
                  con,
                  // La salida se calcula con el día que se está mirando.
                  ahora: new Date(`${fecha}T12:00:00-05:00`),
                }).map((l) => (
                  <span
                    key={l.clave}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold ${CHIP_DE_RESUMEN[l.color]}`}
                  >
                    {l.titulo}: {l.texto}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void descargar(j)}
                className="flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-800"
              >
                <Download size={16} aria-hidden />
                Resumen en PDF
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
