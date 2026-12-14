/** F4: antes de trabajar la OT que nace de un checklist firma quien lo llenó y, según la empresa, el líder
 *  firma la recepción y la pasa al jefe. */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";
const CK = "/api/erp/checklists";
const ORIGEN = "http://localhost:5173";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;

describe("Pasos de la OT de falla (F4)", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let conductor: Agente;
  let otroConductor: Agente;
  let lider: Agente;
  let liderAjeno: Agente;
  let jefe: Agente;
  let mecanicoId: string;
  let plantillaId: number;

  const modulos = async (lista: string[]) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: lista.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const TODOS = ["ordenes_trabajo", "mantenimiento", "checklists", "firmas"];

  const alta = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const r = await admin.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: r.body.id as string };
  };

  const modo = async (recepcion_ot_falla: string) => {
    const r = await admin.put("/api/erp/mantenimiento/config").send({ recepcion_ot_falla });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };

  /** El conductor llena un checklist con una falla crítica: devuelve la orden que nace. */
  const ordenDeFalla = async (quien: Agente = conductor) => {
    const titulo = idUnico("Activo");
    const r = await quien.post(CK).send({
      plantilla_id: plantillaId,
      activo_texto: titulo,
      items: [{ descripcion: "Frenos", estado: "malo" }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const lista = await admin.get(OT);
    const orden = lista.body.data.find((o: { titulo: string }) => o.titulo.includes(titulo));
    expect(orden, "la falla crítica abre su orden").toBeTruthy();
    return Number(orden.id);
  };

  const firmar = async (quien: Agente, tipo: string, id: number) => {
    const r = await quien
      .post(`/api/erp/firmas/registros/${tipo}/${id}/dibujada`)
      .set("Origin", ORIGEN)
      .send({ firmaPng: PNG });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const pasos = async (quien: Agente, id: number) => {
    const r = await quien.get(`${OT}/${id}/pasos`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.pasos;
  };
  const asignar = (id: number) =>
    jefe.patch(`${OT}/${id}/asignado`).send({ asignado_a: mecanicoId });
  const pasar = (quien: Agente, id: number) => quien.patch(`${OT}/${id}/pasar-al-jefe`);

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    await modulos(TODOS);
    admin = request.agent(app);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });

    const c = await alta("conductor_mina", "Conductor Uno");
    const c2 = await alta("conductor_mina", "Conductor Dos");
    const l = await alta("leader_mina", "Líder Uno");
    const l2 = await alta("leader_mina", "Líder Sin Equipo");
    conductor = c.ag;
    otroConductor = c2.ag;
    lider = l.ag;
    liderAjeno = l2.ag;
    jefe = (await alta("jefe_mantenimiento", "Jefe Uno")).ag;
    mecanicoId = (await alta("mecanico", "Mecánico Uno")).id;

    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${l.id}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: c.id }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);

    const plantilla = await admin
      .post(`${CK}/plantillas`)
      .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Frenos", critica: true }] });
    expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
    plantillaId = Number(plantilla.body.id);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("sin la regla encendida todo sigue como antes", async () => {
    const id = await ordenDeFalla();
    expect(await pasos(admin, id)).toBeNull();
    expect((await asignar(id)).status).toBe(200);
  });

  it("modo líder: sin las dos firmas y sin pasarla no se asigna ni se empieza", async () => {
    await modo("lider");
    const id = await ordenDeFalla();

    const bloqueada = await asignar(id);
    expect(bloqueada.status).toBe(409);
    expect(bloqueada.body.message).toContain("líder");
    expect((await jefe.patch(`${OT}/${id}/estado`).send({ estado: "en_progreso" })).status).toBe(
      409
    );
    const porPut = await jefe.put(`${OT}/${id}`).send({
      titulo: "Frenos",
      tipo: "correctivo",
      prioridad: "alta",
      activo_texto: "Activo",
      asignado_a: mecanicoId,
    });
    expect(porPut.status, JSON.stringify(porPut.body)).toBe(409);

    expect((await pasar(lider, id)).body.message).toContain("Primero firma");
    await firmar(lider, "ot_recepcion", id);
    expect((await pasar(lider, id)).body.message).toContain("Conductor Uno");

    // Que firme otro conductor no cuenta: solo quien llenó el checklist.
    await firmar(otroConductor, "ot_confirmacion_conductor", id);
    expect((await pasar(lider, id)).status).toBe(409);
    expect((await pasos(jefe, id)).conductor_firmo_en).toBeNull();

    await firmar(conductor, "ot_confirmacion_conductor", id);
    // Con las firmas pero sin pasarla, el jefe todavía no asigna.
    expect((await asignar(id)).status).toBe(409);
    expect((await pasar(lider, id)).status).toBe(200);
    expect((await pasar(lider, id)).status).toBe(200);
    expect(await pasos(jefe, id)).toMatchObject({ recepcion: "lider", libre: true });
    expect((await asignar(id)).status).toBe(200);
  });

  it("solo el líder del equipo la pasa, y el líder no gana otras escrituras", async () => {
    await modo("lider");
    const id = await ordenDeFalla();
    expect((await pasar(liderAjeno, id)).status).toBe(404);
    expect((await pasar(conductor, id)).status).toBe(403);
    expect((await pasar(jefe, id)).status).toBe(403);
    expect((await lider.patch(`${OT}/${id}/estado`).send({ estado: "cancelada" })).status).toBe(
      403
    );
    expect((await lider.patch(`${OT}/${id}/asignado`).send({ asignado_a: null })).status).toBe(403);
  });

  it("modo jefe: llega sin el líder, pero espera la firma del conductor", async () => {
    await modo("jefe");
    const id = await ordenDeFalla();
    const bloqueada = await asignar(id);
    expect(bloqueada.status).toBe(409);
    expect(bloqueada.body.message).toContain("Conductor Uno");
    expect((await pasar(lider, id)).status).toBe(409);
    await firmar(conductor, "ot_confirmacion_conductor", id);
    expect((await asignar(id)).status).toBe(200);
  });

  it("cancelar siempre se puede y apagar la regla libera las órdenes", async () => {
    await modo("jefe");
    const cancelada = await ordenDeFalla();
    expect(
      (await jefe.patch(`${OT}/${cancelada}/estado`).send({ estado: "cancelada" })).status
    ).toBe(200);

    const id = await ordenDeFalla();
    await modo("sin_pasos");
    expect(await pasos(admin, id)).toBeNull();
    expect((await asignar(id)).status).toBe(200);
  });

  it("sin el módulo Firmas no hay pasos que bloqueen", async () => {
    await modo("jefe");
    const antes = await ordenDeFalla();
    await modulos(TODOS.filter((m) => m !== "firmas"));
    expect(await pasos(admin, antes)).toBeNull();
    const id = await ordenDeFalla(admin);
    expect(
      (await admin.patch(`${OT}/${id}/asignado`).send({ asignado_a: mecanicoId })).status
    ).toBe(200);
    await modulos(TODOS);
  });
});
