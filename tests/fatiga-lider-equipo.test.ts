/** tests/fatiga-lider-equipo.test.ts
 *
 * La fatiga del equipo del líder en Gestión de mantenimiento (#776): cada líder ve solo lo suyo y lo de su gente, los
 * filtros no abren lo ajeno y «lo que me toca firmar» sale según quién pregunta.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { puedeRevisar } from "../client/src/components/mantenimiento/fatigaMantenimiento";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const F = "/api/erp/fatiga";
const ORIGEN = "http://localhost:3000";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";
const SANO = ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({ respuesta }));

type Agente = ReturnType<typeof request.agent>;
interface Persona {
  ag: Agente;
  id: string;
}

describe("fatiga del equipo del líder", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let lider: Persona;
  let otroLider: Persona;
  let conductor: Persona;
  let ajeno: Persona;
  let ssoma: Persona;
  let delEquipo: number;
  let deAjeno: number;
  let delLider: number;
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());

  const persona = async (rol: string, nombre: string): Promise<Persona> => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    await withTenant(tenantId, (c) =>
      c.query("UPDATE usuarios SET debe_cambiar_password = false WHERE id = $1", [alta.body.id])
    );
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: alta.body.id as string };
  };
  const ids = async (quien: Persona, consulta = "") => {
    const r = await quien.ag.get(`${F}${consulta}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return (r.body.data as { id: number }[]).map((f) => Number(f.id)).sort((a, b) => a - b);
  };
  const revisar = async (quien: Persona, id: number) => {
    const r = await quien.ag
      .post(`/api/erp/firmas/registros/fatiga_revision/${id}/dibujada`)
      .set("Origin", ORIGEN)
      .send({ firmaPng: PNG });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  };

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
          estado: ["fatiga", "firmas", "mantenimiento"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);

    lider = await persona("leader_mina", "Líder Uno");
    otroLider = await persona("leader_mina2", "Líder Dos");
    conductor = await persona("conductor_mina", "Conductor Uno");
    ajeno = await persona("conductor_mina", "Conductor Dos");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");
    for (const [jefe, suyo] of [
      [lider, conductor],
      [otroLider, ajeno],
    ]) {
      const alcance = await admin
        .put(`/api/erp/mantenimiento/lideres/${jefe.id}/alcance`)
        .send({ reglas: [{ tipo: "persona", id: suyo.id }] });
      expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);
    }
    const llenar = async (quien: Persona) => {
      const f = await quien.ag.post(F).send({ licencia: "A-IIb", respuestas: SANO });
      expect(f.status, JSON.stringify(f.body)).toBe(201);
      return Number(f.body.id);
    };
    delEquipo = await llenar(conductor);
    deAjeno = await llenar(ajeno);
    delLider = await llenar(lider);
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("los filtros por persona y fecha recortan, y no abren lo ajeno", async () => {
    expect(await ids(lider)).toEqual([delEquipo, delLider]);
    expect(await ids(lider, `?usuario_id=${conductor.id}`)).toEqual([delEquipo]);
    expect(await ids(lider, `?usuario_id=${ajeno.id}`)).toEqual([]);
    expect(await ids(lider, `?desde=${hoy}&hasta=${hoy}`)).toEqual([delEquipo, delLider]);
    expect(await ids(lider, "?hasta=2020-01-01")).toEqual([]);
    expect((await lider.ag.get(`${F}?desde=ayer`)).status).toBe(400);
  });

  it("las personas del filtro son solo las de su alcance", async () => {
    const r = await lider.ag.get(`${F}/personas`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.map((p: { id: string }) => p.id).sort()).toEqual([conductor.id, lider.id].sort());
  });

  it("«lo que me toca firmar»: al líder, sus conductores; a SSOMA, los líderes; al admin, nada", async () => {
    expect(await ids(lider, "?revision=mia")).toEqual([delEquipo]);
    expect(await ids(otroLider, "?revision=mia")).toEqual([deAjeno]);
    expect(await ids(ssoma, "?revision=mia")).toEqual([delLider]);
    expect((await admin.get(`${F}?revision=mia`)).body.data).toEqual([]);
    // «pendiente» sigue igual que antes: todo lo que falta revisar de lo que se ve.
    expect(await ids(lider, "?revision=pendiente")).toEqual([delEquipo, delLider]);
  });

  it("firmada la revisión, sale de sus pendientes y queda con su nombre", async () => {
    await revisar(lider, delEquipo);
    expect(await ids(lider, "?revision=mia")).toEqual([]);
    const una = await lider.ag.get(`${F}/${delEquipo}`);
    expect(una.body.revision?.por_nombre).toBe("Líder Uno");
    expect((await lider.ag.get(`${F}/${deAjeno}`)).status).toBe(404);
  });

  it("el botón de firmar sale solo a quien le toca", () => {
    const f = { revisa: "lider" as const, revision: null, usuario_id: "c" };
    expect(puedeRevisar(f, { id: "l", rol: "leader_mina" })).toBe(true);
    expect(puedeRevisar(f, { id: "s", rol: "supervisor_ssoma" })).toBe(false);
    expect(puedeRevisar(f, { id: "c", rol: "leader_mina" })).toBe(false);
    expect(puedeRevisar({ ...f, revisa: "ssoma" }, { id: "s", rol: "supervisor_ssoma" })).toBe(
      true
    );
    expect(puedeRevisar({ ...f, revisa: "ssoma" }, { id: "l", rol: "leader_mina" })).toBe(false);
    expect(puedeRevisar(f, { id: "a", rol: "admin" })).toBe(false);
  });
});
