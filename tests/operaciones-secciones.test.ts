/** tests/operaciones-secciones.test.ts
 *
 * Quién puede abrir cada sección de «Gestión de operaciones» y cómo se leen sus direcciones.
 */
import { describe, it, expect } from "vitest";

import { puedeAbrirSeccion } from "../client/src/components/operaciones/operacionesAcceso";
import { leerSeccion, rutaDe } from "../client/src/components/operaciones/rutaOperaciones";

const oficina = (rol: string, permisosPestanas?: Record<string, boolean>) => ({
  rol,
  modulosPermitidos: ["combustible"],
  permisosPestanas,
});

describe("puedeAbrirSeccion", () => {
  it("Histórico: la oficina con Combustible, salvo que a la persona se lo hayan quitado", () => {
    for (const rol of ["admin", "operador", "lectura"]) {
      expect(puedeAbrirSeccion(oficina(rol), "historico"), rol).toBe(true);
      expect(
        puedeAbrirSeccion(oficina(rol, { "combustible:historico": false }), "historico"),
        rol
      ).toBe(false);
    }
  });

  it("Cisternas: la oficina con Combustible, salvo que a la persona se la hayan quitado", () => {
    for (const rol of ["admin", "operador", "lectura"]) {
      expect(puedeAbrirSeccion(oficina(rol), "cisternas"), rol).toBe(true);
      const sinCisternas = oficina(rol, { "combustible:cisternas": false });
      expect(puedeAbrirSeccion(sinCisternas, "cisternas"), rol).toBe(false);
    }
    // El grifero la sigue usando en el ERP, no aquí.
    expect(puedeAbrirSeccion(oficina("grifero"), "cisternas")).toBe(false);
  });

  it("Tanques: la oficina con Combustible, salvo que a la persona se los hayan quitado", () => {
    for (const rol of ["admin", "operador", "lectura"]) {
      expect(puedeAbrirSeccion(oficina(rol), "tanques"), rol).toBe(true);
      const sinTanques = oficina(rol, { "combustible:tanques": false });
      expect(puedeAbrirSeccion(sinTanques, "tanques"), rol).toBe(false);
    }
    // El grifero los sigue usando en el ERP, no aquí.
    expect(puedeAbrirSeccion(oficina("grifero"), "tanques")).toBe(false);
  });

  it("Tanquetas: la oficina con Combustible, salvo que a la persona se las hayan quitado", () => {
    for (const rol of ["admin", "operador", "lectura"]) {
      expect(puedeAbrirSeccion(oficina(rol), "tanquetas"), rol).toBe(true);
      const sinTanquetas = oficina(rol, { "combustible:tanquetas": false });
      expect(puedeAbrirSeccion(sinTanquetas, "tanquetas"), rol).toBe(false);
    }
    // El grifero las tiene en su menú de siempre, no en Operaciones.
    expect(puedeAbrirSeccion(oficina("grifero"), "tanquetas")).toBe(false);
  });

  it("Urea: la oficina con Combustible, salvo que a la persona se la hayan quitado", () => {
    for (const rol of ["admin", "operador", "lectura"]) {
      expect(puedeAbrirSeccion(oficina(rol), "urea"), rol).toBe(true);
      const sinUrea = oficina(rol, { "combustible:urea": false });
      expect(puedeAbrirSeccion(sinUrea, "urea"), rol).toBe(false);
    }
    // El encargado de urea la tiene en su menú de siempre, no en Operaciones.
    expect(puedeAbrirSeccion(oficina("encargado_urea"), "urea")).toBe(false);
  });

  it("Compra en ruta: administrador y operador; Lectura no compra", () => {
    expect(puedeAbrirSeccion(oficina("admin"), "compra_ruta")).toBe(true);
    expect(puedeAbrirSeccion(oficina("operador"), "compra_ruta")).toBe(true);
    expect(puedeAbrirSeccion(oficina("lectura"), "compra_ruta")).toBe(false);
    // Sin permiso para registrar ni combustible ni urea no hay pantalla.
    const sinPermisos = oficina("operador", {
      "combustible:tanques:registrar_despacho": false,
      "combustible:urea:registrar_compra": false,
    });
    expect(puedeAbrirSeccion(sinPermisos, "compra_ruta")).toBe(false);
    // El conductor de ruta la usa en su menú de siempre, no en Operaciones.
    expect(puedeAbrirSeccion(oficina("conductor_ruta"), "compra_ruta")).toBe(false);
  });

  it("Auditoría: solo el administrador, salvo que se la hayan quitado", () => {
    expect(puedeAbrirSeccion(oficina("admin"), "auditoria")).toBe(true);
    const sinAuditoria = oficina("admin", { "combustible:auditoria": false });
    expect(puedeAbrirSeccion(sinAuditoria, "auditoria")).toBe(false);
    expect(puedeAbrirSeccion(sinAuditoria, "historico")).toBe(true);
    // Los demás no, ni con el permiso puesto a mano: el servidor no les entrega los reportes.
    for (const rol of ["operador", "lectura", "grifero"]) {
      const conPermiso = oficina(rol, { "combustible:auditoria": true });
      expect(puedeAbrirSeccion(conPermiso, "auditoria"), rol).toBe(false);
    }
  });

  it("Bitácora: administrador y operador, salvo que se la hayan quitado", () => {
    for (const rol of ["admin", "operador"]) {
      expect(puedeAbrirSeccion(oficina(rol), "bitacora"), rol).toBe(true);
      const sinBitacora = oficina(rol, { "combustible:bitacora": false });
      expect(puedeAbrirSeccion(sinBitacora, "bitacora"), rol).toBe(false);
    }
    // Lectura no, ni con el permiso puesto a mano: el servidor no se la entrega.
    for (const rol of ["lectura", "grifero"]) {
      const conPermiso = oficina(rol, { "combustible:bitacora": true });
      expect(puedeAbrirSeccion(conPermiso, "bitacora"), rol).toBe(false);
    }
  });

  it("Precios: administrador y operador; Lectura solo si le dan el permiso", () => {
    expect(puedeAbrirSeccion(oficina("admin"), "precios")).toBe(true);
    expect(puedeAbrirSeccion(oficina("operador"), "precios")).toBe(true);
    expect(puedeAbrirSeccion(oficina("lectura"), "precios")).toBe(false);
    const conPermiso = oficina("lectura", { "combustible:tanques:precios": true });
    expect(puedeAbrirSeccion(conPermiso, "precios")).toBe(true);
    const sinPermiso = oficina("admin", {
      "combustible:tanques:precios": false,
      "combustible:urea:precios": false,
    });
    expect(puedeAbrirSeccion(sinPermiso, "precios")).toBe(false);
  });

  it("sin el módulo Combustible no hay Histórico ni Auditoría, pero sí Centro", () => {
    const soloFlota = { rol: "admin", modulosPermitidos: ["flota"] };
    expect(puedeAbrirSeccion(soloFlota, "centro")).toBe(true);
    expect(puedeAbrirSeccion(soloFlota, "historico")).toBe(false);
    expect(puedeAbrirSeccion(soloFlota, "cisternas")).toBe(false);
    expect(puedeAbrirSeccion(soloFlota, "tanques")).toBe(false);
    expect(puedeAbrirSeccion(soloFlota, "urea")).toBe(false);
    expect(puedeAbrirSeccion(soloFlota, "compra_ruta")).toBe(false);
    expect(puedeAbrirSeccion(soloFlota, "auditoria")).toBe(false);
    expect(puedeAbrirSeccion(soloFlota, "bitacora")).toBe(false);
    expect(puedeAbrirSeccion(soloFlota, "precios")).toBe(false);
  });

  it("campo no abre nada aquí, ni con el permiso puesto a mano", () => {
    const grifero = oficina("grifero", { "combustible:historico": true });
    expect(puedeAbrirSeccion(grifero, "centro")).toBe(false);
    expect(puedeAbrirSeccion(grifero, "historico")).toBe(false);
    expect(puedeAbrirSeccion(null, "centro")).toBe(false);
  });
});

describe("direcciones", () => {
  it("cada sección va y vuelve", () => {
    for (const s of [
      "centro",
      "cisternas",
      "tanques",
      "tanquetas",
      "urea",
      "compra_ruta",
      "historico",
      "auditoria",
      "bitacora",
      "precios",
    ] as const)
      expect(leerSeccion(rutaDe(s))).toBe(s);
    expect(rutaDe("historico")).toBe("/operaciones/historico");
  });

  it("lo desconocido cae en el Centro y lo ajeno no es de aquí", () => {
    expect(leerSeccion("/operaciones/no-existe")).toBe("centro");
    expect(leerSeccion("/operacionesX")).toBeNull();
    expect(leerSeccion("/mantenimiento")).toBeNull();
  });
});
