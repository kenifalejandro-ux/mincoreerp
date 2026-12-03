/** tests/mantenimiento-kit.test.ts
 *
 * M10 (cierre) PR1: el kit de repuestos de cada nivel del plan y la falta de repuestos en el calendario. Lo básico;
 * los ataques los agrega QA.
 *
 * 1. Solo Mantenimiento: el kit no se guarda, no hay catálogo, no hay alerta y nada se rompe.
 * 2. Con Almacén: el kit se guarda por código, se ve con nombre, stock y precio de hoy, y un código que no existe se rechaza.
 * 3. Un plan guardado sin `kit` (pantalla vieja) conserva el que tenía; `kit: []` lo vacía.
 * 4. Calendario: un servicio lleva el kit de todos los niveles hasta el suyo; stock justo no falta; un repuesto que ya no
 *    está en el catálogo falta; con la regla apagada no se revisa.
 * 5. Almacén apagado a mitad: el kit se conserva y deja de alertar.
 * 6. El buscador del catálogo, y que otra empresa no vea el catálogo ajeno.
 */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const R = "/api/erp/mantenimiento";
const P = `${R}/preventivo`;

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

const dia = (mas: number) =>
  new Date(Date.now() + mas * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });

interface Faltante {
  codigo: string;
  nombre: string | null;
  necesita: number;
  hay: number | null;
}

describe("Preventivo: kit de repuestos y alerta de falta (M10)", () => {
  const empresas: Empresa[] = [];
  let con: Empresa; // Mantenimiento + Almacén + Órdenes de trabajo
  let solo: Empresa; // solo Mantenimiento
  let otra: Empresa; // Mantenimiento + Almacén (para probar el aislamiento)
  let admin: Agente;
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
  const repuesto = (e: Empresa, codigo: string, nombre: string, stock: number, precio = 10) =>
    withTenant(e.tenant.id, (c) =>
      c.query(
        "INSERT INTO repuestos (tenant_id, codigo, nombre, stock, precio) VALUES ($1, $2, $3, $4, $5)",
        [e.tenant.id, codigo, nombre, stock, precio]
      )
    );
  const fijarStock = (e: Empresa, codigo: string, stock: number) =>
    withTenant(e.tenant.id, (c) =>
      c.query("UPDATE repuestos SET stock = $3 WHERE tenant_id = $1 AND codigo = $2", [
        e.tenant.id,
        codigo,
        stock,
      ])
    );
  const quitarRepuesto = (e: Empresa, codigo: string) =>
    withTenant(e.tenant.id, (c) =>
      c.query("DELETE FROM repuestos WHERE tenant_id = $1 AND codigo = $2", [e.tenant.id, codigo])
    );

  type Kit = { codigo: string; cantidad: number }[];
  const cuerpoDePlan = (tipo: string, kits: Partial<Record<"1" | "2" | "3", Kit>> = {}) => ({
    tipo_equipo: tipo,
    medida: "horometro",
    intervalo: 250,
    ciclo: [1, 2, 1, 3],
    niveles: {
      "1": {
        tareas: ["Cambiar aceite"],
        repuestos: ["Filtro (texto)"],
        ...(kits["1"] && { kit: kits["1"] }),
      },
      "2": { tareas: ["Revisar frenos"], ...(kits["2"] && { kit: kits["2"] }) },
      "3": { tareas: ["Cambiar correa"], ...(kits["3"] && { kit: kits["3"] }) },
    },
  });
  /** Un equipo a 1230 h con su último servicio a 1000 h: le toca el MP2. */
  const equipoConPlan = async (ag: Agente, kits: Partial<Record<"1" | "2" | "3", Kit>> = {}) => {
    const clave = randomUUID().slice(0, 8);
    const tipo = `Tipo ${clave}`;
    const eq = await ag.post(`${R}/equipos`).send({ placa_codigo: clave, tipo, lectura: 1230 });
    expect(eq.status, JSON.stringify(eq.body)).toBe(201);
    const plan = await ag.post(`${R}/planes`).send(cuerpoDePlan(tipo, kits));
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const s = await ag.post(`${P}/servicios`).send({
      cliente_uuid: randomUUID(),
      equipo_id: eq.body.id,
      nivel: 1,
      lectura: 1000,
      hecho_en: "2026-01-10T12:00:00Z",
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return {
      equipoId: eq.body.id as number,
      planId: plan.body.id as number,
      tipo,
      plan: plan.body,
    };
  };
  const calendario = async (ag: Agente) => {
    const r = await ag.get(`${P}/calendario`).query({ desde: dia(-1), hasta: dia(40) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as {
      con_almacen: boolean;
      repuestos_revisados: boolean;
      programados: { equipo_id: number; faltan_repuestos: Faltante[] }[];
      por_programar: { equipo_id: number; nivel: number; faltan_repuestos: Faltante[] }[];
    };
  };
  const delEquipo = async (ag: Agente, equipoId: number) => {
    const c = await calendario(ag);
    const fila = c.por_programar.find((x) => x.equipo_id === equipoId);
    expect(fila, "el equipo sale por programar").toBeTruthy();
    return { c, fila: fila! };
  };
  const config = (ag: Agente, cuerpo: object) => ag.put(`${R}/config`).send(cuerpo);

  beforeAll(async () => {
    con = await nueva(["mantenimiento", "repuestos", "ordenes_trabajo"]);
    solo = await nueva(["mantenimiento"]);
    otra = await nueva(["mantenimiento", "repuestos"]);
    admin = await entrar(con);
    adminSolo = await entrar(solo);
    adminOtra = await entrar(otra);
    await repuesto(con, "FIL-ACE", "Filtro de aceite", 5, 35.5);
    await repuesto(con, "FIL-AIR", "Filtro de aire", 8, 60);
    await repuesto(con, "ACE-15W", "Aceite 15W40 (galón)", 20, 80);
    await repuesto(otra, "SOLO-OTRA", "Solo de la otra empresa", 9);
  });

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("solo Mantenimiento: el kit no se guarda, no hay catálogo ni alerta y nada se rompe", async () => {
    const { equipoId, plan } = await equipoConPlan(adminSolo, {
      "1": [{ codigo: "FIL-ACE", cantidad: 1 }],
    });
    // El texto sugerido se guarda; el kit, no (sin Almacén no hay catálogo).
    expect(plan.niveles["1"].repuestos).toEqual(["Filtro (texto)"]);
    expect(plan.niveles["1"].kit).toBeUndefined();

    const lista = await adminSolo.get(`${R}/planes`);
    expect(lista.status).toBe(200);
    expect(lista.body.con_almacen).toBe(false);

    const cat = await adminSolo.get(`${R}/planes/catalogo`).query({ q: "filtro" });
    expect(cat.status).toBe(200);
    expect(cat.body).toEqual({ disponible: false, items: [] });

    const c = await calendario(adminSolo);
    expect(c.con_almacen).toBe(false);
    expect(c.repuestos_revisados).toBe(false);
    const fila = c.por_programar.find((x) => x.equipo_id === equipoId)!;
    expect(fila.faltan_repuestos).toEqual([]);
  });

  it("con Almacén: el kit se guarda por código y se ve con nombre, stock y precio de hoy", async () => {
    const { plan } = await equipoConPlan(admin, {
      "1": [{ codigo: "FIL-ACE", cantidad: 2 }],
      "2": [{ codigo: "FIL-AIR", cantidad: 1 }],
    });
    expect(plan.niveles["1"].kit).toEqual([
      {
        codigo: "FIL-ACE",
        cantidad: 2,
        repuesto: expect.objectContaining({ nombre: "Filtro de aceite", stock: 5, precio: 35.5 }),
      },
    ]);
    expect(plan.niveles["3"].kit).toBeUndefined();

    const lista = await admin.get(`${R}/planes`);
    expect(lista.body.con_almacen).toBe(true);
    const leido = lista.body.planes.find((p: { id: number }) => p.id === plan.id);
    expect(leido.niveles["2"].kit[0]).toMatchObject({
      codigo: "FIL-AIR",
      cantidad: 1,
      repuesto: { nombre: "Filtro de aire", stock: 8, precio: 60 },
    });
  });

  it("rechaza un código que no existe, el de otra empresa y datos absurdos, sin guardar nada", async () => {
    const tipo = `Rechazos ${randomUUID().slice(0, 6)}`;
    const antes = (await admin.get(`${R}/planes`)).body.planes.length;
    const intentar = (kit: unknown) =>
      admin.post(`${R}/planes`).send({
        ...cuerpoDePlan(tipo),
        niveles: { ...cuerpoDePlan(tipo).niveles, "1": { tareas: ["Cambiar aceite"], kit } },
      });
    expect((await intentar([{ codigo: "NO-EXISTE", cantidad: 1 }])).status).toBe(409);
    expect((await intentar([{ codigo: "SOLO-OTRA", cantidad: 1 }])).status).toBe(409);
    expect((await intentar([{ codigo: "FIL-ACE", cantidad: 0 }])).status).toBe(400);
    expect((await intentar([{ codigo: "FIL-ACE", cantidad: 1.5 }])).status).toBe(400);
    expect((await intentar([{ codigo: "FIL-ACE", cantidad: 100_001 }])).status).toBe(400);
    expect((await intentar([{ codigo: "", cantidad: 1 }])).status).toBe(400);
    expect(
      (
        await intentar([
          { codigo: "FIL-ACE", cantidad: 1 },
          { codigo: "FIL-ACE", cantidad: 2 },
        ])
      ).status
    ).toBe(400);
    expect(
      (await intentar(Array.from({ length: 41 }, (_, i) => ({ codigo: `C${i}`, cantidad: 1 }))))
        .status
    ).toBe(400);
    expect((await intentar([{ codigo: "FIL-ACE", cantidad: 1, extra: true }])).status).toBe(400);
    expect((await admin.get(`${R}/planes`)).body.planes.length).toBe(antes);
  });

  it("un plan guardado sin `kit` conserva el que tenía, y `kit: []` lo vacía", async () => {
    const { plan, tipo } = await equipoConPlan(admin, {
      "1": [{ codigo: "FIL-ACE", cantidad: 1 }],
    });
    const base = (niveles: object) => ({
      tipo_equipo: tipo,
      medida: "horometro",
      intervalo: 250,
      aviso_antes: plan.aviso_antes,
      ciclo: [1, 2, 1, 3],
      version: plan.version,
      niveles,
    });
    // Una pantalla vieja no manda `kit`: no debe borrarlo.
    const sinKit = await admin.put(`${R}/planes/${plan.id}`).send(
      base({
        "1": { tareas: ["Cambiar aceite", "Engrase"], repuestos: [] },
        "2": { tareas: ["Revisar frenos"] },
        "3": { tareas: ["Cambiar correa"] },
      })
    );
    expect(sinKit.status, JSON.stringify(sinKit.body)).toBe(200);
    expect(sinKit.body.niveles["1"].kit).toHaveLength(1);
    expect(sinKit.body.niveles["1"].tareas).toEqual(["Cambiar aceite", "Engrase"]);

    // `kit: []` sí lo vacía, y un kit vacío no deja la clave guardada.
    const vacio = await admin.put(`${R}/planes/${plan.id}`).send({
      ...base({
        "1": { tareas: ["Cambiar aceite"], kit: [] },
        "2": { tareas: ["Revisar frenos"] },
        "3": { tareas: ["Cambiar correa"] },
      }),
      version: sinKit.body.version,
    });
    expect(vacio.status).toBe(200);
    expect("kit" in vacio.body.niveles["1"]).toBe(false);
  });

  it("calendario: el servicio lleva el kit de todos los niveles hasta el suyo; stock justo no falta", async () => {
    await fijarStock(con, "FIL-ACE", 1);
    await fijarStock(con, "FIL-AIR", 5);
    // Le toca el MP2: lleva lo del MP1 (2 filtros de aceite) y lo del MP2 (1 de aire).
    const { equipoId } = await equipoConPlan(admin, {
      "1": [{ codigo: "FIL-ACE", cantidad: 2 }],
      "2": [{ codigo: "FIL-AIR", cantidad: 1 }],
      "3": [{ codigo: "ACE-15W", cantidad: 99 }], // el MP3 no entra en un MP2
    });
    const { c, fila } = await delEquipo(admin, equipoId);
    expect(c.con_almacen).toBe(true);
    expect(c.repuestos_revisados).toBe(true);
    expect(fila.nivel).toBe(2);
    expect(fila.faltan_repuestos).toEqual([
      { codigo: "FIL-ACE", nombre: "Filtro de aceite", necesita: 2, hay: 1 },
    ]);

    await fijarStock(con, "FIL-ACE", 2); // justo
    expect((await delEquipo(admin, equipoId)).fila.faltan_repuestos).toEqual([]);
  });

  it("el mismo repuesto en dos niveles se suma; un repuesto que ya no está en el catálogo falta", async () => {
    await repuesto(con, "TEMP-1", "Se va a borrar", 50);
    await fijarStock(con, "FIL-AIR", 3);
    const { equipoId, plan } = await equipoConPlan(admin, {
      "1": [
        { codigo: "FIL-AIR", cantidad: 2 },
        { codigo: "TEMP-1", cantidad: 1 },
      ],
      "2": [{ codigo: "FIL-AIR", cantidad: 2 }],
    });
    // 2 + 2 = 4 filtros de aire y hay 3.
    let { fila } = await delEquipo(admin, equipoId);
    expect(fila.faltan_repuestos).toEqual([
      { codigo: "FIL-AIR", nombre: "Filtro de aire", necesita: 4, hay: 3 },
    ]);

    await quitarRepuesto(con, "TEMP-1");
    ({ fila } = await delEquipo(admin, equipoId));
    expect(fila.faltan_repuestos).toContainEqual({
      codigo: "TEMP-1",
      nombre: null,
      necesita: 1,
      hay: null,
    });
    // El plan se sigue leyendo y guardando con ese código que ya no está.
    const lista = await admin.get(`${R}/planes`);
    const leido = lista.body.planes.find((p: { id: number }) => p.id === plan.id);
    expect(
      leido.niveles["1"].kit.find((i: { codigo: string }) => i.codigo === "TEMP-1").repuesto
    ).toBeNull();
    const guardar = await admin.put(`${R}/planes/${plan.id}`).send({
      tipo_equipo: leido.tipo_equipo,
      medida: leido.medida,
      intervalo: leido.intervalo,
      aviso_antes: leido.aviso_antes,
      ciclo: leido.ciclo,
      version: leido.version,
      niveles: {
        "1": {
          tareas: leido.niveles["1"].tareas,
          kit: leido.niveles["1"].kit.map(
            ({ codigo, cantidad }: Faltante & { cantidad: number }) => ({ codigo, cantidad })
          ),
        },
        "2": { tareas: leido.niveles["2"].tareas },
        "3": { tareas: leido.niveles["3"].tareas },
      },
    });
    expect(guardar.status, JSON.stringify(guardar.body)).toBe(200);
  });

  it("un servicio ya programado también trae lo que le falta", async () => {
    await fijarStock(con, "ACE-15W", 1);
    const { equipoId } = await equipoConPlan(admin, { "2": [{ codigo: "ACE-15W", cantidad: 3 }] });
    const programar = await admin.post(`${P}/programaciones`).send({
      cliente_uuid: randomUUID(),
      equipo_id: equipoId,
      fecha: dia(3),
      hora: "07:30",
      lugar: "Taller",
      duracion_horas: 4,
    });
    expect(programar.status, JSON.stringify(programar.body)).toBe(201);
    const c = await calendario(admin);
    const fila = c.programados.find((x) => x.equipo_id === equipoId)!;
    expect(fila.faltan_repuestos).toEqual([
      { codigo: "ACE-15W", nombre: "Aceite 15W40 (galón)", necesita: 3, hay: 1 },
    ]);
    expect(c.por_programar.some((x) => x.equipo_id === equipoId)).toBe(false);
  });

  it("con la regla apagada no se revisa y lo dice; sin kit no falta nada", async () => {
    await fijarStock(con, "FIL-ACE", 0);
    const { equipoId } = await equipoConPlan(admin, { "1": [{ codigo: "FIL-ACE", cantidad: 1 }] });
    const sinKit = await equipoConPlan(admin);
    expect((await delEquipo(admin, equipoId)).fila.faltan_repuestos).toHaveLength(1);
    expect((await delEquipo(admin, sinKit.equipoId)).fila.faltan_repuestos).toEqual([]);

    expect((await config(admin, { alerta_repuestos: false })).status).toBe(200);
    try {
      const { c, fila } = await delEquipo(admin, equipoId);
      expect(c.con_almacen).toBe(true);
      expect(c.repuestos_revisados).toBe(false);
      expect(fila.faltan_repuestos).toEqual([]);
    } finally {
      await config(admin, { alerta_repuestos: true });
    }
  });

  it("Almacén apagado a mitad: el kit se conserva, no se edita y deja de alertar", async () => {
    const e = await nueva(["mantenimiento", "repuestos"]);
    const ag = await entrar(e);
    await repuesto(e, "R-1", "Repuesto uno", 0);
    const { equipoId, plan } = await equipoConPlan(ag, { "1": [{ codigo: "R-1", cantidad: 1 }] });
    expect((await delEquipo(ag, equipoId)).fila.faltan_repuestos).toHaveLength(1);

    await modulos(e, ["mantenimiento"]);
    const lista = await ag.get(`${R}/planes`);
    expect(lista.body.con_almacen).toBe(false);
    const leido = lista.body.planes.find((p: { id: number }) => p.id === plan.id);
    // Sigue ahí, sin el dato del catálogo.
    expect(leido.niveles["1"].kit).toEqual([{ codigo: "R-1", cantidad: 1, repuesto: null }]);
    expect((await delEquipo(ag, equipoId)).fila.faltan_repuestos).toEqual([]);

    // Editar el plan sin Almacén no toca el kit, aunque la pantalla mande otro.
    const guardar = await ag.put(`${R}/planes/${plan.id}`).send({
      ...cuerpoDePlan(leido.tipo_equipo, { "1": [{ codigo: "OTRO", cantidad: 9 }] }),
      aviso_antes: leido.aviso_antes,
      version: leido.version,
    });
    expect(guardar.status, JSON.stringify(guardar.body)).toBe(200);
    expect(guardar.body.niveles["1"].kit).toEqual([{ codigo: "R-1", cantidad: 1, repuesto: null }]);
  });

  it("el buscador del catálogo ve solo lo de la empresa y lo ve también quien solo mira", async () => {
    const r = await admin.get(`${R}/planes/catalogo`).query({ q: "filtro" });
    expect(r.status).toBe(200);
    expect(r.body.disponible).toBe(true);
    expect(r.body.items.map((i: { codigo: string }) => i.codigo).sort()).toEqual([
      "FIL-ACE",
      "FIL-AIR",
    ]);
    expect(
      (await admin.get(`${R}/planes/catalogo`).query({ q: "otra empresa" })).body.items
    ).toEqual([]);
    expect(
      (await adminOtra.get(`${R}/planes/catalogo`).query({ q: "solo" })).body.items
    ).toHaveLength(1);

    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "P lectura", dni, password: PASSWORD, rol: "lectura" });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const lector = request.agent(app);
    await lector
      .post("/api/auth/login")
      .send({ tenantSlug: con.tenant.slug, identificador: dni, password: PASSWORD });
    expect((await lector.get(`${R}/planes/catalogo`).query({ q: "filtro" })).status).toBe(200);
    expect((await request(app).get(`${R}/planes/catalogo`)).status).toBe(401);
  });
});
