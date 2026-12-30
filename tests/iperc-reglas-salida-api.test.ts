/** tests/iperc-reglas-salida-api.test.ts
 *
 * «Salida del conductor» contra la base (#817): la cambia solo el administrador, no se cruza entre empresas, los tres
 * fijos no se tocan, el IPERC del conductor responde con la regla de su empresa y los ya llenados no cambian.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular, verificacionCompleta } from "./iperc-cabecera-fixture";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";
const R = `${I}/reglas-salida`;

type Agente = ReturnType<typeof request.agent>;

describe("reglas de salida del conductor por empresa", () => {
  const tenants: string[] = [];
  let tenantId: string;
  let admin: Agente;
  let otraEmpresa: Agente;
  let conductor: Agente;
  let ssoma: Agente;
  let lineaId: number;
  let peligros: number[];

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
  /** Nada delicado y sin casco. */
  const sinCasco = () => {
    const v = verificacionCompleta(false);
    v.riesgos_criticos = Object.fromEntries(Object.keys(v.riesgos_criticos).map((k) => [k, false]));
    v.epp = { ...v.epp, casco: false };
    return v;
  };
  const llenar = async () => {
    const r = await conductor.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular({ verificacion: sinCasco() }),
      linea_base_id: lineaId,
      items: peligros.map((id) => ({ linea_base_item_id: id, comprendido: true })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body as { id: number; salida: string; salida_motivos: string[] };
  };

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
    peligros = (await admin.get(`${I}/lineas-base/${lineaId}`)).body.items.map(
      (i: { id: number }) => i.id
    );
  }, 240_000);

  afterAll(async () => {
    for (const id of tenants) await borrarTenantDePrueba(id);
    await closeDatabase();
  }, 60_000);

  it("sin tocar nada rige lo de fábrica: sin casco, sale", async () => {
    expect((await admin.get(R)).body.reglas).toEqual({});
    expect((await llenar()).salida).toBe("sale");
  });

  it("solo el administrador las cambia; el conductor y SSOMA las leen", async () => {
    const reglas = { "epp.casco": "no_sale" };
    expect((await conductor.put(R).send({ reglas })).status).toBe(403);
    expect((await ssoma.put(R).send({ reglas })).status).toBe(403);
    const r = await admin.put(R).send({ reglas });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.reglas).toEqual(reglas);
    expect((await conductor.get(R)).body.reglas).toEqual(reglas);
    expect((await ssoma.get(R)).body.reglas).toEqual(reglas);
  });

  it("no se cruzan entre empresas", async () => {
    expect((await otraEmpresa.get(R)).body.reglas).toEqual({});
    expect((await otraEmpresa.put(R).send({ reglas: {} })).status).toBe(200);
    expect((await admin.get(R)).body.reglas).toEqual({ "epp.casco": "no_sale" });
  });

  it.each([
    ["residual ALTO", "residual.A"],
    ["herramientas en mal estado", "herramientas_equipos.en_perfecto_estado"],
    ["equipos móviles pesados", "riesgos_criticos.equipos_moviles_pesados"],
    ["un ítem que no existe", "epp.capa"],
  ])("rechaza cambiar %s", async (_caso, clave) => {
    expect((await admin.put(R).send({ reglas: { [clave]: "sale" } })).status).toBe(400);
  });

  it("el IPERC nuevo responde con la regla de la empresa; el ya llenado no cambia", async () => {
    const antes = (await conductor.get(I)).body.data.at(-1) as { id: number; salida: string };
    const nuevo = await llenar();
    expect(nuevo).toMatchObject({ salida: "no_sale", salida_motivos: ["Sin EPP: Casco"] });
    expect((await conductor.get(`${I}/${antes.id}`)).body.salida).toBe("sale");
  });

  it("avisa en vivo y volver a lo de fábrica vacía la lista", async () => {
    const r = await admin.put(R).send({ reglas: {} });
    expect(r.body.reglas).toEqual({});
    expect((await llenar()).salida).toBe("sale");
    const { rows } = await withTenant(tenantId, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real WHERE tenant_id = $1 AND tipo = 'iperc.reglas_salida_cambiadas'`,
        [tenantId]
      )
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});
