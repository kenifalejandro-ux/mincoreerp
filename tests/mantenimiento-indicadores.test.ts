/** tests/mantenimiento-indicadores.test.ts
 *
 * M11 PR1: lo que calcula `GET /mantenimiento/indicadores`.
 *
 * 1. Las cifras (disponibilidad, MTTR, MTBF, horas perdidas, bloques) contra un cálculo hecho a mano.
 * 2. Autonomía: sin Órdenes de trabajo o sin Checklists el bloque va en null, sin 403.
 * 3. Bordes: periodo sin datos (null, no NaN), periodo inválido, filtros, lo cancelado y lo quitado.
 * 4. Nada se cruza entre empresas y responde rápido con muchas órdenes.
 */
import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, idUnico } from "./helpers";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MODULOS } from "../src/modules/registry";

const PASSWORD = "ClaveDePrueba123";
const MANT = "/api/erp/mantenimiento";
const TODO = ["mantenimiento", "checklists", "ordenes_trabajo"];

describe("Mantenimiento: Indicadores (M11)", () => {
  const empresas: Awaited<ReturnType<typeof crearTenantDePrueba>>[] = [];

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  const empresaCon = async (modulos: string[]) => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: modulos.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    const sql = (texto: string, params: unknown[] = []) =>
      withTenant(e.tenant.id, (c) => c.query(texto, [e.tenant.id, ...params]));
    return { ag, sql, empresa: e };
  };
  type Empresa = Awaited<ReturnType<typeof empresaCon>>;

  const unidad = async (e: Empresa, extra: Record<string, unknown> = {}) => {
    const placa = idUnico("U").slice(-12).toUpperCase();
    const r = await e.ag
      .post(`${MANT}/equipos`)
      .send({ placa_codigo: placa, tipo: "Volquete", ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return { id: Number(r.body.id), placa };
  };

  /** Una orden con las horas contadas hacia atrás desde ahora: creada hace `creada` h, cerrada hace `cerrada` h. */
  const orden = (
    e: Empresa,
    equipoId: number,
    o: { tipo?: string; estado?: string; creada: number; cerrada?: number }
  ) =>
    e.sql(
      `INSERT INTO ordenes_trabajo (tenant_id, equipo_id, titulo, tipo, estado, creado_por, creado_en, fecha_cierre)
       VALUES ($1, $2, 'Prueba', $3, $4, $5, now() - make_interval(hours => $6::int),
               CASE WHEN $7::int IS NULL THEN NULL ELSE now() - make_interval(hours => $7::int) END)`,
      [
        equipoId,
        o.tipo ?? "correctivo",
        o.estado ?? (o.cerrada === undefined ? "abierta" : "completada"),
        e.empresa.usuario.id,
        o.creada,
        o.cerrada ?? null,
      ]
    );

  const indicadores = async (e: Empresa, query = "") => {
    const r = await e.ag.get(`${MANT}/indicadores${query}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  it("las cifras salen como el cálculo a mano", async () => {
    const e = await empresaCon(TODO);
    const a = await unidad(e);
    const b = await unidad(e);
    await orden(e, a.id, { creada: 240, cerrada: 216 }); // 24 h
    await orden(e, a.id, { creada: 100, cerrada: 88 }); // 12 h
    await orden(e, b.id, { creada: 50, cerrada: 44 }); // 6 h
    await orden(e, b.id, { creada: 30 }); // abierta: 30 h hasta ahora
    await orden(e, b.id, { tipo: "preventivo", creada: 20 });
    await orden(e, b.id, { estado: "cancelada", creada: 60, cerrada: 10 }); // no cuenta

    const r = await indicadores(e, "?dias=30");
    expect(r.unidades).toBe(2);
    expect(r.horas_perdidas).toBeCloseTo(72, 1);
    expect(r.tarjetas.disponibilidad.valor).toBe(95); // 1 − 72 / (2 × 30 × 24)
    expect(r.tarjetas.mttr.valor).toBe(14); // (24 + 12 + 6) / 3 cerradas
    expect(r.tarjetas.mttr.reparaciones).toBe(3);
    expect(r.tarjetas.mtbf.valor).toBe(150); // 2 × 30 × 10 / 4 fallas
    expect(r.tarjetas.mtbf.fallas).toBe(4);
    // Metas por defecto: 90 %, 24 h, 300 h.
    expect(r.tarjetas.disponibilidad.cumple).toBe(true);
    expect(r.tarjetas.mttr.cumple).toBe(true);
    expect(r.tarjetas.mtbf.cumple).toBe(false);
    expect(r.ordenes.correctivo_vs_preventivo).toEqual({ correctivo: 4, preventivo: 1 });
    expect(r.ordenes.antiguedad.total).toBe(2); // la correctiva abierta y la preventiva
    expect(r.ordenes.antiguedad.de_0_a_1_dias).toBe(2);
    expect(r.ordenes.carga_por_mecanico).toEqual([
      { asignado_a: null, mecanico: null, ordenes: 2 },
    ]);
    expect(r.ordenes.unidades_con_mas_fallas.map((u: { fallas: number }) => u.fallas)).toEqual([
      2, 2,
    ]);
    expect(r.barras).toHaveLength(7);
    expect(r.disponibilidad_por_area).toHaveLength(1);
    expect(r.disponibilidad_por_area[0].unidades).toBe(2);
  });

  it("el periodo recorta: con 7 días no cuentan las órdenes de hace 10", async () => {
    const e = await empresaCon(TODO);
    const a = await unidad(e);
    await orden(e, a.id, { creada: 240, cerrada: 216 }); // fuera de 7 días
    await orden(e, a.id, { creada: 24, cerrada: 12 }); // 12 h dentro
    const r = await indicadores(e, "?dias=7");
    expect(r.horas_perdidas).toBeCloseTo(12, 1);
    expect(r.tarjetas.mtbf.fallas).toBe(1);
    expect(r.tarjetas.mttr.reparaciones).toBe(1);
    // La de hace 10 días cae en el periodo anterior (días 7 a 14): 1 falla, 1 × 7 × 10 / 1 = 70 h.
    expect(r.tarjetas.mtbf.anterior).toBe(70);
  });

  it("sin datos en el periodo: null en vez de NaN, disponibilidad plena", async () => {
    const e = await empresaCon(TODO);
    await unidad(e);
    const r = await indicadores(e);
    expect(r.tarjetas.mttr.valor).toBeNull();
    expect(r.tarjetas.mttr.cumple).toBeNull();
    expect(r.tarjetas.mtbf.valor).toBeNull();
    expect(r.tarjetas.disponibilidad.valor).toBe(100);
    expect(r.horas_perdidas).toBe(0);
    expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/);
  });

  it("empresa sin unidades: nada se divide por cero", async () => {
    const e = await empresaCon(TODO);
    const r = await indicadores(e);
    expect(r.unidades).toBe(0);
    expect(r.tarjetas.disponibilidad.valor).toBeNull();
    expect(r.ordenes.antiguedad.total).toBe(0);
    expect(r.cumplimiento_preventivo.valor).toBeNull();
  });

  it("sin Órdenes de trabajo: tarjetas y bloques de órdenes en null; el preventivo se calcula", async () => {
    const e = await empresaCon(["mantenimiento", "checklists"]);
    await unidad(e);
    const r = await indicadores(e);
    expect(r.tarjetas).toBeNull();
    expect(r.ordenes).toBeNull();
    expect(r.barras).toBeNull();
    expect(r.disponibilidad_por_area).toBeNull();
    expect(r.checklists).toEqual({ fallas_frecuentes: [] });
    expect(r.cumplimiento_preventivo.meta).toBe(90);
  });

  it("sin Checklists: ese bloque en null y lo demás sigue", async () => {
    const e = await empresaCon(["mantenimiento", "ordenes_trabajo"]);
    await unidad(e);
    const r = await indicadores(e);
    expect(r.checklists).toBeNull();
    expect(r.tarjetas).not.toBeNull();
  });

  it("solo Mantenimiento: sin 403 y todo lo ajeno en null", async () => {
    const e = await empresaCon(["mantenimiento"]);
    const r = await indicadores(e);
    expect(r.ordenes).toBeNull();
    expect(r.checklists).toBeNull();
  });

  it("periodo inválido o filtro con basura: 400, no 500", async () => {
    const e = await empresaCon(TODO);
    for (const q of ["?dias=15", "?dias=abc", "?dias=-7", "?area=1;DROP", "?propiedad=otra"]) {
      const r = await e.ag.get(`${MANT}/indicadores${q}`);
      expect(r.status, q).toBe(400);
    }
  });

  it("los filtros de tipo, área y propiedad dejan solo esas unidades", async () => {
    const e = await empresaCon(TODO);
    const area = await e.ag.post(`${MANT}/areas`).send({ nombre: "Cantera" });
    expect(area.status).toBe(201);
    const a = await unidad(e, { area_id: area.body.id, propiedad: "alquilada" });
    const b = await unidad(e, { tipo: "Cargador" });
    await orden(e, a.id, { creada: 24, cerrada: 12 });
    await orden(e, b.id, { creada: 48, cerrada: 24 });

    expect((await indicadores(e, `?area=${area.body.id}`)).unidades).toBe(1);
    expect((await indicadores(e, "?area=sin_area")).unidades).toBe(1);
    expect((await indicadores(e, "?propiedad=alquilada")).unidades).toBe(1);
    const cargador = await indicadores(e, "?tipo=cargador");
    expect(cargador.unidades).toBe(1);
    expect(cargador.horas_perdidas).toBeCloseTo(24, 1);
    expect((await indicadores(e, "?tipo=NoExiste")).unidades).toBe(0);
  });

  it("una unidad quitada no cuenta, ni sus órdenes", async () => {
    const e = await empresaCon(TODO);
    const a = await unidad(e);
    const b = await unidad(e);
    await orden(e, a.id, { creada: 24, cerrada: 12 });
    await orden(e, b.id, { creada: 24, cerrada: 12 });
    await e.sql("UPDATE equipos SET activo = false WHERE tenant_id = $1 AND id = $2", [b.id]);
    const r = await indicadores(e);
    expect(r.unidades).toBe(1);
    expect(r.tarjetas.mtbf.fallas).toBe(1);
    expect(r.horas_perdidas).toBeCloseTo(12, 1);
  });

  it("las horas de una unidad nunca pasan de las del periodo (órdenes cruzadas)", async () => {
    const e = await empresaCon(TODO);
    const a = await unidad(e);
    for (let i = 0; i < 3; i++) await orden(e, a.id, { creada: 200 });
    const r = await indicadores(e, "?dias=7");
    expect(r.horas_perdidas).toBeCloseTo(168, 0);
    expect(r.tarjetas.disponibilidad.valor).toBe(0);
  });

  it("nada se cruza entre empresas", async () => {
    const e1 = await empresaCon(TODO);
    const e2 = await empresaCon(TODO);
    const a = await unidad(e1);
    await orden(e1, a.id, { creada: 24, cerrada: 12 });
    const r = await indicadores(e2);
    expect(r.unidades).toBe(0);
    expect(r.horas_perdidas).toBe(0);
    expect(r.ordenes.unidades_con_mas_fallas).toEqual([]);
  });

  it("responde rápido con muchas órdenes", async () => {
    const e = await empresaCon(TODO);
    const a = await unidad(e);
    await e.sql(
      `INSERT INTO ordenes_trabajo (tenant_id, equipo_id, titulo, tipo, estado, creado_por, creado_en, fecha_cierre)
       SELECT $1, $2, 'Masiva', CASE WHEN n % 3 = 0 THEN 'preventivo' ELSE 'correctivo' END, 'completada', $3,
              now() - make_interval(hours => (n % 2000) + 2), now() - make_interval(hours => (n % 2000) + 1)
         FROM generate_series(1, 20000) n`,
      [a.id, e.empresa.usuario.id]
    );
    const t = Date.now();
    const r = await indicadores(e, "?dias=90");
    expect(Date.now() - t).toBeLessThan(3000);
    expect(r.tarjetas.mttr.valor).toBe(1);
    expect(r.tarjetas.disponibilidad.valor).toBeGreaterThanOrEqual(0);
  });
  it("con un mecánico asignado: su carga se cuenta aparte de «sin asignar»", async () => {
    const e = await empresaCon(TODO);
    const a = await unidad(e);
    await orden(e, a.id, { creada: 5 });
    await orden(e, a.id, { creada: 6 });
    await orden(e, a.id, { creada: 7 });
    await e.sql(
      `UPDATE ordenes_trabajo SET asignado_a = $2
        WHERE tenant_id = $1 AND id IN (SELECT id FROM ordenes_trabajo WHERE tenant_id = $1 ORDER BY id LIMIT 2)`,
      [e.empresa.usuario.id]
    );
    const r = await indicadores(e);
    expect(r.ordenes.carga_por_mecanico).toEqual([
      { asignado_a: e.empresa.usuario.id, mecanico: e.empresa.usuario.nombre, ordenes: 2 },
      { asignado_a: null, mecanico: null, ordenes: 1 },
    ]);
  });

  it("fallas más frecuentes: cuenta las preguntas en «malo» de los checklists del periodo", async () => {
    const e = await empresaCon(TODO);
    const a = await unidad(e);
    const f = await e.ag.post("/api/erp/checklists/plantillas").send({
      nombre: idUnico("Pre-uso"),
      items: [{ descripcion: "Frenos", critica: true }, { descripcion: "Luces" }],
    });
    expect(f.status, JSON.stringify(f.body)).toBe(201);
    const llenar = async (malas: string[]) => {
      const r = await e.ag.post("/api/erp/checklists").send({
        plantilla_id: Number(f.body.id),
        equipo_id: a.id,
        items: ["Frenos", "Luces"].map((descripcion) => ({
          descripcion,
          estado: malas.includes(descripcion) ? "malo" : "bien",
        })),
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    };
    await llenar(["Frenos", "Luces"]);
    await llenar(["Frenos"]);
    await llenar([]);
    const r = await indicadores(e);
    expect(r.checklists.fallas_frecuentes).toEqual([
      { descripcion: "Frenos", veces: 2, criticas: 2 },
      { descripcion: "Luces", veces: 1, criticas: 0 },
    ]);
    // Otra empresa no ve estas fallas.
    const otra = await empresaCon(TODO);
    expect((await indicadores(otra)).checklists.fallas_frecuentes).toEqual([]);
  });
});
