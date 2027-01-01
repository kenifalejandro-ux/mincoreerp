// La unidad asignada en «Mi jornada» (#764): qué se le dice a quien llena según la unidad que eligió.
import { describe, expect, it } from "vitest";

import { avisoDeLaUnidad, motivoParaEnviar } from "../client/src/components/jornada/unidadAsignada";

const asignada = { equipo_id: 7, placa_codigo: "AKM-739" };

describe("avisoDeLaUnidad", () => {
  it("al líder no le dice que se avisa a su líder", () => {
    for (const [equipo, texto] of [
      ["9", ""],
      ["", "Volquete 5"],
    ]) {
      const a = avisoDeLaUnidad(asignada, equipo, texto, true)?.texto;
      expect(a).toContain("SSOMA");
      expect(a).toContain("oficina");
      expect(a).not.toContain("líder");
      expect(avisoDeLaUnidad(asignada, equipo, texto)?.texto).toContain("a tu líder");
    }
  });

  it("la unidad asignada: la confirma, sin aviso", () => {
    expect(avisoDeLaUnidad(asignada, "7", "")?.tipo).toBe("propia");
  });

  it("otra unidad: avisa a líder, SSOMA y oficina", () => {
    const a = avisoDeLaUnidad(asignada, "9", "");
    expect(a?.tipo).toBe("distinta");
    expect(a?.texto).toContain("AKM-739");
    expect(a?.texto).toMatch(/líder.*SSOMA.*oficina/);
  });

  it("una unidad que no está registrada: avisa que oficina debe crearla", () => {
    expect(avisoDeLaUnidad(asignada, "", "Volquete 5")?.tipo).toBe("sin_registrar");
    expect(avisoDeLaUnidad(null, "", "Volquete 5")?.tipo).toBe("sin_registrar");
  });

  it("sin unidad asignada y una unidad registrada elegida: nada que avisar", () => {
    expect(avisoDeLaUnidad(null, "9", "")).toBeNull();
  });

  it("sin elegir nada todavía: nada que decir", () => {
    expect(avisoDeLaUnidad(asignada, "", "  ")).toBeNull();
  });
});

describe("motivoParaEnviar", () => {
  it("viaja solo cuando hay aviso", () => {
    expect(motivoParaEnviar(true, asignada, "9", "", " Relevo de turno ")).toBe("Relevo de turno");
    expect(motivoParaEnviar(true, asignada, "7", "", "algo")).toBeUndefined();
  });

  it("sin motivo escrito no viaja nada", () => {
    expect(motivoParaEnviar(true, asignada, "9", "", "  ")).toBeUndefined();
  });

  it("sin maestro de unidades no hay con qué comparar", () => {
    expect(motivoParaEnviar(false, asignada, "9", "", "algo")).toBeUndefined();
  });
});
