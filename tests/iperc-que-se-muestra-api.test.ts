/** tests/iperc-que-se-muestra-api.test.ts
 *
 * «Qué se muestra» contra la base (#837): lo eligen SSOMA o el administrador por tarea, llega a quien llena, no se puede
 * ocultar un EPP que frena la salida ni dejar un bloque vacío, y no se cruza entre empresas.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { GRUPOS_SIEMPRE } from "../src/modules/iperc/formatoSic013";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";
const TODO = { riesgos_criticos: [] as string[], epp: [] as string[] };

type Agente = ReturnType<typeof request.agent>;

describe("qué se muestra al llenar", () => {
  const tenants: string[] = [];
  let tenantId: string;
  let admin: Agente;
  let otraEmpresa: Agente;
  let conductor: Agente;
  let ssoma: Agente;
  let lineaId: number;

  const empresa = async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenants.push(e.tenant.id);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "iperc" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    return { e, ag };
  };
  const persona = async (slug: string, rol: string) => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: `Persona ${rol}`, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status).toBe(200);
    return ag;
  };
  const elegir = (quien: Agente, ocultos: object) =>
    quien.patch(`${I}/lineas-base/${lineaId}/que-se-muestra`).send({ ocultos });
  const laTarea = async () => (await conductor.get(`${I}/para-llenar`)).body.data[0];

  beforeAll(async () => {
    const propia = await empresa();
    tenantId = propia.e.tenant.id;
    admin = propia.ag;
    otraEmpresa = (await empresa()).ag;
    conductor = await persona(propia.e.tenant.slug, "conductor_mina");
    ssoma = await persona(propia.e.tenant.slug, "supervisor_ssoma");
    const base = await admin.post(`${I}/lineas-base`).send({
      proceso_actividad: "Transporte",
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "Transporte",
          peligro: "Talud",
          riesgo: "Golpe",
          prob_inicial: "A",
          sev_inicial: 1,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Casco",
        },
      ],
    });
    expect(base.status, JSON.stringify(base.body)).toBe(201);
    lineaId = base.body.id as number;
    expect(
      (await admin.patch(`${I}/lineas-base/${lineaId}/estado`).send({ estado: "aprobado" })).status
    ).toBe(200);
  }, 240_000);

  afterAll(async () => {
    for (const id of tenants) await borrarTenantDePrueba(id);
    await closeDatabase();
  }, 60_000);

  it("viene mostrando todo", async () => {
    expect(await laTarea()).toMatchObject({ ocultos: {}, ocultos_en: null });
  });

  it("lo eligen SSOMA y el administrador; el conductor no, ni otra empresa", async () => {
    const ocultos = { riesgos_criticos: ["rayos", "aviacion"], epp: ["tyvek"] };
    expect((await elegir(conductor, ocultos)).status).toBe(403);
    expect((await elegir(otraEmpresa, ocultos)).status).toBe(404);
    // Guardar sin quitar nada no cuenta como un cambio.
    expect((await elegir(admin, TODO)).status).toBe(200);
    expect(await laTarea()).toMatchObject({ ocultos: {}, ocultos_en: null });
    const r = await elegir(ssoma, ocultos);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // Se guarda en el orden del formato.
    expect(await laTarea()).toMatchObject({
      ocultos: { riesgos_criticos: ["aviacion", "rayos"], epp: ["tyvek"] },
      ocultos_en: expect.any(String),
    });
    const { rows } = await withTenant(tenantId, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real WHERE tenant_id = $1 AND tipo = 'iperc.linea_base_que_se_muestra'`,
        [tenantId]
      )
    );
    expect(rows.length).toBeGreaterThan(0);
  });

  it("guardar lo mismo, en otro orden, no cuenta como un cambio", async () => {
    const antes = (await laTarea()).ocultos_en;
    await elegir(ssoma, { riesgos_criticos: ["rayos", "aviacion"], epp: ["tyvek"] });
    expect((await laTarea()).ocultos_en).toBe(antes);
    await elegir(ssoma, TODO);
    expect((await laTarea()).ocultos_en).not.toBe(antes);
  });

  it("rechaza lo que no existe, otros bloques y un bloque sin nada a la vista", async () => {
    const epp = GRUPOS_SIEMPRE.find((g) => g.id === "epp")!.conceptos.map((c) => c.id);
    for (const malo of [
      { ...TODO, epp: ["capa"] },
      { ...TODO, epp },
      { ...TODO, herramientas_equipos: ["en_perfecto_estado"] },
      { epp: [] },
    ]) {
      expect((await elegir(ssoma, malo)).status, JSON.stringify(malo)).toBe(400);
    }
  });

  it("no deja ocultar un EPP sin el cual el conductor no sale", async () => {
    const reglas = await admin
      .put(`${I}/reglas-salida`)
      .send({ reglas: { "epp.casco": "no_sale", "epp.guantes": "espera" } });
    expect(reglas.status, JSON.stringify(reglas.body)).toBe(200);
    const r = await elegir(ssoma, { ...TODO, epp: ["casco", "guantes", "tyvek"] });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain("Casco, Guantes");
    expect((await laTarea()).ocultos).toEqual({});
    expect((await elegir(ssoma, { ...TODO, epp: ["tyvek"] })).status).toBe(200);
  });
});
