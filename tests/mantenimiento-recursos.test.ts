/** tests/mantenimiento-recursos.test.ts
 *
 * «Recursos conectados» del ecosistema de mantenimiento (M12, PR1): GET /mantenimiento/recursos/almacen y
 * /recursos/iperc. Solo lectura; cada vista es opcional y solo la abre quien tiene ESE módulo.
 *
 * 1. Sin Almacén (o sin IPERC) la llamada directa da 403: nada de la tabla ajena sale.
 * 2. Almacén sin Órdenes de trabajo: cifras de órdenes en null, el kit sí se calcula.
 * 3. Almacén con órdenes: líneas abiertas, usadas sin stock, las anuladas y las de órdenes canceladas no cuentan.
 *    El kit del servicio próximo se compara con el stock de hoy.
 * 4. IPERC: autorizado / pendiente / sin autorización según el IPERC aprobado y el estado de la orden.
 * 5. IPERC sin Órdenes de trabajo: todo en null, sin error.
 * 6. Otra empresa no ve nada de esta. */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const R = "/api/erp/mantenimiento";
const OT = "/api/erp/ordenes_trabajo";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("Recursos conectados de Mantenimiento (M12)", () => {
  const empresas: Empresa[] = [];
  let completa: Empresa; // Mantenimiento + Órdenes + Almacén + IPERC
  let sinOrdenes: Empresa; // Mantenimiento + Almacén + IPERC
  let soloMant: Empresa; // solo Mantenimiento
  let otra: Empresa; // igual que `completa`, otra empresa
  let admin: Agente;
  let adminSinOrdenes: Agente;
  let adminSolo: Agente;
  let adminOtra: Agente;

  const modulos = async (e: Empresa, lista: string[]) => {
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
  };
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
    await modulos(e, lista);
    return e;
  };
  const orden = async (ag: Agente, titulo = `Orden ${randomUUID().slice(0, 6)}`) => {
    const r = await ag.post(OT).send({ activo_texto: "Horno 4", titulo });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const repuesto = async (ag: Agente, stock: number) => {
    const codigo = `R-${randomUUID().slice(0, 6)}`;
    const r = await ag
      .post("/api/erp/repuestos")
      .send({ codigo, nombre: `Filtro ${codigo}`, stock, precio: 10 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const anotar = async (ag: Agente, id: number, repuestoId: number, cantidad = 1) => {
    const r = await ag
      .post(`${OT}/${id}/repuestos`)
      .send({ cliente_uuid: randomUUID(), repuesto_id: repuestoId, cantidad });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const sql = (e: Empresa, texto: string, params: unknown[] = []) =>
    withTenant(e.tenant.id, (c) => c.query(texto, params));
  const almacen = (ag: Agente) => ag.get(`${R}/recursos/almacen`);
  const iperc = (ag: Agente) => ag.get(`${R}/recursos/iperc`);

  beforeAll(async () => {
    const todos = ["mantenimiento", "ordenes_trabajo", "repuestos", "iperc"];
    completa = await nueva(todos);
    sinOrdenes = await nueva(["mantenimiento", "repuestos", "iperc"]);
    soloMant = await nueva(["mantenimiento"]);
    otra = await nueva(todos);
    admin = await entrar(completa);
    adminSinOrdenes = await entrar(sinOrdenes);
    adminSolo = await entrar(soloMant);
    adminOtra = await entrar(otra);
  }, 90_000);

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("sin Almacén o sin IPERC la llamada directa da 403 y no sale nada", async () => {
    expect((await almacen(adminSolo)).status).toBe(403);
    expect((await iperc(adminSolo)).status).toBe(403);
    expect((await request(app).get(`${R}/recursos/almacen`)).status).toBe(401);
  });

  it("Almacén sin Órdenes de trabajo: lo de las órdenes va en null y no hay error", async () => {
    const r = await almacen(adminSinOrdenes);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      con_ordenes: false,
      cifras: { en_ordenes_abiertas: null, usados_sin_stock: null, servicios_sin_kit_completo: 0 },
      lineas: [],
      total_lineas: 0,
      servicios: [],
    });
  });

  it("Almacén con órdenes: cuenta abiertas y sin stock; anuladas y órdenes canceladas no cuentan", async () => {
    const hay = await repuesto(admin, 50);
    const agotado = await repuesto(admin, 0);
    const o1 = await orden(admin);
    await anotar(admin, o1, hay, 2);
    const anulada = await anotar(admin, o1, hay, 1);
    expect((await admin.delete(`${OT}/${o1}/repuestos/${anulada}`)).status).toBe(200);
    const o2 = await orden(admin);
    await anotar(admin, o2, agotado, 1);
    // Completar la orden dispara la salida: el que no tiene stock queda «sin_stock».
    expect((await admin.patch(`${OT}/${o2}/estado`).send({ estado: "en_progreso" })).status).toBe(
      200
    );
    const cierre = await admin.patch(`${OT}/${o2}/estado`).send({ estado: "completada" });
    expect(cierre.status, JSON.stringify(cierre.body)).toBe(200);
    const o3 = await orden(admin);
    await anotar(admin, o3, hay, 4);
    expect((await admin.patch(`${OT}/${o3}/estado`).send({ estado: "cancelada" })).status).toBe(
      200
    );

    const r = await almacen(admin);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.con_ordenes).toBe(true);
    expect(r.body.cifras).toMatchObject({ en_ordenes_abiertas: 1, usados_sin_stock: 1 });
    expect(r.body.total_lineas).toBe(2);
    const ids = (r.body.lineas as { orden_id: number }[]).map((l) => l.orden_id);
    expect(ids).toContain(o1);
    expect(ids).toContain(o2);
    expect(ids).not.toContain(o3);
  });

  it("Almacén: el kit del servicio próximo se compara con el stock de hoy (el MP2 incluye lo del MP1)", async () => {
    const alcanza = await repuesto(admin, 50);
    const falta = await repuesto(admin, 1);
    const cod = async (id: number) =>
      (await sql(completa, "SELECT codigo, nombre FROM repuestos WHERE id = $1", [id])).rows[0] as {
        codigo: string;
        nombre: string;
      };
    const [ok, poco] = [await cod(alcanza), await cod(falta)];
    const clave = randomUUID().slice(0, 8);
    const tipo = `Tipo ${clave}`;
    const eq = await admin.post(`${R}/equipos`).send({ placa_codigo: clave, tipo, lectura: 1230 });
    expect(eq.status, JSON.stringify(eq.body)).toBe(201);
    const plan = await admin.post(`${R}/planes`).send({
      tipo_equipo: tipo,
      medida: "horometro",
      intervalo: 250,
      ciclo: [1, 2, 1, 3],
      niveles: {
        "1": { tareas: ["Cambiar aceite"], kit: [{ codigo: ok.codigo, cantidad: 2 }] },
        "2": { tareas: ["Revisar frenos"], kit: [{ codigo: poco.codigo, cantidad: 3 }] },
        "3": { tareas: ["Cambiar correa"] },
      },
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const s = await admin.post(`${R}/preventivo/servicios`).send({
      cliente_uuid: randomUUID(),
      equipo_id: eq.body.id,
      nivel: 1,
      lectura: 1000,
      hecho_en: "2026-01-10T12:00:00Z",
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);

    const r = await almacen(admin);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const servicio = (r.body.servicios as { equipo_id: number }[]).find(
      (x) => x.equipo_id === eq.body.id
    );
    expect(servicio).toMatchObject({ nivel: 2, faltan: 1 });
    expect((servicio as unknown as { kit: unknown[] }).kit).toEqual(
      expect.arrayContaining([
        { codigo: ok.codigo, nombre: ok.nombre, necesita: 2, hay: 50, falta: false },
        { codigo: poco.codigo, nombre: poco.nombre, necesita: 3, hay: 1, falta: true },
      ])
    );
    expect(r.body.cifras.servicios_sin_kit_completo).toBeGreaterThanOrEqual(1);
  });

  it("IPERC: autorizado, pendiente y sin autorización según el IPERC y el estado de la orden", async () => {
    const aprobado = await sql(
      completa,
      `INSERT INTO ipercs (tenant_id, area_frente, usuario_id, estado)
       VALUES ($1, 'Frente 1', $2, 'aprobado') RETURNING id`,
      [completa.tenant.id, completa.usuario.id]
    );
    const borrador = await sql(
      completa,
      `INSERT INTO ipercs (tenant_id, area_frente, usuario_id, estado)
       VALUES ($1, 'Frente 2', $2, 'borrador') RETURNING id`,
      [completa.tenant.id, completa.usuario.id]
    );
    const autorizada = await orden(admin, "IPERC aprobado");
    const pendiente = await orden(admin, "IPERC en borrador");
    const iniciada = await orden(admin, "Iniciada sin IPERC");
    await sql(completa, "UPDATE ordenes_trabajo SET iperc_id = $1 WHERE id = $2", [
      aprobado.rows[0].id,
      autorizada,
    ]);
    await sql(completa, "UPDATE ordenes_trabajo SET iperc_id = $1 WHERE id = $2", [
      borrador.rows[0].id,
      pendiente,
    ]);
    await sql(completa, "UPDATE ordenes_trabajo SET estado = 'en_progreso' WHERE id = $1", [
      iniciada,
    ]);

    const r = await iperc(admin);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const de = (id: number) =>
      (r.body.ordenes as { id: number; estado: string; iperc_estado: string | null }[]).find(
        (o) => o.id === id
      );
    expect(de(autorizada)).toMatchObject({ estado: "autorizado", iperc_estado: "aprobado" });
    expect(de(pendiente)).toMatchObject({ estado: "pendiente", iperc_estado: "borrador" });
    expect(de(iniciada)).toMatchObject({ estado: "sin_autorizacion", iperc_estado: null });
    // Lo que no está autorizado va primero.
    expect(r.body.ordenes[0].estado).toBe("sin_autorizacion");
    expect(r.body.cifras.autorizados).toBe(1);
    expect(r.body.cifras.sin_autorizacion).toBeGreaterThanOrEqual(1);
  });

  it("IPERC sin Órdenes de trabajo: todo en null, sin error", async () => {
    const r = await iperc(adminSinOrdenes);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      con_ordenes: false,
      cifras: { autorizados: null, pendientes: null, sin_autorizacion: null },
      ordenes: [],
      total_ordenes: 0,
    });
  });

  it("resumen del IPERC: las mismas cifras sin la lista; sin Órdenes, null; sin IPERC, 403", async () => {
    const lista = await iperc(admin);
    const r = await admin.get(`${R}/recursos/iperc/resumen`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ con_ordenes: true, cifras: lista.body.cifras });
    expect(r.body.cifras.sin_autorizacion).toBeGreaterThanOrEqual(1);

    const sin = await adminSinOrdenes.get(`${R}/recursos/iperc/resumen`);
    expect(sin.body).toEqual({
      con_ordenes: false,
      cifras: { autorizados: null, pendientes: null, sin_autorizacion: null },
    });
    expect((await adminSolo.get(`${R}/recursos/iperc/resumen`)).status).toBe(403);
    // Otra empresa: nada de esta.
    expect((await adminOtra.get(`${R}/recursos/iperc/resumen`)).body.cifras).toEqual({
      autorizados: 0,
      pendientes: 0,
      sin_autorizacion: 0,
    });
  });

  it("otra empresa no ve las órdenes ni los repuestos de esta", async () => {
    const a = await almacen(adminOtra);
    const i = await iperc(adminOtra);
    expect(a.body.total_lineas).toBe(0);
    expect(i.body.total_ordenes).toBe(0);
  });
});
