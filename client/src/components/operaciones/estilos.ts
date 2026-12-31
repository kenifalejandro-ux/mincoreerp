// client/src/components/operaciones/estilos.ts
//
// Las clases con las que las pantallas de «Gestión de operaciones» se ven como la maqueta: rótulos chicos en mayúsculas,
// campos blancos sobre el fondo gris, una tarjeta por tabla y la cabecera gris.

export const CLASE_ROTULO =
  "flex flex-col gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-500";

export const CLASE_CAMPO =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal normal-case tracking-normal text-slate-700 outline-none focus:border-[#84a11a]";

export const CLASE_BOTON =
  "flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";

export const CLASE_TARJETA = "overflow-hidden rounded-xl border border-slate-200 bg-white";

export const CLASE_CABECERA =
  "bg-slate-50 text-left text-[10px] font-bold uppercase tracking-widest text-slate-500";

export const CLASE_FILA = "border-t border-slate-200 align-top";

/** Las columnas que la maqueta solo muestra en pantallas muy anchas. */
export const SOLO_PANTALLA_ANCHA = "hidden min-[1701px]:table-cell";
/** Lo que reemplaza a esas columnas en una laptop, para no perder el dato. */
export const SOLO_SIN_PANTALLA_ANCHA = "min-[1701px]:hidden";
