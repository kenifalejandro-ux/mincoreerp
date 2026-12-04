/** tests/mantenimiento-recursos-qa.test.ts
 *
 * QA del PR1 de M12 (Recursos conectados: GET /mantenimiento/recursos/almacen e /iperc). Aquí solo se ataca: lo que
 * se encuentre mal se deja como test en rojo, sin corregir el código.
 *
 * 1. Permisos: Lectura mira; una persona sin el módulo no entra; las rutas no escriben.
 * 2. IPERC: un id de otra empresa o inexistente no autoriza; rechazado; la ventana de 30 días y sus bordes.
 * 3. Almacén: repuesto borrado, código que ya no está en el catálogo, regla apagada, unidad alquilada, orden.
 * 4. Tamaño: 5 mil órdenes y 3 mil líneas; 250 servicios próximos.
 * 5. Carreras: lecturas mientras se anotan repuestos.
 * 6. Qué no sale: ningún id de persona ni dato de otra empresa. */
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
const OT = "/api/erp/ordenes_trabajo";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;
type OrdenIperc = {
  id: number;
  estado: string;
  iperc_estado: string | null;
  placa_codigo: string | null;
  [clave: string]: unknown;
};

describe("QA · Recursos conectados de Mantenimiento (M12)", () => {
  const empresas: Empresa[] = [];
  let a: Empresa; // Mantenimiento + Órdenes + Almacén + IPERC
  let b: Empresa; // igual, otra empresa
  let admin: Agente;
  let adminB: Agente;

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
  const TODOS = ["mantenimiento", "ordenes_trabajo", "repuestos", "iperc"];
  const nueva = async (lista = TODOS) => {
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
    return sesion;
  };
  const sql = (e: Empresa, texto: string, params: unknown[] = []) =>
    withTenant(e.tenant.id, (c) => c.query(texto, params));
  const almacen = (ag: Agente) => ag.get(`${R}/recursos/almacen`);
  const iperc = (ag: Agente) => ag.get(`${R}/recursos/iperc`);

  const orden = async (ag: Agente, extra: object = {}) => {
    const r = await ag
      .post(OT)
      .send({ activo_texto: "Horno 4", titulo: `Orden ${randomUUID().slice(0, 6)}`, ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const estadoDe = (e: Empresa, id: number, estado: string, cierre = "now()") =>
    sql(
      e,
      `UPDATE ordenes_trabajo SET estado = $1::text,
              fecha_cierre = CASE WHEN $1::text = 'completada' THEN ${cierre} ELSE fecha_cierre END
        WHERE id = $2`,
      [estado, id]
    );
  const nuevoIperc = async (e: Empresa, estado: string) =>
    (
      await sql(
        e,
        `INSERT INTO ipercs (tenant_id, area_frente, usuario_id, estado)
         VALUES ($1, 'Frente QA', $2, $3) RETURNING id`,
        [e.tenant.id, e.usuario.id, estado]
      )
    ).rows[0].id as number;
  const ligar = (e: Empresa, ordenId: number, ipercId: number) =>
    sql(e, "UPDATE ordenes_trabajo SET iperc_id = $1 WHERE id = $2", [ipercId, ordenId]);
  const repuesto = async (ag: Agente, stock: number) => {
    const codigo = `R-${randomUUID().slice(0, 6)}`;
    const r = await ag
      .post("/api/erp/repuestos")
      .send({ codigo, nombre: `Filtro ${codigo}`, stock, precio: 10 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return { id: r.body.id as number, codigo, nombre: `Filtro ${codigo}` };
  };
  /** Un equipo a 1230 h con su último servicio a 1000 h: le toca el MP2, próximo. */
  const equipoConKit = async (
    ag: Agente,
    kit2: { codigo: string; cantidad: number }[] | undefined,
    extra: object = {}
  ) => {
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
        "2": { tareas: ["Revisar frenos"], ...(kit2 && { kit: kit2 }) },
        "3": { tareas: ["Cambiar correa"] },
      },
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const s = await ag.post(`${R}/preventivo/servicios`).send({
      cliente_uuid: randomUUID(),
      equipo_id: eq.body.id,
      nivel: 1,
      lectura: 1000,
      hecho_en: "2026-01-10T12:00:00Z",
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return { id: eq.body.id as number, placa: clave, planId: plan.body.id as number };
  };
  const servicioDe = (r: { body: { servicios: { equipo_id: number }[] } }, id: number) =>
    r.body.servicios.find((s) => s.equipo_id === id) as
      | {
          nivel: number;
          faltan: number;
          estado: string;
          kit: { codigo: string; nombre: string | null; hay: number | null; falta: boolean }[];
        }
      | undefined;

  beforeAll(async () => {
    a = await nueva();
    b = await nueva();
    admin = await entrar(a);
    adminB = await entrar(b);
  }, 90_000);

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  describe("1 · permisos", () => {
    it("Lectura mira las dos vistas; el mecánico (sin módulos) no entra; ninguna ruta escribe", async () => {
      const lector = await persona(a, admin, "lectura");
      expect((await almacen(lector)).status).toBe(200);
      expect((await iperc(lector)).status).toBe(200);
      const mecanico = await persona(a, admin, "mecanico");
      expect((await almacen(mecanico)).status).toBe(403);
      expect((await iperc(mecanico)).status).toBe(403);
      for (const ruta of ["almacen", "iperc"]) {
        for (const metodo of ["post", "put", "patch", "delete"] as const) {
          const r = await admin[metodo](`${R}/recursos/${ruta}`).send({});
          expect(r.status, `${metodo} ${ruta}`).toBeLessThan(500);
          expect(r.status, `${metodo} ${ruta}`).toBeGreaterThanOrEqual(400);
        }
      }
    });

    it("parámetros de más o absurdos en la dirección se ignoran, sin 500", async () => {
      const r = await admin.get(`${R}/recursos/almacen?limit=-1&q[]=x&__proto__[a]=1&dias=abc`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const i = await admin.get(`${R}/recursos/iperc?${"x=1&".repeat(500)}`);
      expect(i.status).toBe(200);
    });
  });

  describe("2 · IPERC", () => {
    it("un IPERC aprobado de OTRA empresa, o un id que no existe, no autoriza la orden", async () => {
      const ajeno = await nuevoIperc(b, "aprobado");
      const o1 = await orden(admin);
      const o2 = await orden(admin);
      await estadoDe(a, o1, "en_progreso");
      await ligar(a, o1, ajeno);
      await ligar(a, o2, 2_000_000_000);
      const r = await iperc(admin);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const de = (id: number) => (r.body.ordenes as OrdenIperc[]).find((o) => o.id === id);
      expect(de(o1)).toMatchObject({ estado: "sin_autorizacion", iperc_estado: null });
      expect(de(o2)).toMatchObject({ estado: "pendiente", iperc_estado: null });
    });

    it("un IPERC rechazado no autoriza: abierta queda pendiente y en curso sin autorización", async () => {
      const rechazado = await nuevoIperc(a, "rechazado");
      const abierta = await orden(admin);
      const enCurso = await orden(admin);
      await ligar(a, abierta, rechazado);
      await ligar(a, enCurso, rechazado);
      await estadoDe(a, enCurso, "en_progreso");
      const r = await iperc(admin);
      const de = (id: number) => (r.body.ordenes as OrdenIperc[]).find((o) => o.id === id);
      expect(de(abierta)).toMatchObject({ estado: "pendiente", iperc_estado: "rechazado" });
      expect(de(enCurso)).toMatchObject({ estado: "sin_autorizacion", iperc_estado: "rechazado" });
    });

    it("las canceladas no cuentan; una completada hace 31 días sale y hace 29 entra; sin fecha de cierre no rompe", async () => {
      const cancelada = await orden(admin);
      await estadoDe(a, cancelada, "cancelada");
      const vieja = await orden(admin);
      await estadoDe(a, vieja, "completada", "now() - interval '31 days'");
      const reciente = await orden(admin);
      await estadoDe(a, reciente, "completada", "now() - interval '29 days'");
      const sinFecha = await orden(admin);
      await sql(a, "UPDATE ordenes_trabajo SET estado = 'completada' WHERE id = $1", [sinFecha]);
      const r = await iperc(admin);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const ids = (r.body.ordenes as OrdenIperc[]).map((o) => o.id);
      expect(ids).not.toContain(cancelada);
      expect(ids).not.toContain(vieja);
      expect(ids).toContain(reciente);
      expect(ids).not.toContain(sinFecha);
    });

    it("la placa viene cuando la orden tiene unidad y es null cuando no", async () => {
      const eq = await admin
        .post(`${R}/equipos`)
        .send({ placa_codigo: `P-${randomUUID().slice(0, 5)}`, tipo: "Camión" });
      expect(eq.status, JSON.stringify(eq.body)).toBe(201);
      const conUnidad = await orden(admin, { equipo_id: eq.body.id, activo_texto: undefined });
      const sinUnidad = await orden(admin);
      const r = await iperc(admin);
      const de = (id: number) => (r.body.ordenes as OrdenIperc[]).find((o) => o.id === id);
      expect(de(conUnidad)?.placa_codigo).toBe(eq.body.placa_codigo);
      expect(de(sinUnidad)?.placa_codigo).toBeNull();
    });
  });

  describe("3 · Almacén", () => {
    it("un repuesto borrado del catálogo deja su línea con el texto con que se anotó", async () => {
      const rep = await repuesto(admin, 10);
      const id = await orden(admin);
      const l = await admin
        .post(`${OT}/${id}/repuestos`)
        .send({ cliente_uuid: randomUUID(), repuesto_id: rep.id, cantidad: 2 });
      expect(l.status, JSON.stringify(l.body)).toBe(201);
      await sql(a, "DELETE FROM repuestos WHERE id = $1", [rep.id]);
      const r = await almacen(admin);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const linea = (r.body.lineas as { orden_id: number; descripcion: string }[]).find(
        (x) => x.orden_id === id
      );
      expect(linea?.descripcion).toContain(rep.codigo);
    });

    it("una línea anulada no cuenta ni aparece, aunque su orden siga abierta", async () => {
      const rep = await repuesto(admin, 10);
      const id = await orden(admin);
      const l = await admin
        .post(`${OT}/${id}/repuestos`)
        .send({ cliente_uuid: randomUUID(), repuesto_id: rep.id, cantidad: 1 });
      expect(l.status, JSON.stringify(l.body)).toBe(201);
      const antes = await almacen(admin);
      await sql(a, "UPDATE orden_trabajo_repuestos SET estado = 'anulado' WHERE id = $1", [
        l.body.id,
      ]);
      const despues = await almacen(admin);
      expect(despues.body.total_lineas).toBe(antes.body.total_lineas - 1);
      expect(despues.body.cifras.en_ordenes_abiertas).toBe(
        antes.body.cifras.en_ordenes_abiertas - 1
      );
      expect((despues.body.lineas as { id: number }[]).some((x) => x.id === l.body.id)).toBe(false);
    });

    it("un código del kit que ya no está en el catálogo cuenta como faltante, sin nombre ni stock", async () => {
      const rep = await repuesto(admin, 10);
      const eq = await equipoConKit(admin, [{ codigo: rep.codigo, cantidad: 1 }]);
      await sql(a, "DELETE FROM repuestos WHERE id = $1", [rep.id]);
      const s = servicioDe(await almacen(admin), eq.id);
      expect(s).toMatchObject({ nivel: 2, faltan: 1 });
      expect(s?.kit[0]).toMatchObject({ codigo: rep.codigo, nombre: null, hay: null, falta: true });
    });

    it("con la regla de alerta apagada el kit se ve igual y la respuesta lo dice", async () => {
      const rep = await repuesto(admin, 0);
      const eq = await equipoConKit(admin, [{ codigo: rep.codigo, cantidad: 1 }]);
      const apagar = await admin.put(`${R}/config`).send({ alerta_repuestos: false });
      expect(apagar.status, JSON.stringify(apagar.body)).toBe(200);
      try {
        const r = await almacen(admin);
        expect(r.body.alerta_activa).toBe(false);
        expect(servicioDe(r, eq.id)).toMatchObject({ faltan: 1 });
      } finally {
        await admin.put(`${R}/config`).send({ alerta_repuestos: true });
      }
    });

    it("una unidad alquilada no entra; un servicio sin kit entra con kit vacío; lo vencido va primero", async () => {
      const rep = await repuesto(admin, 0);
      const alquilada = await equipoConKit(admin, [{ codigo: rep.codigo, cantidad: 1 }], {
        propiedad: "alquilada",
      });
      const sinKit = await equipoConKit(admin, undefined);
      const vencida = await equipoConKit(admin, undefined, { lectura: 1400 });
      const r = await almacen(admin);
      expect(servicioDe(r, alquilada.id)).toBeUndefined();
      expect(servicioDe(r, sinKit.id)).toMatchObject({ faltan: 0, kit: [] });
      const orden = (r.body.servicios as { equipo_id: number; estado: string }[]).map(
        (s) => s.equipo_id
      );
      expect(orden.indexOf(vencida.id)).toBeGreaterThanOrEqual(0);
      expect(orden.indexOf(vencida.id)).toBeLessThan(orden.indexOf(sinKit.id));
    });
  });

  describe("4 · tamaño", () => {
    it("5 mil órdenes y 3 mil líneas: respuesta con tope de 200 filas, totales exactos y rápida", async () => {
      const g = await nueva();
      const ag = await entrar(g);
      await sql(
        g,
        `INSERT INTO ordenes_trabajo (tenant_id, activo_texto, titulo, estado, creado_por, creado_en)
         SELECT $1, 'Horno', 'Masiva ' || n,
                CASE WHEN n % 4 = 0 THEN 'en_progreso' ELSE 'abierta' END, $2,
                now() - (n || ' minutes')::interval
           FROM generate_series(1, 5000) AS n`,
        [g.tenant.id, g.usuario.id]
      );
      await sql(
        g,
        `INSERT INTO orden_trabajo_repuestos (tenant_id, orden_trabajo_id, repuesto_id, descripcion, cantidad, estado)
         SELECT $1, o.id, 1, 'Masivo', 1, CASE WHEN o.id % 3 = 0 THEN 'sin_stock' ELSE 'anotado' END
           FROM (SELECT id FROM ordenes_trabajo WHERE tenant_id = $1 ORDER BY id LIMIT 3000) o`,
        [g.tenant.id]
      );
      // Sin estadísticas recién insertadas Postgres elige mal el plan (4,6 s en vez de 60 ms) y el tiempo depende
      // de si el autovacuum alcanzó a analizar: en producción las tablas crecen de a poco y se analizan solas.
      await sql(g, "ANALYZE ordenes_trabajo");
      await sql(g, "ANALYZE orden_trabajo_repuestos");
      const t0 = Date.now();
      const al = await almacen(ag);
      const tAl = Date.now() - t0;
      expect(al.status, JSON.stringify(al.body).slice(0, 200)).toBe(200);
      expect(al.body.lineas).toHaveLength(200);
      expect(al.body.total_lineas).toBe(3000);
      expect(al.body.cifras.en_ordenes_abiertas).toBe(3000);
      expect(tAl).toBeLessThan(3000);

      const t1 = Date.now();
      const ip = await iperc(ag);
      const tIp = Date.now() - t1;
      expect(ip.status, JSON.stringify(ip.body).slice(0, 200)).toBe(200);
      expect(ip.body.ordenes).toHaveLength(200);
      expect(ip.body.total_ordenes).toBe(5000);
      expect(ip.body.cifras).toMatchObject({
        autorizados: 0,
        sin_autorizacion: 1250,
        pendientes: 3750,
      });
      expect(tIp).toBeLessThan(3000);
    }, 120_000);

    it("250 servicios próximos con kit: la lista se corta en 200 y el total dice 250", async () => {
      const g = await nueva();
      const ag = await entrar(g);
      const rep = await repuesto(ag, 0);
      const tipo = "Tipo masivo";
      const bulk = await ag.post(`${R}/equipos/bulk`).send(
        Array.from({ length: 250 }, (_, i) => ({
          placa_codigo: `M-${i}`,
          tipo,
          lectura: 1230,
        }))
      );
      expect(bulk.status, JSON.stringify(bulk.body).slice(0, 300)).toBeLessThan(300);
      const plan = await ag.post(`${R}/planes`).send({
        tipo_equipo: tipo,
        medida: "horometro",
        intervalo: 250,
        ciclo: [1, 2, 1, 3],
        niveles: {
          "1": { tareas: ["t"] },
          "2": { tareas: ["t"], kit: [{ codigo: rep.codigo, cantidad: 1 }] },
          "3": { tareas: ["t"] },
        },
      });
      expect(plan.status, JSON.stringify(plan.body)).toBe(201);
      await sql(
        g,
        `INSERT INTO mantenimiento_servicios (tenant_id, equipo_id, nivel, paso, medida, lectura, hecho_en)
         SELECT $1, e.id, 1, 0, 'horometro', 1000, '2026-01-10T12:00:00Z'
           FROM equipos e WHERE e.tenant_id = $1 AND e.tipo = $2`,
        [g.tenant.id, tipo]
      );
      const t0 = Date.now();
      const r = await almacen(ag);
      expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBe(200);
      expect(r.body.servicios).toHaveLength(200);
      expect(r.body.total_servicios).toBe(250);
      expect(r.body.cifras.servicios_sin_kit_completo).toBe(250);
      expect(Date.now() - t0).toBeLessThan(5000);
    }, 120_000);
  });

  describe("5 · carreras", () => {
    it("20 lecturas de cada vista mientras se anotan repuestos: todas 200 y con la forma de siempre", async () => {
      const rep = await repuesto(admin, 100);
      const id = await orden(admin);
      const anotar = Array.from({ length: 10 }, () =>
        admin
          .post(`${OT}/${id}/repuestos`)
          .send({ cliente_uuid: randomUUID(), repuesto_id: rep.id, cantidad: 1 })
      );
      const lecturas = Array.from({ length: 20 }, (_, i) =>
        i % 2 ? almacen(admin) : iperc(admin)
      );
      const todas = await Promise.all([...anotar, ...lecturas]);
      for (const r of todas)
        expect(r.status, JSON.stringify(r.body).slice(0, 200)).toBeLessThan(300);
      const final = await almacen(admin);
      expect(final.body.lineas.filter((l: { orden_id: number }) => l.orden_id === id)).toHaveLength(
        10
      );
    });
  });

  describe("6 · qué no sale", () => {
    it("ninguna fila trae ids de personas ni datos de otra empresa", async () => {
      const aislado = await orden(adminB, { titulo: "Solo de B" });
      const r = await iperc(admin);
      const ordenes = r.body.ordenes as OrdenIperc[];
      expect(ordenes.some((o) => o.id === aislado)).toBe(false);
      for (const o of ordenes) {
        expect(Object.keys(o)).not.toEqual(
          expect.arrayContaining(["creado_por", "asignado_a", "tenant_id"])
        );
        expect(o).not.toHaveProperty("tenant_id");
        expect(o).not.toHaveProperty("creado_por");
        expect(o).not.toHaveProperty("asignado_a");
      }
      const al = await almacen(admin);
      for (const l of al.body.lineas as Record<string, unknown>[]) {
        expect(l).not.toHaveProperty("tenant_id");
        expect(l).not.toHaveProperty("creado_por");
      }
    });
  });
});
