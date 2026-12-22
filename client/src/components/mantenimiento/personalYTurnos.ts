// client/src/components/mantenimiento/personalYTurnos.ts
//
// Qué personas se muestran al asignar turnos, sin React. Por defecto el personal del flujo de mina (conductores y
// líderes); «ver todo el personal» abre la lista completa para las empresas que reparten turnos de otra forma.
import { ROLES_DE_LIDER } from "../../modules/rolesDeLider";

/** Lo único que esta lógica mira de una persona (así no arrastra la API del cliente a quien la importe). */
interface PersonaMinima {
  rol: string;
  turno_id: number | null;
}

/** Los perfiles del flujo de mina: los que se muestran sin pedirlo. */
export const ROLES_CON_TURNO_POR_DEFECTO: readonly string[] = ["conductor_mina", ...ROLES_DE_LIDER];

export function personalAMostrar<T extends PersonaMinima>(
  personal: readonly T[],
  verTodo: boolean
): T[] {
  return verTodo
    ? [...personal]
    : personal.filter((p) => ROLES_CON_TURNO_POR_DEFECTO.includes(p.rol));
}

/** Cuántas personas hay fuera de la lista por defecto (lo que «ver todo» agregaría). */
export function personasOcultas(personal: readonly PersonaMinima[]): number {
  return personal.filter((p) => !ROLES_CON_TURNO_POR_DEFECTO.includes(p.rol)).length;
}

/** Cuántas personas de la lista no tienen turno todavía. */
export function sinTurno(personal: readonly PersonaMinima[]): number {
  return personal.filter((p) => p.turno_id === null).length;
}
