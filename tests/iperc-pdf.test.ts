/** tests/iperc-pdf.test.ts
 *
 * El resumen en PDF del IPERC (#756): el de uno y el de un rango de días.
 *  · Lo baja quien puede ver ese IPERC («solo lo suyo»): el líder el de su alcance; SSOMA y el administrador, todos.
 *  · El resumen de un rango lo bajan el administrador, SSOMA y los líderes; el conductor no.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { IpercService } from "../src/modules/iperc/iperc.service";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const IPERC = "/api/erp/iperc";

type Agente = ReturnType<typeof request.agent>;

describe("resumen en PDF del IPERC", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let lider: Agente;
  let ssoma: Agente;
  let conductor: Agente;
  let unidadDeLider: number;
  let unidadAjena: number;
  let otraEmpresa: Agente;
  let otraId: string;

  const alta = async (rol: string, nombre: string, ts = slug) => {
    const dni = dniUnico();
    const r = await admin.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: ts, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: r.body.id as string };
  };
  const crearIperc = async (equipoId: number) => {
    const r = await admin.post(IPERC).send({
      area_frente: "Frente 1",
      equipo_id: equipoId,
      items: [
        {
          etapa_actividad: "Traslado",
          peligro: "Vuelco",
          riesgo: "Lesión",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Cinturón y velocidad máxima",
        },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };

  const binario = (res: NodeJS.ReadableStream, cb: (e: Error | null, b: Buffer) => void): void => {
    const partes: Buffer[] = [];
    res.on("data", (c: Buffer) => partes.push(c));
    res.on("end", () => cb(null, Buffer.concat(partes)));
  };
  const pdf = (quien: Agente, ruta: string) =>
    quien
      .get(`${IPERC}${ruta}`)
      .buffer(true)
      .parse(binario as never);
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
  const rango = `?desde=${hoy}&hasta=${hoy}`;
  const esPdf = (r: { status: number; headers: Record<string, string>; body: unknown }) => {
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("application/pdf");
    expect((r.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
  };

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const mods = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["iperc", "mantenimiento", "checklists", "ordenes_trabajo"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(mods.status).toBe(200);
    admin = request.agent(app);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    const l = await alta("leader_mina", "Líder Uno");
    lider = l.ag;
    ssoma = (await alta("supervisor_ssoma", "Ing. SSOMA")).ag;
    conductor = (await alta("conductor_mina", "Conductor Uno")).ag;
    await withTenant(tenantId, async (cl) => {
      unidadDeLider = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'IPP-101','Volquete') RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
      unidadAjena = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'IPP-202','Volquete') RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
    });
    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${l.id}/alcance`)
      .send({ reglas: [{ tipo: "unidad", id: unidadDeLider }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);

    // Otra empresa, para comprobar que no se cruza.
    const b = await crearTenantDePrueba(PASSWORD);
    otraId = b.tenant.id;
    await request(app)
      .put(`/api/platform/tenants/${otraId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "iperc" ? "habilitado" : "deshabilitado",
        })),
      });
    otraEmpresa = request.agent(app);
    await otraEmpresa
      .post("/api/auth/login")
      .send({ tenantSlug: b.tenant.slug, email: b.usuario.email, password: PASSWORD });
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await borrarTenantDePrueba(otraId);
    await closeDatabase();
  }, 60_000);

  it("el líder baja el de su alcance y no el de otras unidades; SSOMA y el administrador, todos", async () => {
    const suyo = await crearIperc(unidadDeLider);
    const ajeno = await crearIperc(unidadAjena);
    esPdf(await pdf(lider, `/${suyo}/pdf`));
    expect((await pdf(lider, `/${ajeno}/pdf`)).status).toBe(404);
    for (const quien of [ssoma, admin]) {
      esPdf(await pdf(quien, `/${suyo}/pdf`));
      esPdf(await pdf(quien, `/${ajeno}/pdf`));
    }
    expect((await pdf(otraEmpresa, `/${suyo}/pdf`)).status).toBe(404);
    expect((await pdf(admin, `/999999999/pdf`)).status).toBe(404);
  });

  it("el resumen de un rango lo bajan el administrador, SSOMA y el líder; el conductor no", async () => {
    await crearIperc(unidadDeLider);
    for (const quien of [admin, ssoma, lider]) {
      esPdf(await pdf(quien, `/resumen/pdf${rango}`));
    }
    expect((await pdf(conductor, `/resumen/pdf${rango}`)).status).toBe(403);
  });

  it("el resumen se puede pedir de un solo tipo, y solo de los que existen", async () => {
    const especifico = await admin.post(IPERC).send({
      tipo: "especifico",
      tarea_especifica: "Cambio de talud",
      area_frente: "Frente específico",
      items: [
        {
          etapa_actividad: "Traslado",
          peligro: "Vuelco",
          riesgo: "Lesión",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Cinturón",
        },
      ],
    });
    expect(especifico.status, JSON.stringify(especifico.body)).toBe(201);
    const tiposDe = async (tipo?: "continuo" | "especifico") =>
      withTenant(tenantId, async (c) => {
        const filas = await IpercService.rango(c, tenantId, hoy, hoy, null, tipo);
        return [...new Set(filas.map((f: { tipo: string }) => f.tipo))].sort();
      });
    expect(await tiposDe()).toEqual(["continuo", "especifico"]);
    expect(await tiposDe("continuo")).toEqual(["continuo"]);
    expect(await tiposDe("especifico")).toEqual(["especifico"]);
    esPdf(await pdf(admin, `/resumen/pdf${rango}&tipo=especifico`));
    expect((await pdf(admin, `/resumen/pdf${rango}&tipo=otro`)).status).toBe(400);
  });

  it("el resumen valida el rango", async () => {
    expect((await pdf(admin, `/resumen/pdf?desde=${hoy}`)).status).toBe(400);
    expect((await pdf(admin, `/resumen/pdf?desde=2026-12-10&hasta=2026-12-01`)).status).toBe(400);
    expect((await pdf(admin, `/resumen/pdf?desde=2026-01-01&hasta=2026-12-01`)).status).toBe(400);
  });
});
