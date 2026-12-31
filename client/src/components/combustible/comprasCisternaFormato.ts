// Cómo se escriben y de qué color van las compras de cisterna en «Gestión de operaciones».
import type { EstadoDeCompra } from "./comprasCisternaTipos";
import type { Tono } from "../operaciones/Insignia";

export const TONO_DE_COMPRA: Record<EstadoDeCompra, Tono> = {
  registrada: "neutro",
  por_llegar: "info",
  recibida: "bien",
  anulada: "mal",
};

/** dd/mm/aaaa, como en el resto de Operaciones. */
export const fechaCorta = (iso: string) =>
  new Date(iso).toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Una fecha AAAA-MM-DD, sin que la zona del navegador la corra de día. */
export const fechaDeDia = (dia: string) => fechaCorta(`${dia}T00:00:00`);

export const cantidadDe = (n: string | number) =>
  Number(n).toLocaleString("es-PE", { maximumFractionDigits: 3 });
