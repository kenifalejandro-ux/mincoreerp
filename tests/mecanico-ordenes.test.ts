/** tests/mecanico-ordenes.test.ts
 *
 * El perfil del mecánico: ve solo las órdenes que tiene asignadas; las inicia, marca tareas, anota repuestos y
 * las completa. No ve precios ni costos, y no crea, edita, asigna, cancela ni elimina.
 */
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

describe("El mecánico en las órdenes de trabajo", () => {
  let tenantId: string;
  const admin = request.agent(app);
  let ana: Agente;
  let beto: Agente;
  let anaId: string;
  let betoId: string;
  let propia: number;
  let ajena: number;

  const nueva = async (titulo: string, asignado: string) => {
    const r = await admin.post(OT).send({
      activo_texto: "Horno 4",
      titulo,
      asignado_a: asignado,
      tareas: [{ descripcion: "Revisar" }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    const mods = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["ordenes_trabajo", "repuestos"].includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(mods.status).toBe(200);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    const mecanico = async (nombre: string) => {
      const dni = dniUnico();
      const r = await admin
        .post("/api/erp/usuarios")
        .send({ nombre, dni, password: PASSWORD, rol: "mecanico" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const ag = request.agent(app);
      const login = await ag
        .post("/api/auth/login")
        .send({ tenantSlug: e.tenant.slug, identificador: dni, password: PASSWORD });
      expect(login.status).toBe(200);
      const u = login.body.usuario ?? login.body;
      expect(u.modulosPermitidos).toEqual(["ordenes_trabajo"]);
      return { ag, id: r.body.id as string };
    };
    const a = await mecanico("Ana");
    const b = await mecanico("Beto");
    ana = a.ag;
    anaId = a.id;
    beto = b.ag;
    betoId = b.id;
    propia = await nueva("Frenos", a.id);
    ajena = await nueva("Luces", b.id);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("ve solo las órdenes que tiene asignadas", async () => {
    const lista = await ana.get(OT);
    expect(lista.status).toBe(200);
    expect(lista.body.data.map((o: { id: number }) => o.id)).toEqual([propia]);
    expect((await ana.get(`${OT}/${ajena}`)).status).toBe(404);
    expect((await ana.get(`${OT}/resumen`)).body.abiertas).toBe(1);
  });

  it("no toca la orden de otro", async () => {
    expect((await ana.patch(`${OT}/${ajena}/estado`).send({ estado: "en_progreso" })).status).toBe(
      404
    );
    expect((await ana.patch(`${OT}/${ajena}/tareas`).send({ marcar: [] })).status).toBe(404);
    const rep = await ana
      .post(`${OT}/${ajena}/repuestos`)
      .send({ cliente_uuid: randomUUID(), descripcion: "Foco", cantidad: 1 });
    expect(rep.status).toBe(404);
  });

  it("no crea, edita, asigna, cancela, elimina ni ve costos", async () => {
    expect((await ana.post(OT).send({ activo_texto: "X", titulo: "Y" })).status).toBe(403);
    expect((await ana.put(`${OT}/${propia}`).send({ titulo: "Otro" })).status).toBe(403);
    expect((await ana.patch(`${OT}/${propia}/asignado`).send({ asignado_a: null })).status).toBe(
      403
    );
    expect((await ana.delete(`${OT}/${propia}`)).status).toBe(403);
    expect((await ana.patch(`${OT}/${propia}/estado`).send({ estado: "cancelada" })).status).toBe(
      403
    );
    expect((await ana.get(`${OT}/${propia}/costos`)).status).toBe(403);
    expect((await ana.get(`${OT}/mecanicos`)).status).toBe(403);
  });

  it("inicia, marca la tarea, anota y quita su repuesto sin ver precios, y completa", async () => {
    expect((await ana.patch(`${OT}/${propia}/estado`).send({ estado: "en_progreso" })).status).toBe(
      200
    );
    const orden = (await ana.get(`${OT}/${propia}`)).body;
    const tarea = orden.tareas[0].id as number;
    const marcada = await ana
      .patch(`${OT}/${propia}/tareas`)
      .send({ marcar: [{ id: tarea, hecha: true }] });
    expect(marcada.status, JSON.stringify(marcada.body)).toBe(200);
    expect(
      (await ana.patch(`${OT}/${propia}/tareas`).send({ agregar: [{ descripcion: "Otra" }] }))
        .status
    ).toBe(403);

    const conPrecio = await ana.post(`${OT}/${propia}/repuestos`).send({
      cliente_uuid: randomUUID(),
      descripcion: "Pastillas",
      cantidad: 1,
      precio_unitario: 9,
    });
    expect(conPrecio.status).toBe(403);
    const delAdmin = await admin
      .post(`${OT}/${propia}/repuestos`)
      .send({ cliente_uuid: randomUUID(), descripcion: "Disco", cantidad: 1, precio_unitario: 50 });
    expect(delAdmin.status).toBe(201);
    const mia = await ana
      .post(`${OT}/${propia}/repuestos`)
      .send({ cliente_uuid: randomUUID(), descripcion: "Pastillas", cantidad: 2 });
    expect(mia.status, JSON.stringify(mia.body)).toBe(201);
    expect(mia.body).not.toHaveProperty("precio_unitario");
    const lineas = (await ana.get(`${OT}/${propia}/repuestos`)).body.lineas;
    expect(lineas).toHaveLength(2);
    expect(lineas.every((l: object) => !("precio_unitario" in l))).toBe(true);
    expect((await ana.delete(`${OT}/${propia}/repuestos/${delAdmin.body.id}`)).status).toBe(403);
    expect((await ana.delete(`${OT}/${propia}/repuestos/${mia.body.id}`)).status).toBe(200);

    const lista = await ana.patch(`${OT}/${propia}/estado`).send({
      estado: "completada",
      observaciones_cierre: "Listo",
      fecha_cierre: "2020-01-01T00:00:00Z",
    });
    expect(lista.status, JSON.stringify(lista.body)).toBe(200);
    // La hora de cierre la pone el momento, no lo que mande.
    expect(new Date(lista.body.fecha_cierre).getFullYear()).toBeGreaterThan(2020);
    expect((await ana.get(`${OT}/${propia}`)).body.asignado_a).toBe(anaId);
  });

  it("si le quitan la orden, deja de verla", async () => {
    const id = await nueva("Engrase", anaId);
    await admin.patch(`${OT}/${id}/asignado`).send({ asignado_a: null });
    expect((await ana.get(`${OT}/${id}`)).status).toBe(404);
    expect((await beto.get(`${OT}/${id}`)).status).toBe(404);
  });

  it("el resumen cuenta sus pendientes y vencimientos, no los de otro mecánico", async () => {
    const hoy = await nueva("Pendiente de hoy", anaId);
    const vencida = await nueva("Trabajo vencido", anaId);
    const ajenaVencida = await nueva("Vencida de Beto", betoId);
    await admin.patch(`${OT}/${vencida}/estado`).send({ estado: "en_progreso" });

    await withTenant(tenantId, (client) =>
      client.query(
        `UPDATE ordenes_trabajo
            SET fecha_limite = CASE
              WHEN id = $2 THEN (now() AT TIME ZONE 'America/Lima')::date
              ELSE (now() AT TIME ZONE 'America/Lima')::date - 1
            END
          WHERE tenant_id = $1 AND id IN ($2, $3, $4)`,
        [tenantId, hoy, vencida, ajenaVencida]
      )
    );

    const resumen = await ana.get(`${OT}/mecanico/resumen`);
    expect(resumen.status, JSON.stringify(resumen.body)).toBe(200);
    expect(resumen.body).toEqual({
      pendiente: 1,
      en_progreso: 1,
      vencido: 1,
      vence_hoy: 1,
    });
  });
});
