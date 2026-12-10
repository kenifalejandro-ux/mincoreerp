/** tests/jefe-mantenimiento-ot.test.ts
 *
 * F3: el jefe de mantenimiento opera las órdenes (asigna mecánico o taller externo, cierra y da la conformidad),
 * consulta Mantenimiento y Almacén sin escribir, y no elimina órdenes ni entra a Checklists.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";
const M = "/api/erp/mantenimiento";

describe("Jefe de mantenimiento en las órdenes de trabajo", () => {
  let tenantId: string;
  const admin = request.agent(app);
  const jefe = request.agent(app);
  let mecanicoId: string;

  const nueva = async (titulo: string) => {
    const r = await jefe.post(OT).send({ activo_texto: "Horno 4", titulo, tipo: "correctivo" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const asignar = (id: number, cuerpo: object) => jefe.patch(`${OT}/${id}/asignado`).send(cuerpo);

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    const mods = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["ordenes_trabajo", "mantenimiento", "repuestos", "checklists"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(mods.status).toBe(200);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    const alta = async (rol: string) => {
      const dni = dniUnico();
      const r = await admin
        .post("/api/erp/usuarios")
        .send({ nombre: `P ${rol}`, dni, password: PASSWORD, rol });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return { dni, id: r.body.id as string };
    };
    mecanicoId = (await alta("mecanico")).id;
    const j = await alta("jefe_mantenimiento");
    const login = await jefe
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, identificador: j.dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    const u = login.body.usuario ?? login.body;
    expect([...u.modulosPermitidos].sort()).toEqual([
      "mantenimiento",
      "ordenes_trabajo",
      "repuestos",
    ]);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("asigna mecánico o taller externo, nunca los dos, y quitar saca ambos", async () => {
    const id = await nueva("Fuga hidráulica");
    expect((await asignar(id, { asignado_a: mecanicoId })).status).toBe(200);
    const taller = await asignar(id, { taller_externo: "Taller San José" });
    expect(taller.status, JSON.stringify(taller.body)).toBe(200);
    let orden = (await jefe.get(`${OT}/${id}`)).body;
    expect(orden).toMatchObject({ asignado_a: null, taller_externo: "Taller San José" });

    await asignar(id, { asignado_a: mecanicoId });
    orden = (await jefe.get(`${OT}/${id}`)).body;
    expect(orden).toMatchObject({ asignado_a: mecanicoId, taller_externo: null });

    await asignar(id, { taller_externo: "Otro taller" });
    await asignar(id, { asignado_a: null });
    orden = (await jefe.get(`${OT}/${id}`)).body;
    expect(orden).toMatchObject({ asignado_a: null, taller_externo: null });

    expect((await asignar(id, {})).status).toBe(400);
    expect((await asignar(id, { asignado_a: mecanicoId, taller_externo: "X y Z" })).status).toBe(
      400
    );
  });

  it("una orden en taller externo no cuenta como sin asignar", async () => {
    const id = await nueva("Cambio de embrague");
    await asignar(id, { taller_externo: "Taller Norte" });
    const sin = await jefe.get(`${OT}?sin_asignar=true`);
    expect(sin.body.data.map((o: { id: number }) => o.id)).not.toContain(id);
  });

  it("cierra la orden y da la conformidad sin que nadie le marque la casilla", async () => {
    const regla = await admin.put(`${M}/config`).send({ exige_conformidad: true });
    expect(regla.status, JSON.stringify(regla.body)).toBe(200);
    const quienes = await admin.get(`${OT}/conformidad/personas`);
    expect(quienes.body.total).toBe(1);
    const id = await nueva("Frenos");
    await asignar(id, { taller_externo: "Taller Sur" });
    for (const estado of ["en_progreso", "completada"]) {
      const r = await jefe.patch(`${OT}/${id}/estado`).send({ estado });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const ok = await jefe.patch(`${OT}/${id}/conformidad`);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it("arma y cambia los planes del preventivo", async () => {
    const equipo = await admin
      .post(`${M}/equipos`)
      .send({ placa_codigo: "VOL-JM1", tipo: "Volquete" });
    expect(equipo.status, JSON.stringify(equipo.body)).toBe(201);
    const cuerpo = {
      tipo_equipo: "Volquete",
      medida: "horometro",
      intervalo: 250,
      ciclo: [1, 2],
      niveles: { "1": { tareas: ["Cambio de aceite"] }, "2": { tareas: ["Filtro hidráulico"] } },
    };
    const plan = await jefe.post(`${M}/planes`).send(cuerpo);
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const cambio = await jefe
      .put(`${M}/planes/${plan.body.id}`)
      .send({ ...cuerpo, intervalo: 300 });
    expect(cambio.status, JSON.stringify(cambio.body)).not.toBe(403);
    expect(
      (await jefe.post(`${M}/equipos`).send({ placa_codigo: "VOL-X", tipo: "Volquete" })).status
    ).toBe(403);
  });

  it("no elimina órdenes, no escribe en equipos, áreas ni Almacén y no entra a Checklists", async () => {
    const id = await nueva("Luces");
    expect((await jefe.delete(`${OT}/${id}`)).status).toBe(403);
    expect((await jefe.get(`${M}/equipos`)).status).toBe(200);
    expect((await jefe.post(`${M}/areas`).send({ nombre: "Nueva" })).status).toBe(403);
    expect((await jefe.get("/api/erp/repuestos")).status).toBe(200);
    expect((await jefe.post("/api/erp/repuestos").send({})).status).toBe(403);
    expect((await jefe.get("/api/erp/checklists")).status).toBe(403);
  });
});
