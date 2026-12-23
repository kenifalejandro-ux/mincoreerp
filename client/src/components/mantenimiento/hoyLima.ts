// client/src/components/mantenimiento/hoyLima.ts
//
// El día de hoy en Lima (AAAA-MM-DD): el rango por defecto de los resúmenes en PDF.
export const hoyLima = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
