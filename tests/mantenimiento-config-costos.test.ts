/** tests/mantenimiento-config-costos.test.ts
 *
 * M14, PR 2: tarifa por hora del taller y presupuesto mensual en la configuración de Mantenimiento.
 *
 * 1. Sin guardar nada valen null (sin definir, no cero); llegan como número, no como texto.
 * 2. Se guardan redondeados a céntimos; null los borra; mandar solo uno no toca el otro ni las reglas.
 * 3. Rechaza negativos, texto, montos enormes y lo que se redondea fuera del rango (400, nunca 500).
 * 4. Solo el admin los cambia; queda en la auditoría por nombre; otra empresa no los ve.
 */
import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { closeDatabase, pool } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MODULOS } from "../src/modules/registry";

const PASSWORD = "ClaveDePrueba123";
const RUTA = "/api/erp/mantenimiento/config";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("Mantenimiento: tarifa y presupuesto (M14)", () => {
  const empresas: Empresa[] = [];
  let a: Empresa;
  let admin: Agente;
  let adminB: Agente;

  const nueva = async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "mantenimiento" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    return e;
  };
  const entrar = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  const leer = async (ag: Agente = admin) => {
    const r = await ag.get(RUTA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as Record<string, unknown>;
  };
  const guardar = (cuerpo: object, ag: Agente = admin) => ag.put(RUTA).send(cuerpo);

  beforeAll(async () => {
    a = await nueva();
    admin = await entrar(a);
    adminB = await entrar(await nueva());
  });

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("sin guardar nada valen null, y guardados llegan como número", async () => {
    expect(await leer()).toMatchObject({ tarifa_hora: null, presupuesto_mensual: null });
    const r = await guardar({ tarifa_hora: 45.555 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.tarifa_hora).toBe(45.56);
    expect(r.body.presupuesto_mensual).toBeNull();
    const leido = await leer();
    expect(leido.tarifa_hora).toBe(45.56);
    expect(typeof leido.tarifa_hora).toBe("number");
  });

  it("mandar uno no toca el otro ni las reglas; null lo borra", async () => {
    await guardar({ presupuesto_mensual: 25_000 });
    await guardar({ meta_disponibilidad: 80 });
    expect(await leer()).toMatchObject({
      tarifa_hora: 45.56,
      presupuesto_mensual: 25_000,
      meta_disponibilidad: 80,
    });
    expect((await guardar({ tarifa_hora: null })).status).toBe(200);
    expect(await leer()).toMatchObject({ tarifa_hora: null, presupuesto_mensual: 25_000 });
    expect((await guardar({ tarifa_hora: 0 })).status).toBe(200);
    expect((await leer()).tarifa_hora).toBe(0);
  });

  it("rechaza lo absurdo con 400 y no cambia nada", async () => {
    const antes = await leer();
    for (const cuerpo of [
      { tarifa_hora: -1 },
      { tarifa_hora: -0.004 + -0.002 },
      { tarifa_hora: "45" },
      { tarifa_hora: 100_000_000 },
      { tarifa_hora: 99_999_999.996 },
      { presupuesto_mensual: 1e13 },
      { presupuesto_mensual: "mil" },
      { presupuesto_mensual: true },
    ]) {
      expect((await guardar(cuerpo)).status, JSON.stringify(cuerpo)).toBe(400);
    }
    // −0.004 se redondea a 0: no es negativo, se guarda como 0.
    expect((await guardar({ tarifa_hora: -0.004 })).status).toBe(200);
    expect((await leer()).tarifa_hora).toBe(0);
    expect((await guardar({ tarifa_hora: 99_999_999.99 })).status).toBe(200);
    expect((await guardar({ presupuesto_mensual: 999_999_999_999.99 })).status).toBe(200);
    expect(await leer()).toMatchObject({
      tarifa_hora: 99_999_999.99,
      presupuesto_mensual: 999_999_999_999.99,
      meta_disponibilidad: antes.meta_disponibilidad,
    });
  });

  it("solo el admin los cambia; queda en la auditoría; otra empresa no los ve", async () => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "Operador", dni, password: PASSWORD, rol: "operador" });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const operador = request.agent(app);
    await operador
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
    expect((await guardar({ tarifa_hora: 10 }, operador)).status).toBe(403);
    expect((await leer(operador)).tarifa_hora).toBe(99_999_999.99);

    await guardar({ tarifa_hora: 38.5, presupuesto_mensual: 12_000 });
    const auditoria = await pool.query(
      `SELECT detalle FROM platform_audit_log
        WHERE tenant_id = $1 AND accion = 'mantenimiento.config_actualizar' ORDER BY id DESC LIMIT 1`,
      [a.tenant.id]
    );
    expect(auditoria.rows[0].detalle.campos.sort()).toEqual(["presupuesto_mensual", "tarifa_hora"]);

    expect(await leer(adminB)).toMatchObject({ tarifa_hora: null, presupuesto_mensual: null });
  });
});
