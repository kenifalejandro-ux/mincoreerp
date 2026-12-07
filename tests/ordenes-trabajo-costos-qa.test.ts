/** tests/ordenes-trabajo-costos-qa.test.ts
 *
 * M14, PR 1 (QA): ataques a las horas de taller y servicios externos de la orden de trabajo.
 *
 * 1. Bordes de números: horas que se redondean a 0 o a más de 24, montos enormes, decimales raros.
 * 2. Textos: control y espacios, largos de más, campos de más.
 * 3. Reintentos: el mismo código con otro contenido, en otra orden o reusado entre horas y servicios; reintento de
 *    una línea ya quitada.
 * 4. Concurrencia: muchos pedidos a la vez no pasan el tope de líneas.
 * 5. Ids absurdos en la ruta (404, no 500), mecánico desactivado, la base rechaza escribir en otra empresa.
 */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MAX_LINEAS_POR_ORDEN } from "../src/modules/ordenes_trabajo/ordenes_trabajo.repuestos";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

const hoyEnLima = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });

describe("Horas y servicios de la orden de trabajo: ataques (M14, QA)", () => {
  const empresas: Empresa[] = [];
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;

  const nueva = async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "ordenes_trabajo" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    return e;
  };
  const orden = async (ag: Agente) => {
    const r = await ag
      .post(OT)
      .send({ activo_texto: "Cargador 2", titulo: `Orden ${randomUUID().slice(0, 6)}` });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const horas = (extra: object = {}) => ({
    cliente_uuid: randomUUID(),
    fecha: hoyEnLima(),
    horas: 1,
    ...extra,
  });
  const servicio = (extra: object = {}) => ({
    cliente_uuid: randomUUID(),
    descripcion: "Soldadura de cucharón",
    monto: 300,
    ...extra,
  });
  const costos = async (id: number) => {
    const r = await admin.get(`${OT}/${id}/costos`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as {
      horas: { horas: number; nota: string | null }[];
      servicios: { descripcion: string; proveedor: string | null; monto: number }[];
    };
  };

  beforeAll(async () => {
    a = await nueva();
    b = await nueva();
    admin = request.agent(app);
    const res = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, email: a.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
  });

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("las horas que se redondean a 0 se rechazan (400, no 500); hoy sí se puede", async () => {
    const id = await orden(admin);
    const post = (cuerpo: object) => admin.post(`${OT}/${id}/horas`).send(cuerpo);
    expect((await post(horas({ horas: 0.004 }))).status).toBe(400);
    expect((await post(horas({ horas: -1 }))).status).toBe(400);
    expect((await post(horas({ horas: "3" }))).status).toBe(400);
    expect((await post(horas({ horas: Number.NaN }))).status).toBe(400);
    const casi = await post(horas({ horas: 23.996 }));
    expect(casi.status, JSON.stringify(casi.body)).toBe(201);
    expect(casi.body.horas).toBe(24);
    expect((await post(horas({ horas: 0.005 }))).status).toBe(201);
    expect((await costos(id)).horas.map((h) => h.horas)).toEqual([24, 0.01]);
  });

  it("los montos: enormes se rechazan, el tope y los decimales se guardan bien", async () => {
    const id = await orden(admin);
    const post = (cuerpo: object) => admin.post(`${OT}/${id}/servicios`).send(cuerpo);
    expect((await post(servicio({ monto: 1e13 }))).status).toBe(400);
    expect((await post(servicio({ monto: null }))).status).toBe(400);
    expect((await post(servicio({ monto: 9_999_999_999.99 }))).status).toBe(201);
    expect((await post(servicio({ monto: 0.1 + 0.2 }))).status).toBe(201);
    expect((await costos(id)).servicios.map((s) => s.monto)).toEqual([9_999_999_999.99, 0.3]);
  });

  it("los textos se limpian y los largos de más se rechazan", async () => {
    const id = await orden(admin);
    const s = await admin.post(`${OT}/${id}/servicios`).send(
      servicio({
        descripcion: "  Cambio\nde\tbomba\u0000 ",
        proveedor: "   ",
      })
    );
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    for (const raro of ["\n", "\t", "\u0000"]) expect(s.body.descripcion).not.toContain(raro);
    expect(s.body.descripcion.startsWith(" ")).toBe(false);
    expect(s.body.proveedor).toBeNull();
    const post = (tipo: string, cuerpo: object) => admin.post(`${OT}/${id}/${tipo}`).send(cuerpo);
    expect((await post("servicios", servicio({ descripcion: "x".repeat(201) }))).status).toBe(400);
    expect((await post("servicios", servicio({ proveedor: "x".repeat(151) }))).status).toBe(400);
    expect((await post("horas", horas({ nota: "x".repeat(201) }))).status).toBe(400);
    expect((await post("horas", horas({ nota: "   " }))).status).toBe(201);
    expect((await post("horas", horas({ tenant_id: b.tenant.id }))).status).toBe(400);
    expect((await post("horas", horas({ cliente_uuid: "no-es-uuid" }))).status).toBe(400);
    expect((await post("horas", horas({ cliente_uuid: undefined }))).status).toBe(400);
    expect((await costos(id)).horas.map((h) => h.nota)).toEqual([null]);
  });

  it("el mismo código con otro contenido, en otra orden o en otra cosa no crea nada", async () => {
    const id = await orden(admin);
    const otra = await orden(admin);
    const cuerpo = horas({ horas: 2 });
    expect((await admin.post(`${OT}/${id}/horas`).send(cuerpo)).status).toBe(201);
    expect((await admin.post(`${OT}/${id}/horas`).send({ ...cuerpo, horas: 3 })).status).toBe(409);
    expect((await admin.post(`${OT}/${otra}/horas`).send(cuerpo)).status).toBe(409);
    const comoServicio = servicio({ cliente_uuid: cuerpo.cliente_uuid });
    expect((await admin.post(`${OT}/${id}/servicios`).send(comoServicio)).status).toBe(409);
    expect((await costos(id)).horas).toHaveLength(1);
    expect((await costos(id)).servicios).toHaveLength(0);
    expect((await costos(otra)).horas).toHaveLength(0);
  });

  it("el reintento de una línea ya quitada no la resucita", async () => {
    const id = await orden(admin);
    const cuerpo = servicio();
    const s = await admin.post(`${OT}/${id}/servicios`).send(cuerpo);
    expect((await admin.delete(`${OT}/${id}/servicios/${s.body.id}`)).status).toBe(200);
    const otra = await admin.post(`${OT}/${id}/servicios`).send(cuerpo);
    expect(otra.status).toBe(200);
    expect((await costos(id)).servicios).toHaveLength(0);
  });

  it("muchos pedidos a la vez no pasan el tope de líneas", async () => {
    const id = await orden(admin);
    await withTenant(a.tenant.id, (c) =>
      c.query(
        `INSERT INTO orden_trabajo_servicios (tenant_id, orden_trabajo_id, descripcion, monto)
         SELECT $1, $2, 'Relleno ' || g, 1 FROM generate_series(1, $3::int) g`,
        [a.tenant.id, id, MAX_LINEAS_POR_ORDEN - 3]
      )
    );
    const respuestas = await Promise.all(
      Array.from({ length: 8 }, () => admin.post(`${OT}/${id}/servicios`).send(servicio()))
    );
    const estados = respuestas.map((r) => r.status).sort();
    expect(estados.filter((s) => s === 201)).toHaveLength(3);
    expect(estados.filter((s) => s === 409)).toHaveLength(5);
    expect((await costos(id)).servicios).toHaveLength(MAX_LINEAS_POR_ORDEN);
  });

  it("ids absurdos en la ruta dan 404, no 500", async () => {
    const id = await orden(admin);
    for (const ruta of [`${OT}/99999999999/costos`, `${OT}/2147483648/costos`, `${OT}/0/costos`]) {
      expect((await admin.get(ruta)).status, ruta).toBe(404);
    }
    expect((await admin.post(`${OT}/2147483648/horas`).send(horas())).status).toBe(404);
    expect((await admin.delete(`${OT}/${id}/horas/999999999999999`)).status).toBe(404);
    expect((await admin.delete(`${OT}/${id}/servicios/1`)).status).toBe(404);
  });

  it("un mecánico desactivado no se puede elegir", async () => {
    const id = await orden(admin);
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "Mecánico ido", dni: dniUnico(), password: PASSWORD, rol: "operador" });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    await withTenant(a.tenant.id, (c) =>
      c.query("UPDATE usuarios SET activo = false WHERE tenant_id = $1 AND id = $2", [
        a.tenant.id,
        alta.body.id,
      ])
    );
    const r = await admin.post(`${OT}/${id}/horas`).send(horas({ mecanico_id: alta.body.id }));
    expect(r.status).toBe(404);
  });

  it("la base no deja escribir horas ni servicios en nombre de otra empresa", async () => {
    const id = await orden(admin);
    for (const sql of [
      `INSERT INTO orden_trabajo_horas (tenant_id, orden_trabajo_id, fecha, horas)
       VALUES ($1, $2, current_date, 1)`,
      `INSERT INTO orden_trabajo_servicios (tenant_id, orden_trabajo_id, descripcion, monto)
       VALUES ($1, $2, 'x', 1)`,
    ]) {
      await expect(
        withTenant(b.tenant.id, (c) => c.query(sql, [a.tenant.id, id]))
      ).rejects.toThrow();
    }
    const c = await costos(id);
    expect([c.horas.length, c.servicios.length]).toEqual([0, 0]);
  });
});
