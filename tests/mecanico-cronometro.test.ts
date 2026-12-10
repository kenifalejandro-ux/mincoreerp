/** tests/mecanico-cronometro.test.ts
 *
 * «En espera» y el cronómetro (0221): empezar cuenta, pausar guarda las horas y pide motivo, reanudar vuelve a
 * contar, completar guarda lo último. Una persona cuenta en una sola orden a la vez; reasignar guarda lo contado.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";

type Agente = ReturnType<typeof request.agent>;

describe("Cronómetro y espera del mecánico", () => {
  let tenantId: string;
  const admin = request.agent(app);
  let ana: Agente;
  let anaId: string;
  let betoId: string;

  const nueva = async (titulo: string, asignado = anaId) => {
    const r = await admin.post(OT).send({ activo_texto: "Horno 4", titulo, asignado_a: asignado });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const leer = async (id: number) => (await admin.get(`${OT}/${id}`)).body;
  const horas = async (id: number) =>
    (await admin.get(`${OT}/${id}/costos`)).body.horas as {
      horas: number;
      nota: string | null;
    }[];
  const estado = (ag: Agente, id: number, e: string) =>
    ag.patch(`${OT}/${id}/estado`).send({ estado: e });
  const pausar = (id: number, motivo = "Falta un repuesto") =>
    ana.patch(`${OT}/${id}/pausa`).send({ accion: "pausar", motivo });
  const reanudar = (id: number) => ana.patch(`${OT}/${id}/pausa`).send({ accion: "reanudar" });
  /** Como si el cronómetro llevara `minutos` contando. */
  const adelantar = (id: number, minutos: number) =>
    withTenant(tenantId, (c) =>
      c.query(
        `UPDATE ordenes_trabajo SET cronometro_desde = cronometro_desde - make_interval(mins => $3)
          WHERE tenant_id = $1 AND id = $2`,
        [tenantId, id, minutos]
      )
    );

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    const mods = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "ordenes_trabajo" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(mods.status).toBe(200);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    const alta = async (nombre: string) => {
      const dni = dniUnico();
      const r = await admin
        .post("/api/erp/usuarios")
        .send({ nombre, dni, password: PASSWORD, rol: "mecanico" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return { dni, id: r.body.id as string };
    };
    const a = await alta("Ana");
    anaId = a.id;
    betoId = (await alta("Beto")).id;
    ana = request.agent(app);
    const login = await ana
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, identificador: a.dni, password: PASSWORD });
    expect(login.status).toBe(200);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("empezar, pausar, reanudar y completar guarda las horas de cada tramo", async () => {
    const id = await nueva("Frenos");
    expect((await estado(ana, id, "en_progreso")).status).toBe(200);
    expect((await leer(id)).cronometro_desde).not.toBeNull();

    await adelantar(id, 90);
    expect((await pausar(id)).status).toBe(200);
    let orden = await leer(id);
    expect(orden).toMatchObject({
      estado: "en_progreso",
      espera_motivo: "Falta un repuesto",
      cronometro_desde: null,
    });
    expect(await horas(id)).toMatchObject([{ horas: 1.5, nota: "Cronómetro" }]);

    expect((await reanudar(id)).status).toBe(200);
    orden = await leer(id);
    expect(orden.espera_motivo).toBeNull();
    expect(orden.cronometro_desde).not.toBeNull();

    await adelantar(id, 30);
    expect((await estado(ana, id, "completada")).status).toBe(200);
    expect((await horas(id)).map((h) => h.horas)).toEqual([1.5, 0.5]);
    expect((await leer(id)).cronometro_desde).toBeNull();
  });

  it("la pausa pide motivo y no se pausa lo que no está en progreso", async () => {
    const id = await nueva("Luces");
    expect((await pausar(id)).status).toBe(409);
    await estado(ana, id, "en_progreso");
    expect((await pausar(id, " ")).status).toBe(400);
    expect((await reanudar(id)).status).toBe(409);
    await pausar(id);
    expect((await pausar(id)).status).toBe(409);
    // Completar desde la espera la limpia.
    expect((await estado(ana, id, "completada")).status).toBe(200);
    expect((await leer(id)).espera_motivo).toBeNull();
  });

  it("cuenta en una sola orden a la vez", async () => {
    const una = await nueva("Una");
    const otra = await nueva("Otra");
    await estado(ana, una, "en_progreso");
    const r = await estado(ana, otra, "en_progreso");
    expect(r.status).toBe(409);
    expect(r.body.message).toContain(`#${una}`);
    // No quedó a medias: la segunda sigue sin empezar.
    expect((await leer(otra)).estado).toBe("abierta");
    await pausar(una);
    expect((await estado(ana, otra, "en_progreso")).status).toBe(200);
    expect((await reanudar(una)).status).toBe(409);
    await estado(ana, otra, "completada");
    expect((await reanudar(una)).status).toBe(200);
    await estado(ana, una, "completada");
  });

  it("al reasignar, lo contado queda a nombre de quien lo trabajó; al cancelar se descarta", async () => {
    const id = await nueva("Reasignada");
    await estado(ana, id, "en_progreso");
    await adelantar(id, 60);
    expect((await admin.patch(`${OT}/${id}/asignado`).send({ asignado_a: betoId })).status).toBe(
      200
    );
    expect(await horas(id)).toMatchObject([{ horas: 1 }]);
    expect((await leer(id)).cronometro_desde).toBeNull();

    const cancelada = await nueva("Cancelada");
    await estado(ana, cancelada, "en_progreso");
    await adelantar(cancelada, 60);
    expect((await estado(admin, cancelada, "cancelada")).status).toBe(200);
    expect(await horas(cancelada)).toEqual([]);
  });

  it("no pausa la orden de otro", async () => {
    const id = await nueva("De Beto", betoId);
    await estado(admin, id, "en_progreso");
    expect((await pausar(id)).status).toBe(404);
  });
});
