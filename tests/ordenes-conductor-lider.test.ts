import { randomUUID } from "node:crypto";

import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";

type Agente = ReturnType<typeof request.agent>;

describe("Conductor y líder ven sus órdenes de trabajo", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let conductor: Agente;
  let lider: Agente;
  let conductorId: string;
  let otroId: string;
  let liderId: string;
  let unidadId: number;
  let unidadDeLider: number;
  let propia: number;
  let ajena: number;
  let alcance: number;

  const alta = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const r = await admin.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return {
      ag,
      id: r.body.id as string,
      usuario: login.body.usuario ?? login.body,
    };
  };

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const mods = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["ordenes_trabajo", "repuestos", "mantenimiento", "checklists"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(mods.status).toBe(200);

    admin = request.agent(app);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });

    const c1 = await alta("conductor_mina", "Conductor Uno");
    const c2 = await alta("conductor_mina", "Conductor Dos");
    const l = await alta("leader_mina", "Líder Uno");
    conductor = c1.ag;
    lider = l.ag;
    conductorId = c1.id;
    otroId = c2.id;
    liderId = l.id;
    expect(c1.usuario.modulosPermitidos).toContain("ordenes_trabajo");
    expect(c1.usuario.modulosConsulta).toContain("ordenes_trabajo");

    await withTenant(tenantId, async (cl) => {
      unidadId = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'MIN-101','Volquete') RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
      unidadDeLider = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'MIN-202','Volquete') RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
    });

    const crear = async (
      titulo: string,
      creado: string,
      equipo: number,
      asignado: string | null
    ) => {
      const r = await admin.post(OT).send({
        equipo_id: equipo,
        titulo,
        creado_por: undefined,
        asignado_a: asignado,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      await withTenant(tenantId, async (cl) => {
        await cl.query("UPDATE ordenes_trabajo SET creado_por=$1 WHERE tenant_id=$2 AND id=$3", [
          creado,
          tenantId,
          r.body.id,
        ]);
      });
      return r.body.id as number;
    };
    propia = await crear("OT propia", conductorId, unidadId, conductorId);
    ajena = await crear("OT ajena", otroId, unidadId, otroId);
    alcance = await crear("OT alcance", otroId, unidadDeLider, otroId);

    const alcanceApi = await admin.put(`/api/erp/mantenimiento/lideres/${liderId}/alcance`).send({
      reglas: [
        { tipo: "persona", id: conductorId },
        { tipo: "unidad", id: unidadDeLider },
      ],
    });
    expect(alcanceApi.status, JSON.stringify(alcanceApi.body)).toBe(200);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("cada rol ve solo sus órdenes y detalla una ajena con 404", async () => {
    const listaConductor = await conductor.get(OT);
    expect(listaConductor.status).toBe(200);
    expect(listaConductor.body.data.map((o: { id: number }) => o.id)).toContain(propia);
    expect(listaConductor.body.data.map((o: { id: number }) => o.id)).not.toContain(ajena);
    expect((await conductor.get(`${OT}/${propia}`)).status).toBe(200);
    expect((await conductor.get(`${OT}/${ajena}`)).status).toBe(404);

    const listaLider = await lider.get(OT);
    expect(listaLider.status).toBe(200);
    expect(listaLider.body.data.map((o: { id: number }) => o.id)).toContain(alcance);
    expect((await lider.get(`${OT}/${alcance}`)).status).toBe(200);
  });

  it("no escribe ni consulta costos, precios ni catálogo", async () => {
    expect((await conductor.post(OT).send({ titulo: "No", activo_texto: "X" })).status).toBe(403);
    expect((await conductor.put(`${OT}/${propia}`).send({ titulo: "No" })).status).toBe(403);
    expect(
      (await conductor.patch(`${OT}/${propia}/estado`).send({ estado: "completada" })).status
    ).toBe(403);
    expect((await lider.delete(`${OT}/${alcance}`)).status).toBe(403);
    expect((await conductor.get(`${OT}/${propia}/costos`)).status).toBe(403);
    expect((await lider.get(`${OT}/${alcance}/costos`)).status).toBe(403);

    const repuestosConductor = await conductor.get(`${OT}/${propia}/repuestos`);
    expect(repuestosConductor.status).toBe(200);
    expect(repuestosConductor.body).not.toHaveProperty("precios");
    expect((await conductor.get(`${OT}/repuestos/catalogo?q=x`)).status).toBe(403);
  });

  it("los repuestos usados no contienen precio_unitario", async () => {
    await admin.post(`${OT}/${propia}/repuestos`).send({
      cliente_uuid: randomUUID(),
      descripcion: "Filtro",
      cantidad: 1,
      precio_unitario: 25,
    });
    const lineas = await conductor.get(`${OT}/${propia}/repuestos`);
    expect(lineas.status).toBe(200);
    expect(lineas.body.lineas.every((l: object) => !("precio_unitario" in l))).toBe(true);
  });

  it("el líder ve solo las cifras de su alcance y el conductor no entra al Centro", async () => {
    const resumenLider = await lider.get("/api/erp/mantenimiento/resumen");
    expect(resumenLider.status, JSON.stringify(resumenLider.body)).toBe(200);
    expect(resumenLider.body.total).toBe(1);
    expect(resumenLider.body.ordenes.abiertas).toBe(2);

    const indicadoresLider = await lider.get("/api/erp/mantenimiento/indicadores");
    expect(indicadoresLider.status, JSON.stringify(indicadoresLider.body)).toBe(200);
    expect(indicadoresLider.body.unidades).toBe(1);
    expect(indicadoresLider.body.tarjetas.mtbf.fallas).toBe(1);
    expect(indicadoresLider.body.costos).toBeNull();

    expect((await conductor.get("/api/erp/mantenimiento/resumen")).status).toBe(403);
    expect((await conductor.get("/api/erp/mantenimiento/indicadores")).status).toBe(403);
    expect((await lider.get("/api/erp/mantenimiento/equipos")).status).toBe(403);
    expect((await lider.post("/api/erp/mantenimiento/equipos").send({})).status).toBe(403);

    const adminResumen = await admin.get("/api/erp/mantenimiento/resumen");
    expect(adminResumen.status).toBe(200);
    expect(adminResumen.body.total).toBe(2);
    const adminIndicadores = await admin.get("/api/erp/mantenimiento/indicadores");
    expect(adminIndicadores.status).toBe(200);
    expect(adminIndicadores.body.unidades).toBe(2);
  });
});
