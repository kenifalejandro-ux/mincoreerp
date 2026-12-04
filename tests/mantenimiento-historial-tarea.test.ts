/** tests/mantenimiento-historial-tarea.test.ts
 *
 * Historial diario de Mantenimiento (M13, PR2): la tarea nocturna (`correrHistorialDiario`). Lo básico; los
 * ataques los agrega QA. Cada test corre solo sobre SUS empresas (`soloEmpresas`): la tarea real recorre todas.
 *
 * 1. El reloj de Lima: desde el minuto configurado y solo dentro del margen; el día guardado es el anterior.
 * 2. Guarda el día anterior de la empresa; fuera de hora no guarda nada.
 * 3. Las fuentes se deciden por empresa: con Órdenes las horas son números, sin Órdenes van en null.
 * 4. Repetir la corrida no repite la foto, y dos corridas a la vez dejan una sola.
 * 5. Una empresa que falla no frena a las demás.
 * 6. Solo se recorren las empresas con el módulo `mantenimiento` encendido y activas. */
import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import {
  correrHistorialDiario,
  diaAnterior,
  empresasConMantenimiento,
  momentoEnLima,
  tocaGuardar,
} from "../src/server/services/mantenimientoHistorial.worker";

// Una empresa marcada como «cae» hace fallar su foto, para probar que no frena a las demás.
const { caen } = vi.hoisted(() => ({ caen: new Set<string>() }));
vi.mock("../src/modules/mantenimiento/mantenimiento.historial", async (original) => {
  const m = await original<typeof import("../src/modules/mantenimiento/mantenimiento.historial")>();
  return {
    ...m,
    guardarFotoDelDia: (...args: Parameters<typeof m.guardarFotoDelDia>) => {
      if (caen.has(args[1])) throw new Error("caída de prueba");
      return m.guardarFotoDelDia(...args);
    },
  };
});

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const R = "/api/erp/mantenimiento";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("Tarea nocturna del historial de Mantenimiento (M13)", () => {
  const empresas: Empresa[] = [];
  let hoy: string; // YYYY-MM-DD en Lima
  let ayer: string;
  // Hora de Lima: 01:00 (dentro), 00:10 (antes) y 07:30 (después del margen) de hoy.
  let dentro: Date;
  let antes: Date;
  let tarde: Date;

  const modulos = async (e: Empresa, lista: string[]) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: lista.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const entrar = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  /** Una empresa con una unidad. */
  const nueva = async (lista: string[]) => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    await modulos(e, lista);
    const ag: Agente = await entrar(e);
    const u = await ag.post(`${R}/equipos`).send({ placa_codigo: "T-1", tipo: "Volquete" });
    expect(u.status, JSON.stringify(u.body)).toBe(201);
    return e;
  };
  const filas = async (e: Empresa, fecha: string) =>
    (
      await withTenant(e.tenant.id, (c) =>
        c.query(
          `SELECT horas_perdidas FROM mantenimiento_historial_diario WHERE fecha = $1::date`,
          [fecha]
        )
      )
    ).rows as { horas_perdidas: string | null }[];

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    const d = await withTenant(e.tenant.id, (c) =>
      c.query(
        `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS hoy,
                to_char((now() AT TIME ZONE 'America/Lima')::date - 1, 'YYYY-MM-DD') AS ayer`
      )
    );
    ({ hoy, ayer } = d.rows[0]);
    dentro = new Date(`${hoy}T06:00:00Z`);
    antes = new Date(`${hoy}T05:10:00Z`);
    tarde = new Date(`${hoy}T12:30:00Z`);
  }, 90_000);

  afterAll(async () => {
    caen.clear();
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("el reloj de Lima: desde el minuto configurado y solo dentro del margen; guarda el día anterior", () => {
    // 04:59 UTC = 23:59 del día anterior en Lima.
    expect(momentoEnLima(new Date("2026-12-10T04:59:00Z"))).toEqual({
      fecha: "2026-12-09",
      minutos: 23 * 60 + 59,
    });
    expect(momentoEnLima(new Date("2026-12-10T05:30:00Z"))).toEqual({
      fecha: "2026-12-10",
      minutos: 30,
    });
    expect(diaAnterior("2026-12-10")).toBe("2026-12-09");
    expect(diaAnterior("2026-01-01")).toBe("2025-12-31");
    expect(diaAnterior("2026-03-01")).toBe("2026-02-28");
    const desde = env.mantenimientoHistorialMinutoLima;
    expect(tocaGuardar(desde - 1)).toBe(false);
    expect(tocaGuardar(desde)).toBe(true);
    expect(tocaGuardar(desde + 359)).toBe(true);
    expect(tocaGuardar(desde + 360)).toBe(false);
  });

  it("guarda el día anterior de la empresa dentro de la hora, y nada fuera de ella", async () => {
    const e = await nueva(["mantenimiento"]);
    expect(await correrHistorialDiario({ ahora: antes, soloEmpresas: [e.tenant.id] })).toEqual({
      empresas: 0,
    });
    expect(await correrHistorialDiario({ ahora: tarde, soloEmpresas: [e.tenant.id] })).toEqual({
      empresas: 0,
    });
    expect(await filas(e, ayer)).toHaveLength(0);

    expect(await correrHistorialDiario({ ahora: dentro, soloEmpresas: [e.tenant.id] })).toEqual({
      empresas: 1,
    });
    expect(await filas(e, ayer)).toHaveLength(1);
    expect(await filas(e, hoy)).toHaveLength(0);
  });

  it("las fuentes se deciden por empresa: con Órdenes las horas son números, sin Órdenes van en null", async () => {
    const con = await nueva(["mantenimiento", "ordenes_trabajo"]);
    const sin = await nueva(["mantenimiento"]);
    await correrHistorialDiario({ ahora: dentro, soloEmpresas: [con.tenant.id, sin.tenant.id] });
    // `Number(null)` también da 0: se pide además que no sea null.
    expect((await filas(con, ayer))[0].horas_perdidas).not.toBeNull();
    expect(Number((await filas(con, ayer))[0].horas_perdidas)).toBe(0);
    expect((await filas(sin, ayer))[0].horas_perdidas).toBeNull();
  });

  it("repetir la corrida no repite la foto, y dos corridas a la vez dejan una sola", async () => {
    const e = await nueva(["mantenimiento"]);
    const opciones = { ahora: dentro, soloEmpresas: [e.tenant.id] };
    const r = await Promise.all([correrHistorialDiario(opciones), correrHistorialDiario(opciones)]);
    expect(r.reduce((s, x) => s + x.empresas, 0)).toBe(1);
    expect(await filas(e, ayer)).toHaveLength(1);
    expect(await correrHistorialDiario(opciones)).toEqual({ empresas: 0 });
    expect(await filas(e, ayer)).toHaveLength(1);
  });

  it("una empresa que falla no frena a las demás", async () => {
    const cae = await nueva(["mantenimiento"]);
    const sigue = await nueva(["mantenimiento"]);
    caen.add(cae.tenant.id);
    try {
      const r = await correrHistorialDiario({
        ahora: dentro,
        soloEmpresas: [cae.tenant.id, sigue.tenant.id],
      });
      expect(r).toEqual({ empresas: 1 });
    } finally {
      caen.delete(cae.tenant.id);
    }
    expect(await filas(cae, ayer)).toHaveLength(0);
    expect(await filas(sigue, ayer)).toHaveLength(1);
  });

  it("solo recorre las empresas activas con el módulo Mantenimiento encendido", async () => {
    const con = await nueva(["mantenimiento"]);
    const sinModulo = await nueva(["mantenimiento"]);
    await modulos(sinModulo, ["ordenes_trabajo"]);
    const inactiva = await nueva(["mantenimiento"]);
    await withTenant(inactiva.tenant.id, (c) =>
      c.query("UPDATE tenants SET estado = 'suspended' WHERE id = $1", [inactiva.tenant.id])
    );
    const lista = await empresasConMantenimiento();
    expect(lista).toContain(con.tenant.id);
    expect(lista).not.toContain(sinModulo.tenant.id);
    expect(lista).not.toContain(inactiva.tenant.id);
  });
});
