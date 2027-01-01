// client/src/components/combustible/CeldasDeBoleta.tsx
//
// Cómo se escriben «qué se compró» y el total de una boleta, igual en el ERP y en «Gestión de operaciones».
import { LITROS_POR_GALON, soles, type Boleta } from "./comprasRutaBoleta";

const ETIQUETA_COMBUSTIBLE: Record<string, string> = {
  diesel_b5: "Diésel B5",
  gasolina_90: "Gasolina 90",
  glp: "GLP",
};

export function QueSeCompro({ b }: { b: Boleta }) {
  return (
    <>
      {b.combustible && (
        <span className="block">
          {ETIQUETA_COMBUSTIBLE[b.combustible.tipo_combustible ?? ""] ?? "Combustible"}:{" "}
          {b.combustible.galones.toLocaleString("es-PE")} {b.combustible.unidad}
          <span className="text-xs text-slate-400">
            {" "}
            (≈{" "}
            {(b.combustible.unidad === "L"
              ? b.combustible.galones / LITROS_POR_GALON
              : b.combustible.galones * LITROS_POR_GALON
            ).toLocaleString("es-PE", { maximumFractionDigits: 1 })}{" "}
            {b.combustible.unidad === "L" ? "gal" : "L"})
          </span>{" "}
          a {soles(b.combustible.costo_unitario)}
        </span>
      )}
      {b.urea && (
        <span className="block">
          Urea:{" "}
          {b.urea.lineas
            .map((l) => `${l.cantidad_bultos}× ${l.nombre ?? l.presentacion}`)
            .join(" + ")}{" "}
          ({b.urea.litros.toLocaleString("es-PE")} L)
        </span>
      )}
    </>
  );
}

export function TotalDeBoleta({ b }: { b: Boleta }) {
  return (
    <>
      {soles(b.total_sistema)}
      {b.diferencia !== null && Math.abs(b.diferencia) > 0.1 && (
        <span className="mt-1 block text-xs text-amber-600" title={b.motivo_descuadre ?? undefined}>
          Papel: {soles(b.total_boleta ?? 0)} (dif. {soles(Math.abs(b.diferencia))})
        </span>
      )}
    </>
  );
}
