import { describe, expect, it } from "vitest";

import {
  estadoVisible,
  quienAtiende,
  unidadVisible,
  type OrdenDeMiEquipo,
} from "../client/src/components/ordenes_trabajo/ordenesDeMiEquipo";

const base: OrdenDeMiEquipo = {
  id: 1,
  titulo: "Frenos",
  placa_codigo: "MIN-001",
  activo_texto: null,
  estado: "en_progreso",
  asignado_a_nombre: "Ana",
  taller_externo: null,
  espera_motivo: "Falta repuesto",
  origen: "checklist",
};

describe("órdenes de conductor y líder", () => {
  it("muestra estado, unidad y el mecánico o taller que atiende", () => {
    expect(estadoVisible.en_progreso).toBe("En progreso");
    expect(unidadVisible(base)).toBe("MIN-001");
    expect(quienAtiende(base)).toBe("Ana");
    expect(quienAtiende({ ...base, asignado_a_nombre: null, taller_externo: "Taller Norte" })).toBe(
      "Taller Norte"
    );
  });

  it("usa textos seguros cuando no hay unidad ni asignación", () => {
    expect(unidadVisible({ ...base, placa_codigo: null, activo_texto: null })).toBe("Sin unidad");
    expect(quienAtiende({ ...base, asignado_a_nombre: null, taller_externo: null })).toBe(
      "Sin asignar"
    );
  });
});
