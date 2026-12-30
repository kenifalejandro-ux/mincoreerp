// client/src/components/iperc/aspectoDeChips.ts
//
// El ícono y el color de cada área y de cada perfil en la lista de línea base (#832). El área la escribe cada empresa en
// Mantenimiento, así que se reconoce por una palabra de su nombre; la que no se reconoce lleva el ícono de lugar. No se
// usan verde, ámbar ni rojo: son los colores del estado (aprobado, borrador, rechazado). Aquí va solo el nombre del
// ícono, sin importar los dibujos (están en PiezasIperc): así las pruebas del servidor lo leen sin las librerías de client.

export type NombreDeIcono =
  | "Building2"
  | "Factory"
  | "Flame"
  | "Fuel"
  | "HardHat"
  | "MapPin"
  | "Mountain"
  | "Package"
  | "Pickaxe"
  | "Route"
  | "ShieldCheck"
  | "Tractor"
  | "Truck"
  | "User"
  | "Users"
  | "Wrench";

export interface Aspecto {
  icono: NombreDeIcono;
  color: string;
}

const GRIS = "bg-slate-100 text-slate-700";
const CELESTE = "bg-sky-100 text-sky-800";
const AZUL = "bg-indigo-100 text-indigo-800";
const MORADO = "bg-violet-100 text-violet-800";
const NARANJA = "bg-orange-100 text-orange-800";
const TURQUESA = "bg-teal-100 text-teal-800";
const ROSADO = "bg-pink-100 text-pink-800";
const TIERRA = "bg-stone-200 text-stone-800";
const LIMA = "bg-[#BADC1E]/30 text-[#33400A]";

/** En orden: gana la primera que calza («Transporte mina» es transporte). Sin tildes y en minúsculas. */
const POR_PALABRA: [RegExp, Aspecto][] = [
  [/taller|mantenimiento|mecanic/, { icono: "Wrench", color: MORADO }],
  [/transporte|carga|volquete|acarreo/, { icono: "Truck", color: CELESTE }],
  [/ruta|carretera|via\b/, { icono: "Route", color: AZUL }],
  [/horno|calcinacion/, { icono: "Flame", color: NARANJA }],
  [/produccion|planta|chancad/, { icono: "Factory", color: TURQUESA }],
  [/cantera|tajo|frente/, { icono: "Mountain", color: TIERRA }],
  [/mina|perforacion|voladura/, { icono: "Pickaxe", color: NARANJA }],
  [/almacen|deposito|logistica/, { icono: "Package", color: ROSADO }],
  [/grifo|combustible|surtidor/, { icono: "Fuel", color: ROSADO }],
  [/seguridad|ssoma/, { icono: "ShieldCheck", color: LIMA }],
  [/oficina|administra|campamento/, { icono: "Building2", color: AZUL }],
];

export function aspectoDelArea(area: string | null): Aspecto {
  const nombre = (area ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    POR_PALABRA.find(([palabra]) => palabra.test(nombre))?.[1] ?? { icono: "MapPin", color: GRIS }
  );
}

const POR_PERFIL: Record<string, Aspecto> = {
  todos: { icono: "Users", color: LIMA },
  conductor_mina: { icono: "Truck", color: CELESTE },
  leader_mina: { icono: "HardHat", color: NARANJA },
  conductor_ruta: { icono: "Route", color: AZUL },
  operario: { icono: "Tractor", color: TURQUESA },
  mecanico: { icono: "Wrench", color: MORADO },
};
export const aspectoDelPerfil = (id: string): Aspecto =>
  POR_PERFIL[id] ?? { icono: "User", color: GRIS };
