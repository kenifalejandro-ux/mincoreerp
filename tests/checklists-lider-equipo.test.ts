/** tests/checklists-lider-equipo.test.ts
 *
 * Los checklists del equipo del líder en Gestión de mantenimiento (#775): con dos líderes y sus conductores, cada uno
 * ve y decide solo lo suyo y lo de su equipo, los filtros no abren lo ajeno y nadie decide su propio checklist.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const C = "/api/erp/checklists";

type Agente = ReturnType<typeof request.agent>;
interface Persona {
  ag: Agente;
  id: string;
}

describe("checklists del equipo del líder", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let lider: Persona;
  let otroLider: Persona;
  let conductor: Persona;
  let ajeno: Persona;
  let unidad: number;
  let unidadAjena: number;
  /** Los ids de los checklists: el del conductor del equipo, el ajeno y el del propio líder. */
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
    const r = await quien.ag.get(`${C}${consulta}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return (r.body.data as { id: number }[]).map((f) => Number(f.id)).sort((a, b) => a - b);
  };
  const decidir = (quien: Persona, id: number, autoriza: boolean) =>
    quien.ag.patch(`${C}/${id}/salida`).send({ autoriza, motivo: "Revisado en cancha" });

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

    lider = await persona("leader_mina", "Líder Uno");
    otroLider = await persona("leader_mina2", "Líder Dos");
    conductor = await persona("conductor_mina", "Conductor Uno");
    ajeno = await persona("conductor_mina", "Conductor Dos");
    for (const [jefe, suyo] of [
      [lider, conductor],
      [otroLider, ajeno],
    ]) {
      const alcance = await admin
        .put(`/api/erp/mantenimiento/lideres/${jefe.id}/alcance`)
        .send({ reglas: [{ tipo: "persona", id: suyo.id }] });
      expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);
    }

    const nuevaUnidad = async () => {
      const alta = await admin
        .post("/api/erp/mantenimiento/equipos")
        .send({ placa_codigo: idUnico("U").slice(-12), tipo: "volquete" });
      expect(alta.status, JSON.stringify(alta.body)).toBe(201);
      return Number(alta.body.id);
    };
    unidad = await nuevaUnidad();
    unidadAjena = await nuevaUnidad();

    const plantilla = await admin
      .post(`${C}/plantillas`)
      .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Luces", critica: false }] });
    expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
    const llenar = async (quien: Persona, equipo_id: number) => {
      const c = await quien.ag.post(C).send({
        equipo_id,
        plantilla_id: Number(plantilla.body.id),
        turno: "dia",
        items: [{ descripcion: "Luces", estado: "malo", observacion: "Faro roto" }],
      });
      expect(c.status, JSON.stringify(c.body)).toBe(201);
      return Number(c.body.id);
    };
    delEquipo = await llenar(conductor, unidad);
    deAjeno = await llenar(ajeno, unidadAjena);
    delLider = await llenar(lider, unidad);
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("cada líder lista lo suyo y lo de su equipo; el administrador, todo", async () => {
    expect(await ids(lider)).toEqual([delEquipo, delLider]);
    expect(await ids(otroLider)).toEqual([deAjeno]);
    expect((await admin.get(C)).body.data).toHaveLength(3);
  });

  it("los filtros por persona, unidad y fecha recortan, y no abren lo ajeno", async () => {
    expect(await ids(lider, `?usuario_id=${conductor.id}`)).toEqual([delEquipo]);
    expect(await ids(lider, `?usuario_id=${ajeno.id}`)).toEqual([]);
    expect(await ids(lider, `?equipo_id=${unidad}`)).toEqual([delEquipo, delLider]);
    expect(await ids(lider, `?equipo_id=${unidadAjena}`)).toEqual([]);
    expect(await ids(lider, `?desde=${hoy}&hasta=${hoy}`)).toEqual([delEquipo, delLider]);
    expect(await ids(lider, "?hasta=2020-01-01")).toEqual([]);
    expect((await lider.ag.get(`${C}?desde=ayer`)).status).toBe(400);
  });

  it("las opciones de los filtros solo traen a su equipo y sus unidades", async () => {
    const r = await lider.ag.get(`${C}/filtros`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.conductores.map((p: { id: string }) => p.id).sort()).toEqual(
      [conductor.id, lider.id].sort()
    );
    expect(r.body.unidades.map((u: { id: number }) => u.id)).toEqual([unidad]);
  });

  it("no ve ni decide el de otro equipo, y no decide el suyo", async () => {
    expect((await lider.ag.get(`${C}/${deAjeno}`)).status).toBe(404);
    expect((await decidir(lider, deAjeno, true)).status).toBe(404);
    expect((await decidir(lider, delLider, true)).status).toBe(403);
  });

  it("autoriza o rechaza el de su conductor una sola vez", async () => {
    const no = await decidir(lider, delEquipo, false);
    expect(no.status, JSON.stringify(no.body)).toBe(200);
    expect(await ids(lider, "?salida=por_autorizar")).toEqual([delLider]);
    expect((await decidir(lider, delEquipo, true)).status).toBe(409);
  });
});
