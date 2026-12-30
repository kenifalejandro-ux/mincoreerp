// client/src/components/iperc/formatoIperc.ts
//
// El formato de los ecosistemas (Gestión de mantenimiento, de proveedores) para la pantalla de IPERC (#860): así, cuando
// exista el de SSOMA, se mueve entera.
/** `relative`: sin él, los textos solo para lectores de pantalla de la tabla ensanchan la página en el celular. */
export const caja =
  "relative min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm";
export const cabecera =
  "px-4 py-2.5 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500";
export const celda = "px-4 py-3 align-middle text-sm text-slate-700";
export const botonPrincipal =
  "flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#BADC1E] px-4 text-sm font-semibold text-[#0A1014] hover:brightness-95 disabled:opacity-50 sm:min-h-10";
export const botonSecundario =
  "flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-10";
/** Los botones de una fila de la lista. */
export const botonDeFila =
  "inline-flex min-h-[44px] items-center gap-1 rounded-lg border bg-white px-3 text-xs font-semibold sm:min-h-9";
export const campo =
  "min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none sm:min-h-10";
export const etiqueta = "text-xs font-semibold text-slate-600";
