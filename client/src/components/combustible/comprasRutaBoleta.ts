// client/src/components/combustible/comprasRutaBoleta.ts
//
// Una boleta de compra en ruta: lo que devuelve el servidor y cómo se escribe, igual en el ERP y en «Gestión de
// operaciones».
export const LITROS_POR_GALON = 3.785411784;

export interface Boleta {
  clave: string;
  despachado_en: string;
  proveedor: string | null;
  /** El grifo se escribió a mano ("Otros"), no es un proveedor del catálogo. */
  proveedor_no_registrado?: boolean;
  placa_codigo: string | null;
  registrado_por: string | null;
  comprobante_tipo: string;
  comprobante_numero: string;
  combustible: {
    id: number;
    tipo_combustible: string | null;
    galones: number;
    unidad: "gal" | "L";
    costo_unitario: number;
    total: number;
  } | null;
  urea: {
    id: number;
    litros: number;
    total: number;
    lineas: { nombre: string | null; presentacion: string; cantidad_bultos: number }[];
  } | null;
  total_sistema: number;
  total_boleta: number | null;
  diferencia: number | null;
  motivo_descuadre: string | null;
  con_foto: number;
  despachos: number;
  foto_de: { id: number; producto: "combustible" | "urea" } | null;
}

export type ProductoDelHistorial = "todas" | "combustible" | "urea";
export const PESTANAS_PRODUCTO: { valor: ProductoDelHistorial; etiqueta: string }[] = [
  { valor: "todas", etiqueta: "Todas" },
  { valor: "combustible", etiqueta: "Combustible" },
  { valor: "urea", etiqueta: "Urea" },
];

export const soles = (n: number) =>
  `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const urlDeLaFoto = (b: Boleta): string | null => {
  if (!b.foto_de) return null;
  return b.foto_de.producto === "urea"
    ? `/api/erp/combustible/urea/compras/${b.foto_de.id}/comprobante`
    : `/api/erp/combustible/despachos/${b.foto_de.id}/comprobante`;
};
