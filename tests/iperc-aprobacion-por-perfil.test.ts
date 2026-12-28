/** tests/iperc-aprobacion-por-perfil.test.ts
 *
 * Quién aprueba el IPERC (#728): el administrador (cualquiera), el líder (solo el de su alcance y nunca el suyo) y el
 * supervisor SSOMA (cualquiera, nunca el suyo). El líder ve solo el IPERC de su alcance; el resto de perfiles no aprueba.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const IPERC = "/api/erp/iperc";

type Agente = ReturnType<typeof request.agent>;

describe("aprobación del IPERC por perfil", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let lider: Agente;
  let lider2: Agente;
  let ssoma: Agente;
  let conductor: Agente;
  let liderId: string;
  let ssomaId: string;
  let unidadDeLider: number;
  let unidadAjena: number;

  const alta = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const r = await admin.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: r.body.id as string, usuario: login.body.usuario ?? login.body };
  };

  const crearIperc = async (equipoId: number, area = "Frente 1") => {
    const r = await admin.post(IPERC).send({
      area_frente: area,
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

  const redactadoPor = (ipercId: number, usuarioId: string) =>
    withTenant(tenantId, (cl) =>
      cl.query("UPDATE ipercs SET usuario_id = $1 WHERE tenant_id = $2 AND id = $3", [
        usuarioId,
        tenantId,
        ipercId,
      ])
    );

  const estado = (ag: Agente, id: number, nuevo = "aprobado") =>
    ag
      .patch(`${IPERC}/${id}/estado`)
      .send({ estado: nuevo, motivo: nuevo === "rechazado" ? "Falta un control" : undefined });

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

    const l1 = await alta("leader_mina", "Líder Uno");
    const l2 = await alta("leader_mina2", "Líder Dos");
    const s = await alta("supervisor_ssoma", "Ing. SSOMA");
    const c = await alta("conductor_mina", "Conductor Uno");
    lider = l1.ag;
    lider2 = l2.ag;
    ssoma = s.ag;
    conductor = c.ag;
    liderId = l1.id;
    ssomaId = s.id;
    expect(l1.usuario.modulosPermitidos).toContain("iperc");
    // El líder llena el suyo en el celular (#771): IPERC pasó de «consultas» a «operar». Aprobar el de su gente lo
    // decide `iperc.aprobacion.ts`, no el nivel.
    expect(l1.usuario.modulosConsulta).not.toContain("iperc");

    await withTenant(tenantId, async (cl) => {
      unidadDeLider = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'IPR-101','Volquete') RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
      unidadAjena = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'IPR-202','Volquete') RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
    });
    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${liderId}/alcance`)
      .send({ reglas: [{ tipo: "unidad", id: unidadDeLider }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("el líder ve el IPERC de su alcance y no el de las demás unidades", async () => {
    const suyo = await crearIperc(unidadDeLider);
    const ajeno = await crearIperc(unidadAjena);
    const lista = await lider.get(IPERC);
    expect(lista.status).toBe(200);
    const ids = lista.body.data.map((i: { id: number }) => i.id);
    expect(ids).toContain(suyo);
    expect(ids).not.toContain(ajeno);
    expect((await lider.get(`${IPERC}/${suyo}`)).status).toBe(200);
    expect((await lider.get(`${IPERC}/${ajeno}`)).status).toBe(404);
    // El segundo líder no tiene alcance configurado: no ve ninguno.
    expect((await lider2.get(IPERC)).body.data).toEqual([]);
    // El administrador y SSOMA ven todos.
    for (const ag of [admin, ssoma]) {
      const todos = (await ag.get(IPERC)).body.data.map((i: { id: number }) => i.id);
      expect(todos).toEqual(expect.arrayContaining([suyo, ajeno]));
    }
  });

  it("el líder aprueba o rechaza el de su alcance; el de otra unidad le da 404", async () => {
    const suyo = await crearIperc(unidadDeLider);
    const otro = await crearIperc(unidadDeLider);
    const ajeno = await crearIperc(unidadAjena);
    expect((await estado(lider, suyo)).status).toBe(200);
    const rechazo = await estado(lider, otro, "rechazado");
    expect(rechazo.status, JSON.stringify(rechazo.body)).toBe(200);
    expect(rechazo.body.estado).toBe("rechazado");
    expect((await estado(lider, ajeno)).status).toBe(404);
    // Y el segundo líder, sin alcance, tampoco.
    expect((await estado(lider2, ajeno)).status).toBe(404);
  });

  it("nadie aprueba el que redactó él mismo: ni el líder ni SSOMA", async () => {
    const delLider = await crearIperc(unidadDeLider);
    await redactadoPor(delLider, liderId);
    const propio = await estado(lider, delLider);
    expect(propio.status).toBe(403);
    expect(propio.body.message).toMatch(/redactaste/);

    const delSsoma = await crearIperc(unidadAjena);
    await redactadoPor(delSsoma, ssomaId);
    expect((await estado(ssoma, delSsoma)).status).toBe(403);
  });

  it("SSOMA aprueba el del líder y también el de cualquier otra unidad; el administrador cualquiera", async () => {
    const delLider = await crearIperc(unidadDeLider);
    await redactadoPor(delLider, liderId);
    expect((await estado(ssoma, delLider)).status).toBe(200);
    const ajeno = await crearIperc(unidadAjena);
    expect((await estado(ssoma, ajeno, "rechazado")).status).toBe(200);
    const otro = await crearIperc(unidadAjena);
    expect((await estado(admin, otro)).status).toBe(200);
  });

  it("un IPERC ya procesado da 409", async () => {
    const id = await crearIperc(unidadDeLider);
    expect((await estado(lider, id)).status).toBe(200);
    expect((await estado(ssoma, id)).status).toBe(409);
  });

  it("los demás perfiles no aprueban", async () => {
    const id = await crearIperc(unidadDeLider);
    expect((await estado(conductor, id)).status).toBe(403);
  });

  it("líder y SSOMA no arman un IPERC a mano ni borran; el líder tampoco toca líneas base", async () => {
    const id = await crearIperc(unidadDeLider);
    const aMano = {
      area_frente: "X",
      items: [
        {
          etapa_actividad: "a",
          peligro: "b",
          riesgo: "c",
          prob_inicial: "A",
          sev_inicial: 1,
          prob_residual: "C",
          sev_residual: 2,
          medidas_control: "d",
        },
      ],
    };
    // El líder llena el suyo desde el celular (origen «celular», #771); armar uno a mano sigue siendo de la oficina.
    expect((await lider.post(IPERC).send(aMano)).status).toBe(403);
    expect((await ssoma.post(IPERC).send(aMano)).status).toBe(403);
    for (const ag of [lider, ssoma]) {
      expect((await ag.delete(`${IPERC}/${id}`)).status).toBe(403);
    }
    expect(
      (await lider.patch(`${IPERC}/lineas-base/1/estado`).send({ estado: "aprobado" })).status
    ).toBe(403);
  });
});
