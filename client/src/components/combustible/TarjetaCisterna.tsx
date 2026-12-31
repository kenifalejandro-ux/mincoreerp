// La tarjeta de una cisterna con saldo: el dibujo con lo que queda, de dónde viene, adónde fue lo que
// llegó y sus movimientos. La usan la pestaña «Cisternas» y el panel de detalle de «Gestión de operaciones».
import CisternaAcostada from "./CisternaAcostada";
import type { CisternaConSaldo, CisternaDeLista } from "./cisternasTipos";
import {
  detalleDelMovimiento,
  diferenciaConElDocumento,
  lineasDeOrigen,
  renglonesDelDesglose,
  textoDelMovimiento,
  totalEntregado,
} from "./desgloseCisterna";
import {
  diasConSaldo,
  estadoDelPlazo,
  porcentajeDelNivel,
  textoDelPlazo,
  type EstadoDelPlazo,
} from "./nivelCisterna";

const formatear = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 3 });

const CHIP_PLAZO: Record<EstadoDelPlazo, string> = {
  sin_plazo: "text-[#94a3b8]",
  en_plazo: "text-cyan-300",
  por_vencer: "text-amber-300",
  vencido: "text-red-400",
};

export default function TarjetaCisterna({
  c,
  puedeRepartir,
  onRepartir,
  sinCabecera = false,
}: {
  c: CisternaDeLista;
  puedeRepartir: boolean;
  onRepartir: (c: CisternaConSaldo) => void;
  /** En el panel de detalle el proveedor y la recepción ya van arriba. */
  sinCabecera?: boolean;
}) {
  const saldo = Number(c.saldo);
  const inicial = Number(c.cantidad);
  const pct = porcentajeDelNivel(saldo, inicial);
  const dias = diasConSaldo(c.recibido_en);
  const plazo = estadoDelPlazo(dias, c.plazo_dias);
  const desglose = renglonesDelDesglose(c);
  const origen = lineasDeOrigen(c);
  const diferencia = diferenciaConElDocumento(c);
  const movimientos = c.movimientos ?? [];
  return (
    <article className="bg-[#192526] border border-[#2a2e37] rounded-lg p-4 sm:p-6 shadow-lg flex flex-col gap-4">
      {!sinCabecera && (
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold text-white">{c.proveedor ?? "Sin proveedor"}</h2>
          <p className="text-[11px] font-mono text-[#94a3b8]">
            Recepción #{c.recepcion_id} · {new Date(c.recibido_en).toLocaleDateString("es-PE")} ·
            tanque {c.tanque_codigo}
          </p>
        </header>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-6">
        <div className="flex flex-col gap-4">
          <div className="flex justify-center">
            <CisternaAcostada
              pct={pct}
              plazo={plazo}
              descripcion={`Cisterna de ${c.proveedor ?? "proveedor sin nombre"}: ${formatear(saldo)} de ${formatear(inicial)} ${c.unidad}`}
            />
          </div>
          <div className="bg-[#0D1719] border border-[#334155] rounded px-4 py-3 text-center">
            <div className="text-[10px] text-[#94a3b8] font-bold uppercase mb-1">
              Queda de lo que sobró
            </div>
            <div className="font-mono text-2xl font-bold tracking-tight flex items-baseline justify-center gap-1 text-white">
              <span>{formatear(saldo)}</span>
              <span className="text-xs text-[#94a3b8]">
                / {formatear(inicial)} {c.unidad}
              </span>
            </div>
            <p className="text-xs font-mono text-[#94a3b8]">{pct.toFixed(0)} %</p>
            <p className={`mt-1 text-xs ${CHIP_PLAZO[plazo]}`}>
              {textoDelPlazo(dias, c.plazo_dias, plazo)}
            </p>
          </div>
          {puedeRepartir && (
            <button
              type="button"
              onClick={() => onRepartir(c)}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold transition-all active:scale-95 bg-[#a3e635] text-black hover:bg-[#bef264] border border-[#65a30d]"
            >
              Repartir
            </button>
          )}
        </div>
        <div className="flex flex-col gap-5">
          {origen.length > 0 && (
            <section aria-label="Origen de la cisterna">
              <h3 className="text-[10px] text-[#94a3b8] font-bold uppercase mb-2">
                De dónde viene
              </h3>
              <dl className="space-y-1 text-xs text-[#e2e8f0]">
                {origen.map((l) => (
                  <div key={l.etiqueta} className="flex justify-between gap-3">
                    <dt className="text-[#94a3b8]">{l.etiqueta}</dt>
                    <dd className="text-right">{l.valor}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {desglose.length > 0 && (
            <section aria-label="Adónde fue lo que llegó">
              <h3 className="text-[10px] text-[#94a3b8] font-bold uppercase mb-2">
                Adónde fue lo que llegó · {formatear(totalEntregado(c))} {c.unidad}
              </h3>
              <ul className="space-y-1">
                {desglose.map((r) => (
                  <li
                    key={r.clave}
                    className={`flex justify-between gap-3 text-xs ${
                      r.enCisterna ? "text-cyan-300 font-semibold" : "text-[#e2e8f0]"
                    }`}
                  >
                    <span>{r.texto}</span>
                    <span className="font-mono shrink-0">
                      {formatear(r.cantidad)} {c.unidad}
                    </span>
                  </li>
                ))}
              </ul>
              {diferencia && (
                <p
                  className={`mt-2 text-xs ${diferencia.fuera ? "text-red-400 font-semibold" : "text-[#94a3b8]"}`}
                >
                  {diferencia.texto}
                  {diferencia.fuera ? " · pasa la tolerancia" : ""}
                </p>
              )}
            </section>
          )}
          <section aria-label="Movimientos de esta cisterna">
            <h3 className="text-[10px] text-[#94a3b8] font-bold uppercase mb-2">
              Movimientos de la cisterna
            </h3>
            {movimientos.length === 0 ? (
              <p className="text-xs text-[#94a3b8]">Todavía no salió nada de esta cisterna.</p>
            ) : (
              <table className="w-full text-xs text-[#e2e8f0]">
                <thead>
                  <tr className="text-left text-[10px] uppercase text-[#94a3b8]">
                    <th className="pb-1 font-bold">Movimiento</th>
                    <th className="pb-1 font-bold text-right">Cantidad</th>
                    <th className="pb-1 font-bold text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {movimientos.map((m, i) => (
                    <tr key={`${m.tipo}-${i}`} className="border-t border-[#2a2e37]">
                      <td className="py-1 pr-2">
                        {textoDelMovimiento(m)}
                        <span className="block text-[10px] text-[#64748b]">
                          {new Date(m.fecha).toLocaleDateString("es-PE")}
                          {detalleDelMovimiento(m) ? ` · ${detalleDelMovimiento(m)}` : ""}
                        </span>
                      </td>
                      <td
                        className={`py-1 text-right font-mono ${
                          m.tipo === "entrada" ? "text-cyan-300" : ""
                        }`}
                      >
                        {m.tipo === "entrada" ? "+" : "−"}
                        {formatear(Number(m.cantidad))}
                      </td>
                      <td className="py-1 text-right font-mono">{formatear(m.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </article>
  );
}
