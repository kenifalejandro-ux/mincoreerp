/** tests/retencion-checklists-iperc.test.ts
 *
 * Conservación de checklists e IPERC (#730): nadie los elimina antes del plazo de la empresa (20 años por defecto);
 * cumplido, pasan a «vencidos» y solo el administrador puede eliminarlos. El plazo es por empresa.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const CK = "/api/erp/checklists";
const IPERC = "/api/erp/iperc";
const CONFIG = "/api/erp/mantenimiento/config";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;

describe("Conservación de checklists e IPERC", () => {
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;
  let plantillaId: number;

  const preparar = async (e: Empresa) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["mantenimiento", "checklists", "iperc"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    return ag;
  };
  const llenar = async () => {
    const r = await admin.post(CK).send({
      plantilla_id: plantillaId,
      activo_texto: idUnico("Unidad"),
      items: [{ descripcion: "Frenos", estado: "bien" }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };
  /** Pone el plazo de la empresa en 0 años: todo lo ya creado cuenta como vencido (solo se puede por base). */
  const plazo = (e: Empresa, anios: number) =>
    withTenant(e.tenant.id, (c) =>
      c.query(
        `INSERT INTO mantenimiento_config (tenant_id, retencion_anios) VALUES ($1, $2)
         ON CONFLICT (tenant_id) DO UPDATE SET retencion_anios = $2`,
        [e.tenant.id, anios]
      )
    );
  const crearIperc = (ag: Agente) =>
    ag.post(IPERC).send({
      area_frente: "Cantera",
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

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    admin = await preparar(a);
    adminB = await preparar(b);
    const plantilla = await admin
      .post(`${CK}/plantillas`)
      .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Frenos", critica: false }] });
    expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
    plantillaId = Number(plantilla.body.id);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(a.tenant.id);
    await borrarTenantDePrueba(b.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("el plazo por defecto es de 20 años y el administrador lo cambia entre 5 y 50", async () => {
    expect((await admin.get(CONFIG)).body.retencion_anios).toBe(20);
    expect((await admin.put(CONFIG).send({ retencion_anios: 10 })).status).toBe(200);
    expect((await admin.get(CONFIG)).body.retencion_anios).toBe(10);
    for (const malo of [0, 4, 51, 7.5, "20"]) {
      expect((await admin.put(CONFIG).send({ retencion_anios: malo })).status, String(malo)).toBe(
        400
      );
    }
    expect((await admin.put(CONFIG).send({ retencion_anios: 20 })).status).toBe(200);
  });

  it("nadie elimina un checklist antes del plazo, ni el administrador", async () => {
    const id = await llenar();
    const r = await admin.delete(`${CK}/${id}`);
    expect(r.status).toBe(409);
    expect(r.body.message).toContain("20 años");
    const fila = (await admin.get(`${CK}/${id}`)).body;
    expect(fila.vencido).toBe(false);
  });

  it("cumplido el plazo el checklist pasa a vencido y el administrador puede eliminarlo", async () => {
    const id = await llenar();
    await plazo(a, 0);
    try {
      expect((await admin.get(`${CK}/${id}`)).body.vencido).toBe(true);
      const lista = (await admin.get(`${CK}?pageSize=100`)).body.data as {
        id: number;
        vencido: boolean;
      }[];
      expect(lista.find((f) => f.id === id)?.vencido).toBe(true);
      expect((await admin.delete(`${CK}/${id}`)).status).toBe(200);
      expect((await admin.get(`${CK}/${id}`)).status).toBe(404);
    } finally {
      await plazo(a, 20);
    }
  });

  it("eliminar uno que no existe sigue dando 404", async () => {
    expect((await admin.delete(`${CK}/987654321`)).status).toBe(404);
  });

  it("el IPERC en borrador se descarta; el aprobado no se elimina hasta vencer", async () => {
    const borrador = await crearIperc(admin);
    expect(borrador.status, JSON.stringify(borrador.body)).toBe(201);
    expect((await admin.delete(`${IPERC}/${borrador.body.id}`)).status).toBe(200);

    const aprobado = await crearIperc(admin);
    expect(aprobado.status).toBe(201);
    const ap = await admin
      .patch(`${IPERC}/${aprobado.body.id}/estado`)
      .send({ estado: "aprobado" });
    expect(ap.status, JSON.stringify(ap.body)).toBe(200);

    const r = await admin.delete(`${IPERC}/${aprobado.body.id}`);
    expect(r.status).toBe(409);
    expect(r.body.message).toContain("20 años");
    expect((await admin.get(`${IPERC}/${aprobado.body.id}`)).body.vencido).toBe(false);

    await plazo(a, 0);
    try {
      expect((await admin.get(`${IPERC}/${aprobado.body.id}`)).body.vencido).toBe(true);
      expect((await admin.delete(`${IPERC}/${aprobado.body.id}`)).status).toBe(200);
    } finally {
      await plazo(a, 20);
    }
  });

  it("el plazo es por empresa: el de una no afecta a la otra", async () => {
    await plazo(a, 0);
    try {
      const idB = await (async () => {
        const plantilla = await adminB
          .post(`${CK}/plantillas`)
          .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Frenos", critica: false }] });
        const r = await adminB.post(CK).send({
          plantilla_id: Number(plantilla.body.id),
          activo_texto: idUnico("Unidad"),
          items: [{ descripcion: "Frenos", estado: "bien" }],
        });
        return Number(r.body.id);
      })();
      expect((await adminB.delete(`${CK}/${idB}`)).status).toBe(409);
    } finally {
      await plazo(a, 20);
    }
  });
});
