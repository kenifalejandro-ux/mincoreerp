/** tests/mantenimiento-programacion.test.ts
 *
 * M10 PR1: el calendario del preventivo y programar un MP (crea una orden de trabajo preventiva). Lo básico;
 * los ataques los agrega QA.
 *
 * 1. Con Mantenimiento y Órdenes de trabajo: programar crea la orden con las tareas hasta el nivel.
 * 2. Sin Órdenes de trabajo: el calendario se ve, programar da 409 y no hay 403 ni 500.
 * 3. Reglas: ya programado, fecha pasada, sin servicio previo, mecánico, reintento, otra empresa, permisos.
 */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, pool, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { fijarCuotaTenant } from "../src/server/services/platformCuotas.service";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const R = "/api/erp/mantenimiento";
const P = `${R}/preventivo`;

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

/** El día de Lima (el que usa el servidor), no el UTC: de noche en Lima el UTC ya es mañana. */
const dia = (mas: number) =>
  new Date(Date.now() + mas * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });

describe("Preventivo: calendario y programación (M10)", () => {
  const empresas: Empresa[] = [];
  let a: Empresa;
  let sinOt: Empresa;
  let admin: Agente;
  let adminSinOt: Agente;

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
  /** Un equipo con plan y un servicio hecho a 1000 horas: con lectura 1230 queda «próximo» (MP2). */
  const equipoListo = async (ag: Agente, extra: object = {}) => {
    const clave = randomUUID().slice(0, 8);
    const tipo = `Tipo ${clave}`;
    const eq = await ag
      .post(`${R}/equipos`)
      .send({ placa_codigo: clave, tipo, lectura: 1230, ...extra });
    expect(eq.status, JSON.stringify(eq.body)).toBe(201);
    const plan = await ag.post(`${R}/planes`).send({
      tipo_equipo: tipo,
      medida: "horometro",
      intervalo: 250,
      ciclo: [1, 2, 1, 3],
      niveles: {
        "1": { tareas: ["Cambiar aceite"] },
        "2": { tareas: ["Revisar frenos"] },
        "3": { tareas: ["Cambiar correa"] },
      },
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const s = await ag.post(`${P}/servicios`).send({
      cliente_uuid: randomUUID(),
      equipo_id: eq.body.id,
      nivel: 1,
      lectura: 1000,
      hecho_en: "2026-01-10T12:00:00Z",
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return { id: eq.body.id as number, placa: clave };
  };
  const cuerpo = (equipo_id: number, extra: object = {}) => ({
    cliente_uuid: randomUUID(),
    equipo_id,
    fecha: dia(3),
    hora: "07:30",
    lugar: "Taller",
    duracion_horas: 4,
    ...extra,
  });
  const ordenesDe = (equipoId: number) =>
    withTenant(a.tenant.id, async (c) => {
      const r = await c.query(
        "SELECT count(*)::int AS n FROM ordenes_trabajo WHERE tenant_id = $1 AND equipo_id = $2",
        [a.tenant.id, equipoId]
      );
      return r.rows[0].n as number;
    });
  const calendario = (ag: Agente, desde = dia(-1), hasta = dia(40)) =>
    ag.get(`${P}/calendario`).query({ desde, hasta });

  beforeAll(async () => {
    a = await nueva(["mantenimiento", "ordenes_trabajo"]);
    sinOt = await nueva(["mantenimiento"]);
    admin = await entrar(a);
    adminSinOt = await entrar(sinOt);
  });

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("programa un MP: crea la orden preventiva con las tareas hasta ese nivel", async () => {
    const eq = await equipoListo(admin);
    const antes = (await calendario(admin)).body;
    expect(antes.puede_programar).toBe(true);
    const sugerido = antes.por_programar.find((x: { equipo_id: number }) => x.equipo_id === eq.id);
    expect(sugerido).toMatchObject({ nivel: 2, estado: "proximo", faltan: 20 });

    const r = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      equipo_id: eq.id,
      nivel: 2,
      hora: "07:30",
      lugar: "Taller",
      duracion_horas: 4,
      orden_estado: "abierta",
    });

    const orden = await admin.get(`/api/erp/ordenes_trabajo/${r.body.orden_trabajo_id}`);
    expect(orden.status).toBe(200);
    expect(orden.body).toMatchObject({ tipo: "preventivo", equipo_id: eq.id });
    expect(orden.body.titulo).toContain("MP2");
    expect(orden.body.tareas.map((t: { descripcion: string }) => t.descripcion)).toEqual([
      "Cambiar aceite",
      "Revisar frenos",
    ]);

    // Ya no es «por programar» y aparece en el calendario.
    const despues = (await calendario(admin)).body;
    expect(despues.por_programar.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(
      false
    );
    expect(despues.programados).toEqual(
      expect.arrayContaining([expect.objectContaining({ equipo_id: eq.id, fecha: dia(3) })])
    );
  });

  it("no se programa dos veces el mismo equipo; cancelada la orden, sí otra vez", async () => {
    const eq = await equipoListo(admin);
    const primera = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(primera.status).toBe(201);
    const otra = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(otra.status).toBe(409);
    const cancelar = await admin
      .patch(`/api/erp/ordenes_trabajo/${primera.body.orden_trabajo_id}/estado`)
      .send({ estado: "cancelada" });
    expect(cancelar.status, JSON.stringify(cancelar.body)).toBe(200);
    const denuevo = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(denuevo.status, JSON.stringify(denuevo.body)).toBe(201);
  });

  it("un reintento con el mismo código no crea otra orden", async () => {
    const eq = await equipoListo(admin);
    const data = cuerpo(eq.id);
    const uno = await admin.post(`${P}/programaciones`).send(data);
    const dos = await admin.post(`${P}/programaciones`).send(data);
    expect([uno.status, dos.status]).toEqual([201, 200]);
    expect(dos.body.orden_trabajo_id).toBe(uno.body.orden_trabajo_id);
    expect(await ordenesDe(eq.id)).toBe(1);
  });

  it("rechaza fechas pasadas, absurdas y un equipo sin servicio previo, sin 500", async () => {
    const eq = await equipoListo(admin);
    for (const fecha of [dia(-1), "2026-02-31", "ayer", "1999-01-01", dia(900)]) {
      const r = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id, { fecha }));
      expect(r.status, fecha).toBe(400);
    }
    const sin = await admin
      .post(`${R}/equipos`)
      .send({ placa_codigo: randomUUID().slice(0, 8), tipo: "Sin nada" });
    const r = await admin.post(`${P}/programaciones`).send(cuerpo(sin.body.id));
    expect(r.status).toBe(409);
    const noExiste = await admin.post(`${P}/programaciones`).send(cuerpo(999_999_999));
    expect(noExiste.status).toBe(404);
  });

  it("el mecánico se asigna solo si es una persona activa con perfil Mecánico", async () => {
    const eq = await equipoListo(admin);
    const mecanico = await persona(a, admin, "mecanico");
    const operador = await persona(a, admin, "operador");
    const mal = await admin
      .post(`${P}/programaciones`)
      .send(cuerpo(eq.id, { asignado_a: operador.id }));
    expect(mal.status).toBe(400);
    // Nada quedó a medias: ni orden ni programación.
    expect(await ordenesDe(eq.id)).toBe(0);
    const bien = await admin
      .post(`${P}/programaciones`)
      .send(cuerpo(eq.id, { asignado_a: mecanico.id }));
    expect(bien.status, JSON.stringify(bien.body)).toBe(201);
    expect(bien.body.asignado_a).toBe(mecanico.id);
  });

  it("sin Órdenes de trabajo el calendario se ve y programar da 409", async () => {
    const eq = await equipoListo(adminSinOt);
    const c = await calendario(adminSinOt);
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ puede_programar: false, programados: [] });
    expect(c.body.por_programar.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(
      true
    );
    const r = await adminSinOt.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(r.status).toBe(409);
  });

  it("las unidades alquiladas no salen en «por programar»", async () => {
    const eq = await equipoListo(admin, { propiedad: "alquilada" });
    const c = (await calendario(admin)).body;
    expect(c.por_programar.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(false);
  });

  it("permisos y datos de otra empresa", async () => {
    const eq = await equipoListo(admin);
    const lectura = await persona(a, admin, "lectura");
    expect((await calendario(lectura.sesion)).status).toBe(200);
    const sinPermiso = await lectura.sesion.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(sinPermiso.status).toBe(403);
    // Otra empresa no ve ni programa el equipo.
    const ajeno = await adminSinOt.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect([404, 409]).toContain(ajeno.status);
    const rango = await admin.get(`${P}/calendario`).query({ desde: dia(0), hasta: dia(400) });
    expect(rango.status).toBe(400);
  });

  // ── QA: ataques ──────────────────────────────────────────────────────────

  const ordenes = "/api/erp/ordenes_trabajo";
  const auditorias = async (e: Empresa) =>
    (
      await pool.query(
        `SELECT accion, detalle FROM platform_audit_log
          WHERE tenant_id = $1 AND accion = 'mantenimiento.servicio_programar' ORDER BY id`,
        [e.tenant.id]
      )
    ).rows;

  it("datos absurdos en el formulario dan 400, nunca 500", async () => {
    const eq = await equipoListo(admin);
    const malos: [string, object][] = [
      ["lugar en blanco", { lugar: "   " }],
      ["lugar larguísimo", { lugar: "x".repeat(101) }],
      ["hora 24:00", { hora: "24:00" }],
      ["hora sin cero", { hora: "7:30" }],
      ["minutos 60", { hora: "07:60" }],
      ["duración 0", { duracion_horas: 0 }],
      ["duración 73", { duracion_horas: 73 }],
      ["duración decimal", { duracion_horas: 1.5 }],
      ["duración texto", { duracion_horas: "4" }],
      ["nivel 0", { nivel: 0 }],
      ["nivel 4", { nivel: 4 }],
      ["nivel decimal", { nivel: 1.5 }],
      ["equipo 0", { equipo_id: 0 }],
      ["equipo negativo", { equipo_id: -1 }],
      ["equipo enorme", { equipo_id: 10_000_000_000 }],
      ["equipo texto", { equipo_id: "1" }],
      ["mecánico no uuid", { asignado_a: "pedro" }],
      ["código no uuid", { cliente_uuid: "123" }],
      ["campo de más", { prioridad: "urgente" }],
      ["fecha con hora", { fecha: `${dia(3)}T10:00:00Z` }],
    ];
    for (const [que, extra] of malos) {
      const r = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id, extra));
      expect(r.status, que).toBe(400);
    }
    expect((await admin.post(`${P}/programaciones`).send({})).status).toBe(400);
    expect(await ordenesDe(eq.id)).toBe(0);
    // Hoy sí vale (la fecha de Lima, no la de UTC).
    const hoy = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id, { fecha: dia(0) }));
    expect(hoy.status, JSON.stringify(hoy.body)).toBe(201);
  });

  it("el calendario rechaza rangos mal pedidos", async () => {
    for (const q of [
      {},
      { desde: dia(0) },
      { desde: dia(5), hasta: dia(1) },
      { desde: dia(0), hasta: dia(93) },
      { desde: "2026-13-01", hasta: "2026-13-02" },
      { desde: dia(0), hasta: dia(1), extra: "1" },
    ]) {
      const r = await admin.get(`${P}/calendario`).query(q);
      expect(r.status, JSON.stringify(q)).toBe(400);
    }
    expect((await calendario(admin, dia(0), dia(92))).status).toBe(200);
  });

  it("el mismo código para otro equipo no se toma por reintento", async () => {
    const uno = await equipoListo(admin);
    const dos = await equipoListo(admin);
    const codigo = randomUUID();
    expect(
      (await admin.post(`${P}/programaciones`).send(cuerpo(uno.id, { cliente_uuid: codigo })))
        .status
    ).toBe(201);
    const r = await admin
      .post(`${P}/programaciones`)
      .send(cuerpo(dos.id, { cliente_uuid: codigo }));
    expect(r.status).toBe(409);
    expect(await ordenesDe(dos.id)).toBe(0);
  });

  it("cinco personas programando el mismo equipo a la vez: queda una sola orden", async () => {
    const eq = await equipoListo(admin);
    const r = await Promise.all(
      Array.from({ length: 5 }, () => admin.post(`${P}/programaciones`).send(cuerpo(eq.id)))
    );
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(await ordenesDe(eq.id)).toBe(1);
  });

  it("el mismo envío cuatro veces a la vez: una sola orden", async () => {
    const eq = await equipoListo(admin);
    const data = cuerpo(eq.id);
    const r = await Promise.all(
      Array.from({ length: 4 }, () => admin.post(`${P}/programaciones`).send(data))
    );
    expect(r.every((x) => [200, 201].includes(x.status))).toBe(true);
    expect(await ordenesDe(eq.id)).toBe(1);
  });

  it("sin cuota de órdenes no se programa y no queda nada a medias", async () => {
    const c = await nueva(["mantenimiento", "ordenes_trabajo"]);
    const ag = await entrar(c);
    const eq = await equipoListo(ag);
    await fijarCuotaTenant(c.tenant.id, "ordenes_trabajo", 0, "prueba");
    const r = await ag.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(r.status).toBe(403);
    const n = await withTenant(c.tenant.id, (cl) =>
      cl.query(
        "SELECT (SELECT count(*) FROM ordenes_trabajo)::int AS o, (SELECT count(*) FROM mantenimiento_programaciones)::int AS p"
      )
    );
    expect(n.rows[0]).toEqual({ o: 0, p: 0 });
  });

  it("completada la orden sin registrar el servicio, el equipo vuelve a «por programar»", async () => {
    const eq = await equipoListo(admin);
    const p = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    for (const estado of ["en_progreso", "completada"]) {
      const r = await admin.patch(`${ordenes}/${p.body.orden_trabajo_id}/estado`).send({ estado });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const c = (await calendario(admin)).body;
    expect(c.programados.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(false);
    expect(c.por_programar.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(true);
    expect((await admin.post(`${P}/programaciones`).send(cuerpo(eq.id))).status).toBe(201);
  });

  it("si borran la orden, la programación se va con ella y se puede programar de nuevo", async () => {
    const eq = await equipoListo(admin);
    const p = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect((await admin.delete(`${ordenes}/${p.body.orden_trabajo_id}`)).status).toBe(200);
    const c = (await calendario(admin)).body;
    expect(c.programados.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(false);
    expect((await admin.post(`${P}/programaciones`).send(cuerpo(eq.id))).status).toBe(201);
  });

  it("si editan la orden y le quitan la fecha, sigue siendo programada y no se programa otra", async () => {
    const eq = await equipoListo(admin);
    const p = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    const put = await admin.put(`${ordenes}/${p.body.orden_trabajo_id}`).send({
      titulo: "MP2 editado",
      tipo: "preventivo",
      prioridad: "media",
    });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const c = (await calendario(admin)).body;
    const fila = c.programados.find((x: { equipo_id: number }) => x.equipo_id === eq.id);
    expect(fila).toMatchObject({ fecha: null, atrasado: false });
    expect(c.por_programar.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(false);
    expect((await admin.post(`${P}/programaciones`).send(cuerpo(eq.id))).status).toBe(409);
  });

  it("una programación abierta que ya pasó viene como atrasada aunque el rango sea posterior", async () => {
    const eq = await equipoListo(admin);
    const p = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    await withTenant(a.tenant.id, (cl) =>
      cl.query("UPDATE ordenes_trabajo SET fecha_programada = $2 WHERE id = $1", [
        p.body.orden_trabajo_id,
        dia(-10),
      ])
    );
    const c = (await calendario(admin, dia(0), dia(35))).body;
    expect(c.programados.find((x: { equipo_id: number }) => x.equipo_id === eq.id)).toMatchObject({
      fecha: dia(-10),
      atrasado: true,
    });
  });

  it("un equipo quitado no sigue en el calendario ni se programa", async () => {
    const eq = await equipoListo(admin);
    await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    const q = await admin.patch(`${R}/equipos/${eq.id}/quitar`).send({ motivo: "Baja" });
    expect(q.status).toBe(200);
    const c = (await calendario(admin)).body;
    expect(c.programados.some((x: { equipo_id: number }) => x.equipo_id === eq.id)).toBe(false);
    expect((await admin.post(`${P}/programaciones`).send(cuerpo(eq.id))).status).toBe(404);
  });

  it("si el plan y el equipo miden distinto, 409; si el nivel no está en el ciclo, 400", async () => {
    const eq = await equipoListo(admin);
    const nivelFuera = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id, { nivel: 3 }));
    // El ciclo [1,2,1,3] sí tiene el 3: debe programarlo con las tareas de los tres niveles.
    expect(nivelFuera.status, JSON.stringify(nivelFuera.body)).toBe(201);
    const orden = await admin.get(`${ordenes}/${nivelFuera.body.orden_trabajo_id}`);
    expect(orden.body.tareas).toHaveLength(3);

    const clave = randomUUID().slice(0, 8);
    const tipo = `Corto ${clave}`;
    const e2 = await admin.post(`${R}/equipos`).send({ placa_codigo: clave, tipo, lectura: 200 });
    await admin.post(`${R}/planes`).send({
      tipo_equipo: tipo,
      medida: "horometro",
      intervalo: 250,
      ciclo: [1, 2],
      niveles: { "1": { tareas: ["a"] }, "2": { tareas: ["b"] } },
    });
    await admin.post(`${P}/servicios`).send({
      cliente_uuid: randomUUID(),
      equipo_id: e2.body.id,
      nivel: 1,
      lectura: 100,
      hecho_en: "2026-01-10T12:00:00Z",
    });
    const fuera = await admin.post(`${P}/programaciones`).send(cuerpo(e2.body.id, { nivel: 3 }));
    expect(fuera.status).toBe(400);

    const clave2 = randomUUID().slice(0, 8);
    const tipo2 = `Km ${clave2}`;
    await admin.post(`${R}/equipos`).send({ placa_codigo: clave2, tipo: tipo2, lectura: 5 });
    await admin.post(`${R}/planes`).send({
      tipo_equipo: tipo2,
      medida: "odometro",
      intervalo: 5000,
      ciclo: [1],
      niveles: { "1": { tareas: ["a"] } },
    });
    const id2 = (await admin.get(`${R}/equipos`).query({ q: clave2 })).body.equipos[0].id;
    expect((await admin.post(`${P}/programaciones`).send(cuerpo(id2))).status).toBe(409);
  });

  it("el mecánico inactivo o de otra empresa no se asigna", async () => {
    const eq = await equipoListo(admin);
    const mecanico = await persona(a, admin, "mecanico");
    const ajeno = await persona(sinOt, adminSinOt, "mecanico");
    const baja = await admin
      .patch(`/api/erp/usuarios/${mecanico.id}/estado`)
      .send({ activo: false, motivo: "Dejó la empresa" });
    expect(baja.status, JSON.stringify(baja.body)).toBeLessThan(300);
    for (const id of [mecanico.id, ajeno.id, randomUUID()]) {
      const r = await admin.post(`${P}/programaciones`).send(cuerpo(eq.id, { asignado_a: id }));
      expect(r.status).toBe(400);
    }
    expect(await ordenesDe(eq.id)).toBe(0);
  });

  it("los perfiles sin el módulo no entran, y el de otra empresa no ve lo ajeno", async () => {
    const eq = await equipoListo(admin);
    await admin.post(`${P}/programaciones`).send(cuerpo(eq.id));
    const conductor = await persona(a, admin, "grifero");
    expect((await calendario(conductor.sesion)).status).toBe(403);
    expect((await conductor.sesion.post(`${P}/programaciones`).send(cuerpo(eq.id))).status).toBe(
      403
    );
    const ajeno = (await calendario(adminSinOt)).body;
    expect(ajeno.programados).toEqual([]);
    const sinSesion = await request(app)
      .get(`${P}/calendario`)
      .query({ desde: dia(0), hasta: dia(5) });
    expect(sinSesion.status).toBe(401);
  });

  it("la auditoría guarda ids; lo rechazado y el reintento no dejan rastro", async () => {
    const c = await nueva(["mantenimiento", "ordenes_trabajo"]);
    const ag = await entrar(c);
    const eq = await equipoListo(ag);
    const data = cuerpo(eq.id, { lugar: "Secreto" });
    const p = await ag.post(`${P}/programaciones`).send(data);
    await ag.post(`${P}/programaciones`).send(data);
    await ag.post(`${P}/programaciones`).send(cuerpo(eq.id));
    await ag.post(`${P}/programaciones`).send({});
    const filas = await auditorias(c);
    expect(filas).toEqual([
      {
        accion: "mantenimiento.servicio_programar",
        detalle: {
          programacionId: p.body.id,
          ordenTrabajoId: p.body.orden_trabajo_id,
          equipoId: eq.id,
          nivel: 2,
          fecha: data.fecha,
        },
      },
    ]);
  });

  it("al clonar el respaldo, la programación apunta a la orden y al equipo copiados", async () => {
    const origen = await nueva(["mantenimiento", "ordenes_trabajo"]);
    const destino = await nueva(["mantenimiento", "ordenes_trabajo"]);
    const ag = await entrar(origen);
    const eq = await equipoListo(ag);
    const p = await ag.post(`${P}/programaciones`).send(cuerpo(eq.id));
    expect(p.status).toBe(201);
    const backup = await request(app)
      .post(`/api/platform/tenants/${origen.tenant.id}/backups`)
      .set("Authorization", BEARER);
    expect(backup.status, JSON.stringify(backup.body)).toBe(201);
    const restaurado = await request(app)
      .post(`/api/platform/backups/${backup.body.backup.id}/restaurar`)
      .set("Authorization", BEARER)
      .send({ targetTenantId: destino.tenant.id, confirmar: true });
    expect(restaurado.status, JSON.stringify(restaurado.body)).toBe(200);
    const copia = await withTenant(destino.tenant.id, (cl) =>
      cl.query(
        `SELECT p.nivel, p.hora::text AS hora, p.lugar, e.placa_codigo, o.tipo, o.fecha_programada::text AS fecha
           FROM mantenimiento_programaciones p
           JOIN equipos e ON e.id = p.equipo_id AND e.tenant_id = p.tenant_id
           JOIN ordenes_trabajo o ON o.id = p.orden_trabajo_id AND o.tenant_id = p.tenant_id`
      )
    );
    expect(copia.rows).toEqual([
      {
        nivel: 2,
        hora: "07:30:00",
        lugar: "Taller",
        placa_codigo: eq.placa,
        tipo: "preventivo",
        fecha: dia(3),
      },
    ]);
  });
});
