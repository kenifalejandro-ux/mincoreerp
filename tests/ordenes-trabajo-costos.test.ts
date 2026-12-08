/** tests/ordenes-trabajo-costos.test.ts
 *
 * M14, PR 1: horas de taller y servicios externos de una orden de trabajo (anotar, listar, quitar). Lo básico; los
 * ataques los agrega QA.
 *
 * 1. Horas con y sin mecánico; servicios con y sin proveedor; montos y horas redondeados a 2 decimales.
 * 2. Con SOLO Órdenes de trabajo: todo funciona (no lee ningún otro módulo).
 * 3. Reglas: orden completada sí, cancelada no; fecha futura o inexistente, horas fuera de 0-24, monto negativo, mecánico de otra
 *    empresa, reintento con el mismo código, quitar de otra orden, perfil Lectura, otra empresa.
 * 4. Auditoría de anotar y quitar.
 * 5. La tarifa por hora (M14, PR 3): viene de Mantenimiento solo si la empresa lo tiene.
 */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, pool } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

interface Costos {
  con_mantenimiento: boolean;
  tarifa_hora: number | null;
  horas: {
    id: number;
    mecanico_id: string | null;
    mecanico: string | null;
    fecha: string;
    horas: number;
    nota: string | null;
    anotado_por: string;
  }[];
  servicios: {
    id: number;
    descripcion: string;
    proveedor: string | null;
    monto: number;
    anotado_por: string;
  }[];
}

/** Ayer en Lima, como AAAA-MM-DD. */
const ayerEnLima = () =>
  new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Lima" });
const pasadoMananaEnLima = () =>
  new Date(Date.now() + 2 * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });

describe("Horas y servicios de la orden de trabajo (M14)", () => {
  const empresas: Empresa[] = [];
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;

  const entrar = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  const nueva = async (lista: string[]) => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: lista.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    return e;
  };
  const persona = async (e: Empresa, ag: Agente, rol: string) => {
    const dni = dniUnico();
    const alta = await ag
      .post("/api/erp/usuarios")
      .send({ nombre: `P ${rol}`, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const sesion = request.agent(app);
    const res = await sesion
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, identificador: dni, password: PASSWORD });
    expect(res.status).toBe(200);
    return { sesion, id: alta.body.id as string };
  };
  const orden = async (ag: Agente) => {
    const r = await ag
      .post(OT)
      .send({ activo_texto: "Horno 4", titulo: `Orden ${randomUUID().slice(0, 6)}` });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const horas = (extra: object = {}) => ({
    cliente_uuid: randomUUID(),
    fecha: ayerEnLima(),
    horas: 3.5,
    ...extra,
  });
  const servicio = (extra: object = {}) => ({
    cliente_uuid: randomUUID(),
    descripcion: "Rectificado de culata",
    monto: 850,
    ...extra,
  });
  const costos = async (ag: Agente, id: number) => {
    const r = await ag.get(`${OT}/${id}/costos`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as Costos;
  };

  beforeAll(async () => {
    a = await nueva(["ordenes_trabajo"]);
    b = await nueva(["ordenes_trabajo"]);
    admin = await entrar(a);
    adminB = await entrar(b);
  });

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("anota horas con y sin mecánico, y servicios con y sin proveedor", async () => {
    const id = await orden(admin);
    const mecanico = await persona(a, admin, "operador");
    const h1 = await admin
      .post(`${OT}/${id}/horas`)
      .send(horas({ mecanico_id: mecanico.id, horas: 2.555, nota: "  Cambio de frenos " }));
    expect(h1.status, JSON.stringify(h1.body)).toBe(201);
    expect(h1.body).toMatchObject({
      mecanico_id: mecanico.id,
      mecanico: "P operador",
      fecha: ayerEnLima(),
      horas: 2.56,
      nota: "Cambio de frenos",
    });
    expect((await admin.post(`${OT}/${id}/horas`).send(horas())).status).toBe(201);

    const s1 = await admin
      .post(`${OT}/${id}/servicios`)
      .send(servicio({ proveedor: "Torno Hnos.", monto: 1234.567 }));
    expect(s1.status, JSON.stringify(s1.body)).toBe(201);
    expect(s1.body).toMatchObject({ proveedor: "Torno Hnos.", monto: 1234.57 });
    expect((await admin.post(`${OT}/${id}/servicios`).send(servicio())).status).toBe(201);

    const c = await costos(admin, id);
    expect(c.horas.map((h) => h.horas)).toEqual([2.56, 3.5]);
    expect(c.horas[1]).toMatchObject({ mecanico_id: null, mecanico: null, nota: null });
    expect(c.servicios.map((s) => s.proveedor)).toEqual(["Torno Hnos.", null]);
    expect(c.servicios[0].anotado_por).toBeTruthy();
  });

  it("una orden completada sigue admitiendo horas y servicios; una cancelada, no", async () => {
    const id = await orden(admin);
    const h = await admin.post(`${OT}/${id}/horas`).send(horas());
    for (const estado of ["en_progreso", "completada"]) {
      const r = await admin.patch(`${OT}/${id}/estado`).send({ estado });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    // La factura del taller llega después del cierre.
    const s = await admin.post(`${OT}/${id}/servicios`).send(servicio());
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect((await admin.post(`${OT}/${id}/horas`).send(horas())).status).toBe(201);
    expect((await admin.delete(`${OT}/${id}/horas/${h.body.id}`)).status).toBe(200);
    let c = await costos(admin, id);
    expect([c.horas.length, c.servicios.length]).toEqual([1, 1]);

    const cancelada = await orden(admin);
    const h2 = await admin.post(`${OT}/${cancelada}/horas`).send(horas());
    const s2 = await admin.post(`${OT}/${cancelada}/servicios`).send(servicio());
    const r = await admin.patch(`${OT}/${cancelada}/estado`).send({ estado: "cancelada" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await admin.post(`${OT}/${cancelada}/horas`).send(horas())).status).toBe(409);
    expect((await admin.post(`${OT}/${cancelada}/servicios`).send(servicio())).status).toBe(409);
    expect((await admin.delete(`${OT}/${cancelada}/horas/${h2.body.id}`)).status).toBe(409);
    expect((await admin.delete(`${OT}/${cancelada}/servicios/${s2.body.id}`)).status).toBe(409);
    c = await costos(admin, cancelada);
    expect([c.horas.length, c.servicios.length]).toEqual([1, 1]);
  });

  it("rechaza datos absurdos", async () => {
    const id = await orden(admin);
    const post = (tipo: string, cuerpo: object) => admin.post(`${OT}/${id}/${tipo}`).send(cuerpo);
    expect((await post("horas", horas({ fecha: pasadoMananaEnLima() }))).status).toBe(400);
    expect((await post("horas", horas({ fecha: "2026-02-30" }))).status).toBe(400);
    expect((await post("horas", horas({ fecha: "ayer" }))).status).toBe(400);
    expect((await post("horas", horas({ horas: 0 }))).status).toBe(400);
    expect((await post("horas", horas({ horas: 24.5 }))).status).toBe(400);
    expect((await post("horas", horas({ horas: 24 }))).status).toBe(201);
    expect((await post("horas", horas({ mecanico_id: randomUUID() }))).status).toBe(404);
    expect((await post("horas", horas({ mecanico_id: b.usuario.id }))).status).toBe(404);
    expect((await post("servicios", servicio({ monto: -1 }))).status).toBe(400);
    expect((await post("servicios", servicio({ descripcion: "   " }))).status).toBe(400);
    expect((await post("servicios", servicio({ extra: 1 }))).status).toBe(400);
    expect((await post("servicios", servicio({ monto: 0 }))).status).toBe(201);
    const c = await costos(admin, id);
    expect([c.horas.length, c.servicios.length]).toEqual([1, 1]);
  });

  it("un reintento con el mismo código no repite la línea", async () => {
    const id = await orden(admin);
    const cuerpo = horas();
    expect((await admin.post(`${OT}/${id}/horas`).send(cuerpo)).status).toBe(201);
    const otra = await admin.post(`${OT}/${id}/horas`).send(cuerpo);
    expect(otra.status).toBe(200);
    const s = servicio();
    expect((await admin.post(`${OT}/${id}/servicios`).send(s)).status).toBe(201);
    expect((await admin.post(`${OT}/${id}/servicios`).send(s)).status).toBe(200);
    const c = await costos(admin, id);
    expect([c.horas.length, c.servicios.length]).toEqual([1, 1]);
    expect(otra.body.id).toBe(c.horas[0].id);
  });

  it("quita líneas de su orden y no de otra", async () => {
    const id = await orden(admin);
    const otra = await orden(admin);
    const h = await admin.post(`${OT}/${id}/horas`).send(horas());
    const s = await admin.post(`${OT}/${id}/servicios`).send(servicio());
    expect((await admin.delete(`${OT}/${otra}/horas/${h.body.id}`)).status).toBe(404);
    expect((await admin.delete(`${OT}/${id}/servicios/${h.body.id + 999_999}`)).status).toBe(404);
    expect((await admin.delete(`${OT}/${id}/horas/${h.body.id}`)).status).toBe(200);
    expect((await admin.delete(`${OT}/${id}/servicios/${s.body.id}`)).status).toBe(200);
    const c = await costos(admin, id);
    expect([c.horas.length, c.servicios.length]).toEqual([0, 0]);
  });

  it("Lectura ve pero no anota; otra empresa no ve ni toca", async () => {
    const id = await orden(admin);
    const h = await admin.post(`${OT}/${id}/horas`).send(horas());
    const lectura = await persona(a, admin, "lectura");
    expect((await costos(lectura.sesion, id)).horas).toHaveLength(1);
    expect((await lectura.sesion.post(`${OT}/${id}/horas`).send(horas())).status).toBe(403);
    expect((await lectura.sesion.post(`${OT}/${id}/servicios`).send(servicio())).status).toBe(403);
    expect((await lectura.sesion.delete(`${OT}/${id}/horas/${h.body.id}`)).status).toBe(403);

    expect((await adminB.get(`${OT}/${id}/costos`)).status).toBe(404);
    expect((await adminB.post(`${OT}/${id}/horas`).send(horas())).status).toBe(404);
    expect((await adminB.delete(`${OT}/${id}/horas/${h.body.id}`)).status).toBe(404);
    expect((await costos(admin, id)).horas).toHaveLength(1);
  });

  it("trae la tarifa por hora de Mantenimiento solo si la empresa lo tiene", async () => {
    const id = await orden(admin);
    expect(await costos(admin, id)).toMatchObject({ con_mantenimiento: false, tarifa_hora: null });

    const c = await nueva(["ordenes_trabajo", "mantenimiento"]);
    const ag = await entrar(c);
    const otra = await orden(ag);
    expect(await costos(ag, otra)).toMatchObject({ con_mantenimiento: true, tarifa_hora: null });
    expect((await ag.put("/api/erp/mantenimiento/config").send({ tarifa_hora: 42.5 })).status).toBe(
      200
    );
    const conTarifa = await costos(ag, otra);
    expect(conTarifa.tarifa_hora).toBe(42.5);
    expect(typeof conTarifa.tarifa_hora).toBe("number");
    // Otra empresa no ve esa tarifa.
    expect((await costos(admin, id)).tarifa_hora).toBeNull();
  });

  it("anotar y quitar quedan en la auditoría", async () => {
    const c = await nueva(["ordenes_trabajo"]);
    const ag = await entrar(c);
    const id = await orden(ag);
    const h = await ag.post(`${OT}/${id}/horas`).send(horas({ horas: 2 }));
    const s = await ag.post(`${OT}/${id}/servicios`).send(servicio({ monto: 100 }));
    await ag.delete(`${OT}/${id}/horas/${h.body.id}`);
    await ag.delete(`${OT}/${id}/servicios/${s.body.id}`);
    const filas = (
      await pool.query(
        `SELECT accion, detalle FROM platform_audit_log
          WHERE tenant_id = $1 AND accion IN ('ordenes_trabajo.horas_anotar', 'ordenes_trabajo.horas_quitar',
                'ordenes_trabajo.servicio_anotar', 'ordenes_trabajo.servicio_quitar')
          ORDER BY id`,
        [c.tenant.id]
      )
    ).rows;
    expect(filas.map((f) => f.accion)).toEqual([
      "ordenes_trabajo.horas_anotar",
      "ordenes_trabajo.servicio_anotar",
      "ordenes_trabajo.horas_quitar",
      "ordenes_trabajo.servicio_quitar",
    ]);
    expect(filas[0].detalle).toMatchObject({ ordenTrabajoId: id, horas: 2 });
    expect(filas[3].detalle).toMatchObject({ ordenTrabajoId: id, monto: 100 });
  });
});
