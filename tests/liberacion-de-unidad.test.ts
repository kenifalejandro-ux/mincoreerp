import { describe, expect, it } from "vitest";

import {
  estadoDeLiberacion,
  puedeLiberar,
} from "../client/src/components/ordenes_trabajo/liberacion";

const completada = { estado: "completada", requiere_liberacion: true };

describe("liberación de la unidad en la pantalla", () => {
  it("sin la regla al completar, o sin completar, no hay nada que liberar", () => {
    expect(estadoDeLiberacion({ estado: "completada" }).tipo).toBe("ninguna");
    expect(estadoDeLiberacion({ estado: "completada", requiere_liberacion: false }).tipo).toBe(
      "ninguna"
    );
    expect(estadoDeLiberacion({ estado: "en_progreso", requiere_liberacion: true }).tipo).toBe(
      "ninguna"
    );
  });

  it("con la conformidad pendiente primero espera al jefe; después le toca al líder", () => {
    const espera = { ...completada, requiere_conformidad: true, conformidad_en: null };
    expect(estadoDeLiberacion(espera).tipo).toBe("espera_conformidad");
    expect(estadoDeLiberacion({ ...espera, conformidad_en: "hoy" }).tipo).toBe("por_liberar");
    expect(estadoDeLiberacion(completada).tipo).toBe("por_liberar");
  });

  it("liberada dice quién y cuándo", () => {
    expect(
      estadoDeLiberacion({ ...completada, liberada_en: "hoy", liberada_por_nombre: "Líder Uno" })
    ).toEqual({ tipo: "liberada", por: "Líder Uno", en: "hoy" });
  });

  it("solo el líder y el administrador ven el botón", () => {
    expect(puedeLiberar({ rol: "leader_mina" })).toBe(true);
    expect(puedeLiberar({ rol: "admin" })).toBe(true);
    for (const rol of ["jefe_mantenimiento", "mecanico", "conductor_mina", "lectura"]) {
      expect(puedeLiberar({ rol })).toBe(false);
    }
    expect(puedeLiberar(null)).toBe(false);
  });
});
