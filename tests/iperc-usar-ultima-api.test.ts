/** tests/iperc-usar-ultima-api.test.ts
 *
 * «Usar lo de la última vez» contra la base (#836): viene apagado, lo encienden SSOMA o el administrador por tarea, cada
 * conductor recibe solo lo suyo, lo rechazado no se copia y no se cruza entre empresas.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular } from "./iperc-cabecera-fixture";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";
const U = `${I}/ultimos`;

type Agente = ReturnType<typeof request.agent>;

describe("usar lo de la última vez", () => {
  const tenants: string[] = [];
  let tenantId: string;
  let admin: Agente;
  let otraEmpresa: Agente;
  let conductor: Agente;
  let ssoma: Agente;
  let otroConductor: Agente;
  let slug: string;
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
  const llenar = async (
    quien: Agente,
    cambios: Partial<ReturnType<typeof cabeceraDelCelular>> = {}
  ) => {
    const r = await quien.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular(),
      ...cambios,
      linea_base_id: lineaId,
      items: peligros.map((id) => ({ linea_base_item_id: id, comprendido: true })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body as { id: number };
  };
  const interruptor = (quien: Agente, usar: boolean) =>
    quien.patch(`${I}/lineas-base/${lineaId}/usar-ultima`).send({ usar });
  const ultimos = async (quien: Agente) => {
    const r = await quien.get(U);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.data as { linea_base_id: number; sirve: boolean; lugar: string }[];
  };

  beforeAll(async () => {
    const propia = await empresa();
    tenantId = propia.e.tenant.id;
    admin = propia.ag;
    otraEmpresa = (await empresa()).ag;
    conductor = await persona(propia.e.tenant.slug, "conductor_mina");
    ssoma = await persona(propia.e.tenant.slug, "supervisor_ssoma");
    slug = propia.e.tenant.slug;
    otroConductor = await persona(slug, "conductor_mina");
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

  it("viene apagado: aunque haya llenado, no hay nada que reutilizar", async () => {
    await llenar(conductor, { lugar: "Banco 1" });
    const tareas = (await conductor.get(`${I}/para-llenar`)).body.data;
    expect(tareas[0].usar_ultima).toBe(false);
    expect(await ultimos(conductor)).toEqual([]);
  });

  it("lo encienden SSOMA y el administrador; el conductor no, ni otra empresa", async () => {
    expect((await interruptor(conductor, true)).status).toBe(403);
    expect((await interruptor(otraEmpresa, true)).status).toBe(404);
    expect((await interruptor(admin, false)).status).toBe(200);
    const r = await interruptor(ssoma, true);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ id: lineaId, usar_ultima: true });
    expect((await conductor.get(`${I}/para-llenar`)).body.data[0].usar_ultima).toBe(true);
    const { rows } = await withTenant(tenantId, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real WHERE tenant_id = $1 AND tipo = 'iperc.linea_base_usar_ultima'`,
        [tenantId]
      )
    );
    expect(rows.length).toBeGreaterThan(0);
  });

  it("cada quien recibe solo lo último suyo", async () => {
    await llenar(conductor, { lugar: "Banco 2" });
    expect(await ultimos(conductor)).toMatchObject([
      { linea_base_id: lineaId, sirve: true, lugar: "Banco 2" },
    ]);
    expect(await ultimos(otroConductor)).toEqual([]);
    expect((await ssoma.get(U)).status).toBe(403);
  });

  it("el que no dejaba salir sí se copia: al enviarlo la salida se calcula de nuevo", async () => {
    const verificacion = cabeceraDelCelular().verificacion!;
    verificacion.herramientas_equipos = {
      ...verificacion.herramientas_equipos,
      en_perfecto_estado: false,
    };
    const { id } = await llenar(conductor, { lugar: "Banco 2b", verificacion });
    expect((await conductor.get(`${I}/${id}`)).body.salida).toBe("no_sale");
    expect(await ultimos(conductor)).toMatchObject([{ sirve: true, lugar: "Banco 2b" }]);
  });

  it("si el último fue rechazado no sirve, y no se salta a uno anterior", async () => {
    const { id } = await llenar(conductor, { lugar: "Banco 3" });
    const r = await admin
      .patch(`${I}/${id}/estado`)
      .send({ estado: "rechazado", motivo: "Falta el cono" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await ultimos(conductor)).toMatchObject([{ sirve: false, lugar: "Banco 3" }]);
  });

  it("al apagarlo se vuelve a llenar todo", async () => {
    expect((await interruptor(ssoma, false)).status).toBe(200);
    expect(await ultimos(conductor)).toEqual([]);
  });
});
