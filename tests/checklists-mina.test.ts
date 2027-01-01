/** tests/checklists-mina.test.ts
 *
 * Checklists abierto al flujo de mina (F2b-2b), por HTTP:
 *   · el conductor de mina llena el checklist de cualquier unidad y ve solo los suyos;
 *   · el líder ve los de su gente y autoriza su salida; los de otros le dan 404;
 *   · nadie de mina edita formatos ni entra a módulos que no tiene.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MODULOS } from "../src/modules/registry";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const C = "/api/erp/checklists";

type Agente = ReturnType<typeof request.agent>;

describe("Checklists para el personal de mina", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let c1: Agente;
  let c2: Agente;
  let lider: Agente;
  let liderSinReglas: Agente;
  let c1Id: string;
  let liderId: string;
  let equipoId: number;
  let plantillaId: number;
  let delC1: number;
  let delC2: number;

  const alta = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const r = await admin.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: r.body.id as string, usuario: login.body.usuario ?? login.body };
  };

  const llenar = (ag: Agente) =>
    ag.post(C).send({
      equipo_id: equipoId,
      plantilla_id: plantillaId,
      items: [
        { descripcion: "Frenos", estado: "bien" },
        { descripcion: "Luces", estado: "malo", observacion: "Se quemó una" },
      ],
    });

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["checklists", "mantenimiento"].includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);

    await withTenant(tenantId, async (cl) => {
      equipoId = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'MIN-001','Volquete') RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
    });
    const pl = await admin
      .post(`${C}/plantillas`)
      .send({ nombre: "Pre-uso", items: [{ descripcion: "Frenos" }, { descripcion: "Luces" }] });
    expect(pl.status, JSON.stringify(pl.body)).toBe(201);
    plantillaId = pl.body.id;

    const u1 = await alta("conductor_mina", "Conductor Uno");
    const u2 = await alta("conductor_mina", "Conductor Dos");
    const l1 = await alta("leader_mina", "Líder Uno");
    const l2 = await alta("leader_mina", "Líder Sin Reglas");
    c1 = u1.ag;
    c2 = u2.ag;
    lider = l1.ag;
    liderSinReglas = l2.ag;
    c1Id = u1.id;
    liderId = l1.id;
    expect(u1.usuario.modulosPermitidos).toEqual(["checklists"]);
    // El servidor no fija el orden de los módulos: se comparan ordenados.
    expect([...l1.usuario.modulosPermitidos].sort()).toEqual(["checklists", "mantenimiento"]);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("el conductor ve la lista de unidades para elegir y llena su checklist", async () => {
    const unidades = await c1.get(`${C}/unidades`);
    expect(unidades.status).toBe(200);
    expect(unidades.body.data.map((u: { placa_codigo: string }) => u.placa_codigo)).toEqual([
      "MIN-001",
    ]);
    const a = await llenar(c1);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    delC1 = a.body.id;
    const b = await llenar(c2);
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    delC2 = b.body.id;
    expect(a.body.salida).toBe("por_autorizar");
  });

  it("cada conductor ve solo los suyos, en la lista y por su número", async () => {
    const lista = await c1.get(C);
    expect(lista.status).toBe(200);
    expect(lista.body.data.map((c: { id: number }) => c.id)).toEqual([delC1]);
    expect(lista.body.data[0].placa_codigo).toBe("MIN-001");
    expect((await c1.get(`${C}/${delC1}`)).status).toBe(200);
    expect((await c1.get(`${C}/${delC2}`)).status).toBe(404);
  });

  it("el conductor no autoriza salidas ni edita formatos", async () => {
    const salida = await c1
      .patch(`${C}/${delC1}/salida`)
      .send({ autoriza: true, motivo: "Puedo salir" });
    expect(salida.status).toBe(403);
    expect(
      (await c1.post(`${C}/plantillas`).send({ nombre: "X", items: [{ descripcion: "a" }] })).status
    ).toBe(403);
    expect((await c1.delete(`${C}/${delC1}`)).status).toBe(403);
  });

  it("no entran a otros módulos", async () => {
    for (const ag of [c1, lider]) {
      expect([401, 403]).toContain((await ag.get("/api/erp/mantenimiento/equipos")).status);
      expect([401, 403]).toContain((await ag.get("/api/erp/ordenes_trabajo")).status);
      expect([401, 403]).toContain((await ag.get("/api/erp/iperc")).status);
    }
  });

  it("un líder sin reglas no ve ni autoriza lo de otros", async () => {
    expect((await liderSinReglas.get(C)).body.data).toEqual([]);
    const r = await liderSinReglas
      .patch(`${C}/${delC1}/salida`)
      .send({ autoriza: true, motivo: "Puede salir" });
    expect(r.status).toBe(404);
  });

  it("el líder ve y autoriza lo de su gente, y lo de otros le da 404", async () => {
    const regla = await admin
      .put(`/api/erp/mantenimiento/lideres/${liderId}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: c1Id }] });
    expect(regla.status, JSON.stringify(regla.body)).toBe(200);

    const lista = await lider.get(C);
    expect(lista.body.data.map((c: { id: number }) => c.id)).toEqual([delC1]);
    expect((await lider.get(`${C}/${delC2}`)).status).toBe(404);
    expect(
      (await lider.patch(`${C}/${delC2}/salida`).send({ autoriza: true, motivo: "Puede salir" }))
        .status
    ).toBe(404);

    const ok = await lider
      .patch(`${C}/${delC1}/salida`)
      .send({ autoriza: true, motivo: "Falla menor, puede salir" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await c1.get(`${C}/${delC1}`)).body.salida).toBe("autorizada");
  });

  it("el líder llena también su propio checklist y no puede autorizarlo", async () => {
    const propio = await llenar(lider);
    expect(propio.status, JSON.stringify(propio.body)).toBe(201);
    const r = await lider
      .patch(`${C}/${propio.body.id}/salida`)
      .send({ autoriza: true, motivo: "Puede salir" });
    expect(r.status).toBe(403);
  });
});
