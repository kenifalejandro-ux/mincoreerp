/** tests/mantenimiento-indicadores-historial.test.ts
 *
 * M13 PR3: el cumplimiento del preventivo de Indicadores con serie real, contada desde las fotos diarias.
 *
 * 1. Sin fotos: siete semanas en null, sin variación y «0 días de historial» (no ceros inventados).
 * 2. Con fotos: el porcentaje de cada semana contra un cálculo a mano; los bordes de la semana (ayer y hace 7
 *    días dentro de la semana 0, hace 8 en la 1; hoy no cuenta); una semana con todo vencido da 0, no null.
 * 3. La variación sale del día de hace `dias` días; sin foto ese día, null.
 * 4. Los filtros (tipo, área, sin área, propiedad) se aplican a lo que dice la foto, no a lo de hoy.
 * 5. Autonomía: solo con Mantenimiento responde igual (la tabla es del módulo). El valor de la tarjeta sigue
 *    siendo el de hoy. Otra empresa no cuenta. */
import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba } from "./helpers";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MODULOS } from "../src/modules/registry";

const PASSWORD = "ClaveDePrueba123";
const MANT = "/api/erp/mantenimiento";

interface Foto {
  hace: number;
  equipo: number;
  estado: string | null;
  tipo?: string;
  area?: number | null;
  propiedad?: string;
}

describe("Mantenimiento: cumplimiento del preventivo desde el historial (M13)", () => {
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

  /** Una foto de hace `hace` días (en fecha de Lima). */
  const foto = (e: Empresa, f: Foto) =>
    withTenant(e.id, (c) =>
      c.query(
        `INSERT INTO mantenimiento_historial_diario
           (tenant_id, fecha, equipo_id, tipo, area_id, propiedad, estado_unidad, estado_preventivo)
         VALUES ($1, (now() AT TIME ZONE 'America/Lima')::date - $2::int, $3, $4, $5, $6, 'operativa', $7)`,
        [
          e.id,
          f.hace,
          f.equipo,
          f.tipo ?? "Volquete",
          f.area ?? null,
          f.propiedad ?? "propia",
          f.estado,
        ]
      )
    );

  const indicadores = async (e: Empresa, query = "") => {
    const r = await e.ag.get(`${MANT}/indicadores${query}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.cumplimiento_historial as {
      semanas: { desde: string; valor: number | null }[];
      anterior: number | null;
      dias_de_historial: number;
    };
  };
  const valores = (h: Awaited<ReturnType<typeof indicadores>>) => h.semanas.map((s) => s.valor);

  it("sin fotos: siete semanas en null, sin variación y cero días de historial", async () => {
    const e = await empresaCon(["mantenimiento"]);
    const h = await indicadores(e);
    expect(h.semanas).toHaveLength(7);
    expect(valores(h)).toEqual([null, null, null, null, null, null, null]);
    expect(h.anterior).toBeNull();
    expect(h.dias_de_historial).toBe(0);
  });

  it("cada semana sale del cálculo a mano y respeta los bordes", async () => {
    const e = await empresaCon(["mantenimiento"]);
    // Semana más reciente (hace 1 a 7 días). Hace 1 día: al día, próximo, vencido, sin datos y sin plan; solo
    // cuentan los 3 con plan y datos.
    await foto(e, { hace: 1, equipo: 1, estado: "al_dia" });
    await foto(e, { hace: 1, equipo: 2, estado: "proximo" });
    await foto(e, { hace: 1, equipo: 3, estado: "vencido" });
    await foto(e, { hace: 1, equipo: 4, estado: "sin_datos" });
    await foto(e, { hace: 1, equipo: 5, estado: null });
    // El borde viejo de esa semana: hace 7 días sigue dentro (otra al día) → 3 de 4 = 75.
    await foto(e, { hace: 7, equipo: 1, estado: "al_dia" });
    // Hace 8 y 14 días: la semana anterior, todo vencido → 0, no null.
    await foto(e, { hace: 8, equipo: 1, estado: "vencido" });
    await foto(e, { hace: 14, equipo: 1, estado: "vencido" });
    // Hace 15 días: la semana de antes (3), una sola foto al día → 100.
    await foto(e, { hace: 15, equipo: 1, estado: "al_dia" });
    // Hoy no cuenta: la foto de hoy se saca esta noche.
    await foto(e, { hace: 0, equipo: 1, estado: "vencido" });
    // Fuera de las siete semanas (hace 50 días): no aparece en ninguna.
    await foto(e, { hace: 50, equipo: 1, estado: "vencido" });

    const h = await indicadores(e);
    // La más vieja primero: semanas 6..0.
    expect(valores(h)).toEqual([null, null, null, null, 100, 0, 75]);
    expect(h.dias_de_historial).toBe(7);
  });

  it("la semana 0 empieza a medianoche de Lima de hace 7 días", async () => {
    const e = await empresaCon(["mantenimiento"]);
    const h = await indicadores(e);
    const esperado = await withTenant(e.id, (c) =>
      c.query<{ d: Date }>(
        `SELECT (((now() AT TIME ZONE 'America/Lima')::date - 7)::timestamp AT TIME ZONE 'America/Lima') AS d`
      )
    );
    expect(new Date(h.semanas[6].desde).toISOString()).toBe(esperado.rows[0].d.toISOString());
    expect(new Date(h.semanas[5].desde).getTime()).toBe(
      new Date(h.semanas[6].desde).getTime() - 7 * 24 * 3_600_000
    );
  });

  it("la variación sale de la foto de hace `dias` días; sin foto ese día es null", async () => {
    const e = await empresaCon(["mantenimiento"]);
    await foto(e, { hace: 30, equipo: 1, estado: "al_dia" });
    await foto(e, { hace: 30, equipo: 2, estado: "vencido" });
    await foto(e, { hace: 7, equipo: 1, estado: "al_dia" });
    await foto(e, { hace: 29, equipo: 3, estado: "vencido" });

    expect((await indicadores(e, "?dias=30")).anterior).toBe(50);
    expect((await indicadores(e, "?dias=7")).anterior).toBe(100);
    expect((await indicadores(e, "?dias=90")).anterior).toBeNull();
  });

  it("los filtros se aplican a lo que dice la foto", async () => {
    const e = await empresaCon(["mantenimiento"]);
    const area = await e.ag.post(`${MANT}/areas`).send({ nombre: "Cantera" });
    expect(area.status).toBe(201);
    const areaId = Number(area.body.id);
    await foto(e, { hace: 1, equipo: 1, estado: "al_dia", tipo: "Volquete", area: areaId });
    await foto(e, {
      hace: 1,
      equipo: 2,
      estado: "vencido",
      tipo: "Camioneta",
      propiedad: "alquilada",
    });
    await foto(e, {
      hace: 1,
      equipo: 3,
      estado: "vencido",
      tipo: "Volquete",
      propiedad: "alquilada",
    });

    const ultima = async (q: string) => valores(await indicadores(e, q))[6];
    expect(await ultima("")).toBe(33);
    expect(await ultima("?tipo=volquete")).toBe(50); // sin distinguir mayúsculas
    expect(await ultima("?tipo=Camioneta")).toBe(0);
    expect(await ultima(`?area=${areaId}`)).toBe(100);
    expect(await ultima("?area=sin_area")).toBe(0);
    expect(await ultima("?propiedad=propia")).toBe(100);
    expect(await ultima("?propiedad=alquilada")).toBe(0);
    expect(await ultima("?tipo=Grua")).toBeNull();
    // Los días de historial son de toda la empresa, con o sin filtros.
    expect((await indicadores(e, "?tipo=Grua")).dias_de_historial).toBe(1);
  });

  it("otra empresa no cuenta", async () => {
    const a = await empresaCon(["mantenimiento"]);
    const b = await empresaCon(["mantenimiento"]);
    await foto(a, { hace: 1, equipo: 1, estado: "vencido" });
    expect(valores(await indicadores(a))[6]).toBe(0);
    const hb = await indicadores(b);
    expect(valores(hb)[6]).toBeNull();
    expect(hb.dias_de_historial).toBe(0);
  });

  it("con todos los módulos responde igual y el valor de la tarjeta sigue siendo el de hoy", async () => {
    const e = await empresaCon(["mantenimiento", "checklists", "ordenes_trabajo"]);
    await foto(e, { hace: 1, equipo: 1, estado: "vencido" });
    const r = await e.ag.get(`${MANT}/indicadores?dias=30`);
    expect(r.status).toBe(200);
    expect(r.body.cumplimiento_historial.semanas[6].valor).toBe(0);
    // Sin unidades hoy no hay nada que cumplir: el valor de hoy es null, aunque la foto diga 0.
    expect(r.body.cumplimiento_preventivo.valor).toBeNull();
    expect(r.body.barras).toHaveLength(7);
  });
});
