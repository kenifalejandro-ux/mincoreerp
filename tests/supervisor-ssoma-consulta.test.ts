/** tests/supervisor-ssoma-consulta.test.ts
 *
 * El supervisor SSOMA (#736) ve en consulta todo el proceso de lo suyo: checklists de todos, las órdenes que
 * nacieron de un checklist y el IPERC. No ve el resto del taller, no ve costos y no escribe nada.
 */
import { randomUUID } from "node:crypto";

import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { moduloPorDefectoDeRol } from "../src/server/services/perfilesDefaults";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";

type Agente = ReturnType<typeof request.agent>;

describe("perfil supervisor SSOMA: consulta de lo suyo", () => {
  let tenantId: string;
  let admin: Agente;
  let ssoma: Agente;
  let usuarioSsoma: { modulosPermitidos: string[]; modulosConsulta: string[] };
  let deChecklist: number;
  let manual: number;

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    const mods = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["ordenes_trabajo", "repuestos", "mantenimiento", "checklists", "iperc"].includes(
            m.id
          )
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(mods.status).toBe(200);

    admin = request.agent(app);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });

    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "Ing. SSOMA", dni, password: PASSWORD, rol: "supervisor_ssoma" });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    ssoma = request.agent(app);
    const login = await ssoma
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    usuarioSsoma = login.body.usuario ?? login.body;

    const crear = async (titulo: string) => {
      const r = await admin.post(OT).send({ titulo, activo_texto: "Volquete MIN-1" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return r.body.id as number;
    };
    manual = await crear("Cambio de aceite");
    deChecklist = await crear("Falla de frenos del checklist");
    await withTenant(tenantId, (cl) =>
      cl.query("UPDATE ordenes_trabajo SET origen = 'checklist' WHERE tenant_id = $1 AND id = $2", [
        tenantId,
        deChecklist,
      ])
    );
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("recibe Checklists, Órdenes de trabajo, IPERC y Mantenimiento: consulta, salvo IPERC (líneas base)", () => {
    for (const modulo of ["checklists", "ordenes_trabajo", "iperc", "mantenimiento"]) {
      expect(usuarioSsoma.modulosPermitidos, modulo).toContain(modulo);
    }
    for (const modulo of ["checklists", "ordenes_trabajo", "mantenimiento"]) {
      expect(usuarioSsoma.modulosConsulta, modulo).toContain(modulo);
    }
    // En IPERC opera: crea y aprueba las líneas base (#771). No llena un IPERC: esa ruta no es suya.
    expect(usuarioSsoma.modulosConsulta).not.toContain("iperc");
    for (const fuera of ["repuestos", "equipos", "combustible", "viajes"]) {
      expect(usuarioSsoma.modulosPermitidos, fuera).not.toContain(fuera);
    }
  });

  it("por defecto el perfil nuevo trae esos cuatro módulos (IPERC operando) y nada de Almacén", () => {
    for (const modulo of ["checklists", "ordenes_trabajo", "mantenimiento"]) {
      expect(moduloPorDefectoDeRol("supervisor_ssoma", modulo), modulo).toEqual({
        asignado: true,
        nivel: "consultas",
      });
    }
    expect(moduloPorDefectoDeRol("supervisor_ssoma", "iperc")).toEqual({
      asignado: true,
      nivel: "operar",
    });
    expect(moduloPorDefectoDeRol("supervisor_ssoma", "repuestos").asignado).toBe(false);
    expect(moduloPorDefectoDeRol("supervisor_ssoma", "equipos").asignado).toBe(false);
  });

  it("de las órdenes ve solo las que nacieron de un checklist", async () => {
    const lista = await ssoma.get(OT);
    expect(lista.status).toBe(200);
    const ids = lista.body.data.map((o: { id: number }) => o.id);
    expect(ids).toContain(deChecklist);
    expect(ids).not.toContain(manual);
    expect((await ssoma.get(`${OT}/${deChecklist}`)).status).toBe(200);
    expect((await ssoma.get(`${OT}/${manual}`)).status).toBe(404);
  });

  it("el administrador sigue viendo las dos", async () => {
    const ids = (await admin.get(OT)).body.data.map((o: { id: number }) => o.id);
    expect(ids).toEqual(expect.arrayContaining([deChecklist, manual]));
  });

  it("ve el IPERC y los checklists, y no escribe nada", async () => {
    expect((await ssoma.get("/api/erp/iperc")).status).toBe(200);
    expect((await ssoma.get("/api/erp/checklists")).status).toBe(200);
    expect(
      (await ssoma.post(OT).send({ titulo: "No", activo_texto: "Volquete MIN-1" })).status
    ).toBe(403);
    expect((await ssoma.put(`${OT}/${deChecklist}`).send({ titulo: "No" })).status).toBe(403);
    expect((await ssoma.delete(`${OT}/${deChecklist}`)).status).toBe(403);
    expect((await ssoma.post("/api/erp/iperc").send({})).status).toBe(403);
    expect((await ssoma.post("/api/erp/checklists").send({})).status).toBe(403);
  });

  it("no ve costos ni precios de las órdenes", async () => {
    await admin.post(`${OT}/${deChecklist}/repuestos`).send({
      cliente_uuid: randomUUID(),
      descripcion: "Pastillas de freno",
      cantidad: 1,
      precio_unitario: 80,
    });
    expect((await ssoma.get(`${OT}/${deChecklist}/costos`)).status).toBe(403);
    expect((await ssoma.get(`${OT}/repuestos/catalogo?q=x`)).status).toBe(403);
    const usados = await ssoma.get(`${OT}/${deChecklist}/repuestos`);
    expect(usados.status).toBe(200);
    expect(usados.body.lineas.length).toBeGreaterThan(0);
    expect(usados.body.lineas.every((l: object) => !("precio_unitario" in l))).toBe(true);
  });

  it("en Mantenimiento lee el Centro, los Indicadores y el estado del IPERC; nada más", async () => {
    expect((await ssoma.get("/api/erp/mantenimiento/resumen")).status).toBe(200);
    expect((await ssoma.get("/api/erp/mantenimiento/recursos/iperc")).status).toBe(200);
    expect((await ssoma.get("/api/erp/mantenimiento/areas")).status).toBe(403);
    expect((await ssoma.get("/api/erp/mantenimiento/recursos/almacen")).status).toBe(403);
    expect((await ssoma.get("/api/erp/mantenimiento/equipos")).status).toBe(403);
    expect((await ssoma.get("/api/erp/mantenimiento/preventivo")).status).toBe(403);
  });
});
