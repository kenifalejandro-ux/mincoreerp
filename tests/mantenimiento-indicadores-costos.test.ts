/** tests/mantenimiento-indicadores-costos.test.ts
 *
 * M14, PR 4: el bloque de costos de Indicadores (`costos` en GET /mantenimiento/indicadores).
 *
 * 1. Sin Órdenes de trabajo: `costos` en null (no ceros).
 * 2. El total contra un cálculo a mano: repuestos con y sin precio, horas × tarifa, servicios; solo órdenes
 *    COMPLETADAS de una unidad del filtro (no canceladas, abiertas ni de texto libre). Sin tarifa: parcial.
 * 3. Presupuesto prorrateado al periodo con ✓/✗; sin presupuesto, null.
 * 4. Una orden se carga al periodo de su cierre; las horas anotadas después del cierre cuentan.
 * 5. Filtros y otra empresa.
 */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, idUnico } from "./helpers";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MODULOS } from "../src/modules/registry";

const PASSWORD = "ClaveDePrueba123";
const MANT = "/api/erp/mantenimiento";
const OT = "/api/erp/ordenes_trabajo";

const ayer = () =>
  new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Lima" });

describe("Mantenimiento: costos en Indicadores (M14)", () => {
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
    return { ag, id: e.tenant.id };
  };
  type Empresa = Awaited<ReturnType<typeof empresaCon>>;

  const unidad = async (e: Empresa, tipo = "Volquete") => {
    const placa = idUnico("U").slice(-12).toUpperCase();
    const r = await e.ag.post(`${MANT}/equipos`).send({ placa_codigo: placa, tipo });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };
  const post = async (e: Empresa, url: string, body: object) => {
    const r = await e.ag.post(url).send(body);
    expect(r.status, `${url}: ${JSON.stringify(r.body)}`).toBe(201);
    return r.body;
  };
  /** Una orden con sus costos; `cerrar` la completa (o cancela). */
  const orden = async (
    e: Empresa,
    destino: { equipo_id?: number; activo_texto?: string },
    c: {
      repuestos?: [number, number | null][];
      horas?: number[];
      servicios?: number[];
      cerrar?: "completada" | "cancelada" | null;
    }
  ) => {
    const o = await post(e, OT, { titulo: "Prueba", tipo: "correctivo", ...destino });
    for (const [cantidad, precio] of c.repuestos ?? []) {
      await post(e, `${OT}/${o.id}/repuestos`, {
        cliente_uuid: randomUUID(),
        descripcion: "Repuesto",
        cantidad,
        ...(precio === null ? {} : { precio_unitario: precio }),
      });
    }
    for (const horas of c.horas ?? []) {
      await post(e, `${OT}/${o.id}/horas`, { cliente_uuid: randomUUID(), fecha: ayer(), horas });
    }
    for (const monto of c.servicios ?? []) {
      await post(e, `${OT}/${o.id}/servicios`, {
        cliente_uuid: randomUUID(),
        descripcion: "Servicio",
        monto,
      });
    }
    const cerrar = c.cerrar === undefined ? "completada" : c.cerrar;
    if (cerrar === "completada") {
      for (const estado of ["en_progreso", "completada"]) {
        expect((await e.ag.patch(`${OT}/${o.id}/estado`).send({ estado })).status).toBe(200);
      }
    } else if (cerrar === "cancelada") {
      expect((await e.ag.patch(`${OT}/${o.id}/estado`).send({ estado: "cancelada" })).status).toBe(
        200
      );
    }
    return o.id as number;
  };
  const costos = async (e: Empresa, query = "?dias=30") => {
    const r = await e.ag.get(`${MANT}/indicadores${query}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.costos;
  };
  const config = (e: Empresa, cuerpo: object) => e.ag.put(`${MANT}/config`).send(cuerpo);

  it("sin Órdenes de trabajo el bloque de costos va en null", async () => {
    const e = await empresaCon(["mantenimiento"]);
    await unidad(e);
    expect(await costos(e)).toBeNull();
  });

  it("el total sale del cálculo a mano; sin tarifa es parcial; con presupuesto da ✓/✗", async () => {
    const e = await empresaCon(["mantenimiento", "ordenes_trabajo"]);
    const a = await unidad(e);
    const b = await unidad(e, "Cargador");
    // A: repuestos 2 × 10 + 1 sin precio, 3 h, servicio 100.
    await orden(
      e,
      { equipo_id: a },
      {
        repuestos: [
          [2, 10],
          [1, null],
        ],
        horas: [3],
        servicios: [100],
      }
    );
    // B: servicio 50.
    await orden(e, { equipo_id: b }, { servicios: [50] });
    // No cuentan: cancelada, abierta y de texto libre.
    await orden(e, { equipo_id: a }, { servicios: [999], cerrar: "cancelada" });
    await orden(e, { equipo_id: a }, { servicios: [888], cerrar: null });
    await orden(e, { activo_texto: "Horno 4" }, { servicios: [777] });

    const sinTarifa = await costos(e);
    expect(sinTarifa).toMatchObject({
      ordenes: 2,
      repuestos: 20,
      repuestos_sin_precio: 1,
      horas: 3,
      tarifa_hora: null,
      mano_de_obra: null,
      servicios: 150,
      total: 170,
      parcial: true,
      presupuesto: null,
      cumple: null,
    });

    expect((await config(e, { tarifa_hora: 40, presupuesto_mensual: 3000 })).status).toBe(200);
    const conTarifa = await costos(e);
    expect(conTarifa).toMatchObject({
      mano_de_obra: 120,
      total: 290,
      parcial: true, // sigue el repuesto sin precio
      presupuesto: 3000,
      presupuesto_mensual: 3000,
      cumple: true,
    });
    expect(
      conTarifa.unidades_mas_caras.map(
        (u: { equipo_id: number; total: number; ordenes: number }) => [
          u.equipo_id,
          u.total,
          u.ordenes,
        ]
      )
    ).toEqual([
      [a, 240, 1],
      [b, 50, 1],
    ]);
    // En 7 días el presupuesto se prorratea: 3000 × 7 ÷ 30 = 700.
    expect(await costos(e, "?dias=7")).toMatchObject({ presupuesto: 700, cumple: true });
    expect((await config(e, { presupuesto_mensual: 200 })).status).toBe(200);
    expect(await costos(e)).toMatchObject({ presupuesto: 200, cumple: false });
  });

  it("se carga al periodo del cierre; las horas anotadas después del cierre cuentan", async () => {
    const e = await empresaCon(["mantenimiento", "ordenes_trabajo"]);
    const a = await unidad(e);
    await config(e, { tarifa_hora: 10 });
    const vieja = await orden(e, { equipo_id: a }, { servicios: [500] });
    await withTenant(e.id, (c) =>
      c.query(
        `UPDATE ordenes_trabajo SET creado_en = now() - interval '45 days', inicio_en = now() - interval '41 days',
                fecha_cierre = now() - interval '40 days' WHERE tenant_id = $1 AND id = $2`,
        [e.id, vieja]
      )
    );
    const nueva = await orden(e, { equipo_id: a }, { servicios: [100] });
    // Horas anotadas con la orden ya completada.
    await post(e, `${OT}/${nueva}/horas`, { cliente_uuid: randomUUID(), fecha: ayer(), horas: 2 });

    expect(await costos(e, "?dias=30")).toMatchObject({ ordenes: 1, total: 120, parcial: false });
    expect(await costos(e, "?dias=90")).toMatchObject({ ordenes: 2, total: 620 });
  });

  it("los filtros eligen las unidades y otra empresa no cuenta", async () => {
    const e = await empresaCon(["mantenimiento", "ordenes_trabajo"]);
    const otra = await empresaCon(["mantenimiento", "ordenes_trabajo"]);
    const v = await unidad(e, "Volquete");
    const c = await unidad(e, "Cargador");
    await orden(e, { equipo_id: v }, { servicios: [100] });
    await orden(e, { equipo_id: c }, { servicios: [40] });
    await orden(otra, { equipo_id: await unidad(otra) }, { servicios: [9999] });

    expect((await costos(e)).total).toBe(140);
    expect((await costos(e, "?dias=30&tipo=volquete")).total).toBe(100);
    expect((await costos(e, "?dias=30&tipo=Cargador")).unidades_mas_caras).toHaveLength(1);
    expect((await costos(otra)).total).toBe(9999);
  });
});
