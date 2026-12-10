/** tests/mi-trabajo-cliente.test.ts
 *
 * La lógica de «Mi trabajo» (client/src/components/ordenes_trabajo/miTrabajo.ts): qué está pendiente y en qué
 * orden se le muestra al mecánico.
 */
import { describe, it, expect } from "vitest";

import {
  activoDe,
  pendientes,
  terminadas,
  type OrdenDeMiTrabajo,
} from "../client/src/components/ordenes_trabajo/miTrabajo";

const orden = (
  id: number,
  estado: OrdenDeMiTrabajo["estado"],
  prioridad: OrdenDeMiTrabajo["prioridad"] = "media"
): OrdenDeMiTrabajo => ({
  id,
  estado,
  prioridad,
  titulo: `OT ${id}`,
  descripcion: null,
  activo_texto: "Horno 4",
});

const todas = [
  orden(1, "abierta", "baja"),
  orden(2, "completada"),
  orden(3, "abierta", "urgente"),
  orden(4, "en_progreso", "baja"),
  orden(5, "cancelada"),
  orden(6, "abierta", "urgente"),
];

describe("Mi trabajo", () => {
  it("lo empezado va primero, después por prioridad y la más antigua", () => {
    expect(pendientes(todas).map((o) => o.id)).toEqual([4, 3, 6, 1]);
  });

  it("las terminadas son solo las completadas", () => {
    expect(terminadas(todas).map((o) => o.id)).toEqual([2]);
  });

  it("la unidad se nombra por la placa y si no, por el texto", () => {
    expect(activoDe({ ...orden(1, "abierta"), placa_codigo: "VOL-001" })).toBe("VOL-001");
    expect(activoDe(orden(1, "abierta"))).toBe("Horno 4");
    expect(activoDe({ ...orden(1, "abierta"), activo_texto: null })).toBe("Sin unidad");
  });
});
