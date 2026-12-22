/** tests/mantenimiento-traspasos.test.ts
 *
 * «Unidades y líderes» (#740): a qué líder está a cargo cada unidad y cómo se pasa de uno a otro.
 *  · Una unidad tiene UN líder a la vez: asignarla a uno quita las reglas de unidad de los demás.
 *  · Se pasa una unidad, varias o todo el equipo, con un motivo libre; cada cambio queda en el historial.
 *  · Un traspaso que no cambia nada no deja registro. Solo el administrador; otra empresa no ve ni toca nada.
 *  · Lo que el líder ve («solo lo suyo») sigue las reglas de siempre: al pasarle una unidad, la ve.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const MANT = "/api/erp/mantenimiento/lideres";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;

describe("Unidades y líderes: traspasos", () => {
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;
  let operador: Agente;
  let lider1: Agente;
  let id1: string;
  let id2: string;
  let u1: number;
  let u2: number;
  let u3: number;

  const habilitar = async (e: Empresa) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["mantenimiento", "checklists", "ordenes_trabajo"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const entrarAdmin = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  const persona = async (ag: Agente, e: Empresa, rol: string, nombre: string) => {
    const dni = dniUnico();
    const alta = await ag.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const sesion = request.agent(app);
    const login = await sesion
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { id: alta.body.id as string, sesion };
  };
  const unidad = async (placa: string) =>
    (
      await withTenant(a.tenant.id, (cl) =>
        cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,$2,'Volquete') RETURNING id::int AS id`,
          [a.tenant.id, placa]
        )
      )
    ).rows[0].id;
  const reparto = async () =>
    (await admin.get(`${MANT}/unidades`)).body as {
      lideres: { id: string; nombre: string; unidades: number }[];
      unidades: { id: number; lider_id: string | null }[];
      motivos: string[];
    };
  const liderDe = async (id: number) =>
    (await reparto()).unidades.find((x) => x.id === id)!.lider_id;
  const pasar = (ag: Agente, unidades: number[], a_leader_id: string | null, motivo = "Descanso") =>
    ag.post(`${MANT}/traspasos`).send({ unidades, a_leader_id, motivo });

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    await habilitar(a);
    await habilitar(b);
    admin = await entrarAdmin(a);
    adminB = await entrarAdmin(b);
    const l1 = await persona(admin, a, "leader_mina", "Líder Uno");
    const l2 = await persona(admin, a, "leader_mina2", "Líder Dos");
    id1 = l1.id;
    id2 = l2.id;
    lider1 = l1.sesion;
    operador = (await persona(admin, a, "operador", "Operador")).sesion;
    u1 = await unidad("TRS-101");
    u2 = await unidad("TRS-102");
    u3 = await unidad("TRS-103");
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(a.tenant.id);
    await borrarTenantDePrueba(b.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("lista las unidades y los líderes; al inicio ninguna tiene líder", async () => {
    const r = await reparto();
    expect(r.lideres.map((l) => l.nombre)).toEqual(["Líder Dos", "Líder Uno"]);
    for (const id of [u1, u2, u3]) expect(r.unidades.find((x) => x.id === id)!.lider_id).toBeNull();
  });

  it("asigna unidades a un líder y una unidad no queda con dos a la vez", async () => {
    const r = await pasar(admin, [u1, u2], id1, "Cambio de turno");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.movidas.sort()).toEqual([u1, u2].sort());
    expect(await liderDe(u1)).toBe(id1);

    // Pasa una de ellas al otro líder: la regla del primero se quita.
    expect((await pasar(admin, [u2], id2, "Vacaciones")).status).toBe(200);
    expect(await liderDe(u2)).toBe(id2);
    const lideres = (await reparto()).lideres;
    expect(lideres.find((l) => l.id === id1)!.unidades).toBe(1);
    expect(lideres.find((l) => l.id === id2)!.unidades).toBe(1);
    // El alcance que lee el líder también cambió.
    const alcance1 = (await admin.get(`${MANT}/${id1}/alcance`)).body.reglas as {
      tipo: string;
      id: number;
    }[];
    expect(alcance1.filter((x) => x.tipo === "unidad").map((x) => x.id)).toEqual([u1]);
  });

  it("repetir el mismo traspaso no cambia nada ni deja registro", async () => {
    const antes = (await admin.get(`${MANT}/traspasos?limite=200`)).body.length;
    const r = await pasar(admin, [u1], id1, "Otra vez");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ movidas: [], sinCambio: [u1], sinRegreso: [] });
    expect((await admin.get(`${MANT}/traspasos?limite=200`)).body.length).toBe(antes);
  });

  it("pasa todo el equipo de un líder a otro", async () => {
    await pasar(admin, [u3], id1, "Rotación de personal");
    const r = await admin
      .post(`${MANT}/traspasos/equipo`)
      .send({ de_leader_id: id1, a_leader_id: id2, motivo: "Descanso del líder" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.movidas.sort()).toEqual([u1, u3].sort());
    for (const id of [u1, u2, u3]) expect(await liderDe(id)).toBe(id2);
    // Ya no tiene nada a cargo: otra vez es 409. Y un líder no se pasa a sí mismo.
    expect(
      (
        await admin
          .post(`${MANT}/traspasos/equipo`)
          .send({ de_leader_id: id1, a_leader_id: id2, motivo: "x" })
      ).status
    ).toBe(409);
    expect(
      (
        await admin
          .post(`${MANT}/traspasos/equipo`)
          .send({ de_leader_id: id2, a_leader_id: id2, motivo: "x" })
      ).status
    ).toBe(400);
  });

  it("deja unidades sin líder", async () => {
    expect((await pasar(admin, [u3], null, "Unidad parada")).status).toBe(200);
    expect(await liderDe(u3)).toBeNull();
  });

  it("guarda el historial con motivo, quién y de quién a quién, y sugiere los motivos usados", async () => {
    const h = (await admin.get(`${MANT}/traspasos?equipo_id=${u3}`)).body as {
      placa_codigo: string;
      de_nombre: string | null;
      a_nombre: string | null;
      motivo: string;
      cambiado_por_nombre: string | null;
    }[];
    expect(h.length).toBeGreaterThanOrEqual(3);
    expect(h[0]).toMatchObject({
      placa_codigo: "TRS-103",
      de_nombre: "Líder Dos",
      a_nombre: null,
      motivo: "Unidad parada",
    });
    expect(h.every((x) => x.cambiado_por_nombre)).toBe(true);
    expect((await reparto()).motivos).toEqual(
      expect.arrayContaining(["Descanso del líder", "Vacaciones"])
    );
  });

  it("valida: motivo obligatorio, líder y unidades de la empresa", async () => {
    expect((await pasar(admin, [u1], id1, " ")).status).toBe(400);
    expect((await pasar(admin, [], id1)).status).toBe(400);
    expect((await pasar(admin, [999999999], id1)).status).toBe(404);
    // Un usuario que no es líder no puede recibir unidades.
    const noLider = (await admin.get("/api/erp/usuarios")).body.data.find(
      (u: { rol: string }) => u.rol === "operador"
    ).id;
    expect((await pasar(admin, [u1], noLider)).status).toBe(404);
  });

  it("solo el administrador; otra empresa no ve ni toca nada", async () => {
    expect((await operador.get(`${MANT}/unidades`)).status).toBe(403);
    expect((await pasar(operador, [u1], id1)).status).toBe(403);
    expect((await lider1.get(`${MANT}/traspasos`)).status).toBe(403);
    // La otra empresa: no ve nuestras unidades y no puede usar nuestros líderes ni unidades.
    expect((await adminB.get(`${MANT}/unidades`)).body.unidades).toEqual([]);
    expect((await pasar(adminB, [u1], id1)).status).toBe(404);
    expect((await adminB.get(`${MANT}/traspasos`)).body).toEqual([]);
  });

  it("al pasarle una unidad, entra en el alcance que lee el líder (las reglas de siempre)", async () => {
    const l = await persona(admin, a, "leader_mina", "Líder Tres");
    const ajena = await unidad("TRS-201");
    // Sin la unidad, la regla de alcance del líder no la incluye; con ella, sí.
    expect(
      (await admin.get(`${MANT}/${l.id}/alcance/resuelto`)).body.equipos as number[]
    ).not.toContain(ajena);
    await pasar(admin, [ajena], l.id, "Alta nueva");
    expect(
      (await admin.get(`${MANT}/${l.id}/alcance/resuelto`)).body.equipos as number[]
    ).toContain(ajena);
  });
});
