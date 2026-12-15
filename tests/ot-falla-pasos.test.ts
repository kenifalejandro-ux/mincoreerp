/** F4: la OT que nace de un checklist se trabaja sin esperar a nadie, pero no se completa sin la firma de quien
 *  lo llenó. Según la empresa, el líder además firma la recepción y la pasa al jefe. */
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
  let mecanico: Agente;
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
  const estado = (id: number, nuevo: string) =>
    jefe.patch(`${OT}/${id}/estado`).send({ estado: nuevo });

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
    const m = await alta("mecanico", "Mecánico Uno");
    mecanicoId = m.id;
    mecanico = m.ag;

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

  it("modo líder: se trabaja con pasos pendientes, pero no se completa sin la firma", async () => {
    await modo("lider");
    const id = await ordenDeFalla();

    expect((await asignar(id)).status).toBe(200);
    expect((await estado(id, "en_progreso")).status).toBe(200);
    const sinFirma = await estado(id, "completada");
    expect(sinFirma.status, JSON.stringify(sinFirma.body)).toBe(409);
    expect(sinFirma.body.message).toContain("Conductor Uno");

    expect((await pasar(lider, id)).body.message).toContain("Primero firma");
    await firmar(lider, "ot_recepcion", id);
    expect((await pasar(lider, id)).body.message).toContain("Conductor Uno");

    // Que firme otro conductor no cuenta: solo quien llenó el checklist.
    await firmar(otroConductor, "ot_confirmacion_conductor", id);
    expect((await estado(id, "completada")).status).toBe(409);
    expect((await pasos(jefe, id)).conductor_firmo_en).toBeNull();

    await firmar(conductor, "ot_confirmacion_conductor", id);
    // Con la firma se completa aunque el líder no la haya pasado; él la pasa después, como registro.
    expect((await estado(id, "completada")).status).toBe(200);
    expect((await pasos(jefe, id)).pasada_al_jefe_en).toBeNull();
    expect((await pasar(lider, id)).status).toBe(200);
    expect((await pasar(lider, id)).status).toBe(200);
    expect((await pasos(jefe, id)).pasada_al_jefe_en).not.toBeNull();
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

  it("modo jefe: sin líder, y se completa solo con la firma del conductor", async () => {
    await modo("jefe");
    const id = await ordenDeFalla();
    expect((await asignar(id)).status).toBe(200);
    expect((await estado(id, "en_progreso")).status).toBe(200);
    expect((await estado(id, "completada")).status).toBe(409);
    expect((await pasar(lider, id)).status).toBe(409);
    await firmar(conductor, "ot_confirmacion_conductor", id);
    expect((await estado(id, "completada")).status).toBe(200);
  });

  it("el mecánico ve los pasos solo de las órdenes que tiene asignadas", async () => {
    await modo("lider");
    const suya = await ordenDeFalla();
    const ajena = await ordenDeFalla();
    expect((await asignar(suya)).status).toBe(200);

    const propia = await mecanico.get(`${OT}/${suya}/pasos`);
    expect(propia.status, JSON.stringify(propia.body)).toBe(200);
    expect(propia.body.pasos.conductor.nombre).toBe("Conductor Uno");
    expect(propia.body.pasos.conductor_firmo_en).toBeNull();
    expect((await mecanico.get(`${OT}/${ajena}/pasos`)).status).toBe(404);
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
    expect((await estado(id, "en_progreso")).status).toBe(200);
    expect((await estado(id, "completada")).status).toBe(200);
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
