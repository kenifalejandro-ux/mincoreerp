/** tests/solo-lo-suyo.test.ts
 *
 * «Solo lo suyo» (F2b-2a): qué checklists y órdenes de trabajo ve cada perfil del flujo de mina.
 *   · conductor_mina → lo que él hizo o le tocó.
 *   · leader_mina    → lo suyo, lo de su gente y lo de sus unidades (alcance configurado por el administrador).
 *   · admin / operador → todo (sin restricción).
 *
 * Los perfiles de mina todavía no tienen módulos (se los abren las entregas siguientes), así que se prueba la
 * regla directamente sobre los servicios, con el mismo `visibilidadDe` que usarán los controladores.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { ChecklistsService } from "../src/modules/checklists/checklists.service";
import { exigirOrdenVisible } from "../src/modules/ordenes_trabajo/ordenes_trabajo.consulta";
import { OrdenesTrabajoService } from "../src/modules/ordenes_trabajo/ordenes_trabajo.service";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { visibilidadDe } from "../src/server/services/soloLoSuyo.service";
import { MODULOS } from "../src/modules/registry";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const VECINOS = { conUnidades: true, conAreas: false, conIperc: false };

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;

describe("Solo lo suyo: lecturas de Checklists y Órdenes de trabajo", () => {
  const empresas: Empresa[] = [];
  let a: Empresa;
  let lider: string;
  let c1: string;
  let c2: string;
  let c3: string;
  let adminId: string;
  let e1: number;
  let e2: number;
  let e3: number;
  const checklist: Record<string, number> = {};
  const orden: Record<string, number> = {};

  const alta = async (ag: ReturnType<typeof request.agent>, rol: string, nombre: string) => {
    const r = await ag
      .post("/api/erp/usuarios")
      .send({ nombre, dni: dniUnico(), password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as string;
  };

  const ver = <T>(usuario: { id: string; rol: string }, fn: (c: never, v: never) => Promise<T>) =>
    withTenant(a.tenant.id, async (client) => {
      const v = await visibilidadDe(client, a.tenant.id, usuario);
      return fn(client as never, v as never);
    });

  const idsChecklists = (usuario: { id: string; rol: string }) =>
    ver(usuario, async (client, v) => {
      const filas = (await ChecklistsService.getAll(
        client,
        a.tenant.id,
        { pageSize: 50, cursor: null } as never,
        true,
        {},
        v
      )) as { id: number }[];
      return filas.map((f) => f.id).sort((x, y) => x - y);
    });

  const idsOrdenes = (usuario: { id: string; rol: string }) =>
    ver(usuario, async (client, v) => {
      const filas = (await OrdenesTrabajoService.getAll(
        client,
        a.tenant.id,
        { pageSize: 50, offset: 0 } as never,
        {},
        VECINOS,
        v
      )) as { id: number }[];
      return filas.map((f) => f.id).sort((x, y) => x - y);
    });

  const ordenados = (...ids: number[]) => [...ids].sort((x, y) => x - y);

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    empresas.push(a);
    const r = await request(app)
      .put(`/api/platform/tenants/${a.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "mantenimiento" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    const admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, email: a.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    adminId = login.body.usuario?.id ?? login.body.user?.id;

    lider = await alta(admin, "leader_mina", "Líder Uno");
    c1 = await alta(admin, "conductor_mina", "Conductor Uno");
    c2 = await alta(admin, "conductor_mina", "Conductor Dos");
    c3 = await alta(admin, "conductor_mina", "Conductor Tres");

    await withTenant(a.tenant.id, async (cl) => {
      const equipo = async (placa: string) =>
        (
          await cl.query<{ id: number }>(
            `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,$2,'Volquete') RETURNING id::int AS id`,
            [a.tenant.id, placa]
          )
        ).rows[0].id;
      e1 = await equipo("MIN-001");
      e2 = await equipo("MIN-002");
      e3 = await equipo("MIN-003");
      const plantilla = (
        await cl.query<{ id: number }>(
          `INSERT INTO checklist_plantillas (tenant_id, nombre) VALUES ($1,'Pre-uso') RETURNING id`,
          [a.tenant.id]
        )
      ).rows[0].id;
      const lleno = async (clave: string, usuario: string, equipoId: number) => {
        checklist[clave] = (
          await cl.query<{ id: number }>(
            `INSERT INTO checklists (tenant_id, equipo_id, plantilla_id, usuario_id) VALUES ($1,$2,$3,$4) RETURNING id`,
            [a.tenant.id, equipoId, plantilla, usuario]
          )
        ).rows[0].id;
      };
      await lleno("c1", c1, e1);
      await lleno("c2", c2, e1);
      await lleno("c2enE2", c2, e2);
      await lleno("lider", lider, e1);
      await lleno("c3", c3, e3);
      const ot = async (
        clave: string,
        creadoPor: string,
        equipoId: number,
        asignado: string | null = null
      ) => {
        orden[clave] = (
          await cl.query<{ id: number }>(
            `INSERT INTO ordenes_trabajo (tenant_id, equipo_id, titulo, creado_por, asignado_a)
             VALUES ($1,$2,$3,$4,$5) RETURNING id`,
            [a.tenant.id, equipoId, `OT ${clave}`, creadoPor, asignado]
          )
        ).rows[0].id;
      };
      await ot("de-c1", c1, e1);
      await ot("de-c2-para-c1", c2, e1, c1);
      await ot("de-c2-en-e2", c2, e2);
      await ot("de-c3", c3, e3);
    });

    // El líder lidera a c1 (persona) y la unidad e2.
    const guardar = await admin.put(`/api/erp/mantenimiento/lideres/${lider}/alcance`).send({
      reglas: [
        { tipo: "persona", id: c1 },
        { tipo: "unidad", id: e2 },
      ],
    });
    expect(guardar.status, JSON.stringify(guardar.body)).toBe(200);
  }, 120_000);

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  }, 60_000);

  describe("quién ve qué", () => {
    it("admin y operador no tienen restricción", async () => {
      expect(await ver({ id: adminId, rol: "admin" }, async (_c, v) => v)).toBeNull();
      expect(await ver({ id: adminId, rol: "operador" }, async (_c, v) => v)).toBeNull();
    });

    it("el conductor solo ve sus checklists", async () => {
      expect(await idsChecklists({ id: c1, rol: "conductor_mina" })).toEqual([checklist.c1]);
      expect(await idsChecklists({ id: c2, rol: "conductor_mina" })).toEqual(
        ordenados(checklist.c2, checklist.c2enE2)
      );
    });

    it("el líder ve los suyos, los de su gente y los de sus unidades; no los de otros", async () => {
      expect(await idsChecklists({ id: lider, rol: "leader_mina" })).toEqual(
        ordenados(checklist.c1, checklist.lider, checklist.c2enE2)
      );
    });

    it("quien no tiene restricción ve todo", async () => {
      expect(await idsChecklists({ id: adminId, rol: "admin" })).toHaveLength(5);
    });

    it("el conductor ve las órdenes que abrió o que le asignaron", async () => {
      expect(await idsOrdenes({ id: c1, rol: "conductor_mina" })).toEqual(
        ordenados(orden["de-c1"], orden["de-c2-para-c1"])
      );
      expect(await idsOrdenes({ id: c3, rol: "conductor_mina" })).toEqual([orden["de-c3"]]);
    });

    it("el líder ve las órdenes de su gente y de sus unidades", async () => {
      expect(await idsOrdenes({ id: lider, rol: "leader_mina" })).toEqual(
        ordenados(orden["de-c1"], orden["de-c2-para-c1"], orden["de-c2-en-e2"])
      );
      expect(await idsOrdenes({ id: adminId, rol: "admin" })).toHaveLength(4);
    });
  });

  describe("un registro de otro no se puede abrir por su id", () => {
    it("checklist: 404 para el conductor, abierto para el líder que lo alcanza", async () => {
      const abrir = (u: { id: string; rol: string }, id: number) =>
        ver(u, (client, v) => ChecklistsService.getById(client, a.tenant.id, id, true, v));
      expect(await abrir({ id: c1, rol: "conductor_mina" }, checklist.c2)).toBeNull();
      expect(await abrir({ id: c1, rol: "conductor_mina" }, checklist.c1)).not.toBeNull();
      expect(await abrir({ id: lider, rol: "leader_mina" }, checklist.c2enE2)).not.toBeNull();
      expect(await abrir({ id: lider, rol: "leader_mina" }, checklist.c3)).toBeNull();
    });

    it("orden: lo mismo", async () => {
      const abrir = (u: { id: string; rol: string }, id: number) =>
        ver(u, (client, v) => OrdenesTrabajoService.getById(client, a.tenant.id, id, true, v));
      expect(await abrir({ id: c1, rol: "conductor_mina" }, orden["de-c3"])).toBeNull();
      expect(await abrir({ id: c1, rol: "conductor_mina" }, orden["de-c2-para-c1"])).not.toBeNull();
      expect(await abrir({ id: lider, rol: "leader_mina" }, orden["de-c3"])).toBeNull();
      expect(await abrir({ id: adminId, rol: "admin" }, orden["de-c3"])).not.toBeNull();
    });
  });

  describe("lo que cuelga de una orden (repuestos y horas)", () => {
    it("una orden que no es visible da 404; una visible o sin restricción pasa", async () => {
      const exigir = (u: { id: string; rol: string }, id: number) =>
        ver(u, (client, v) => exigirOrdenVisible(client, a.tenant.id, id, v));
      await expect(exigir({ id: c1, rol: "conductor_mina" }, orden["de-c3"])).rejects.toMatchObject(
        {
          statusCode: 404,
        }
      );
      await expect(
        exigir({ id: c1, rol: "conductor_mina" }, orden["de-c1"])
      ).resolves.toBeUndefined();
      await expect(exigir({ id: adminId, rol: "admin" }, orden["de-c3"])).resolves.toBeUndefined();
    });
  });

  describe("las cifras también son solo lo suyo", () => {
    it("el resumen de órdenes y los checklists de hoy cuentan solo lo visible", async () => {
      const resumen = (u: { id: string; rol: string }) =>
        ver(u, (client, v) => OrdenesTrabajoService.resumen(client, a.tenant.id, v)) as Promise<{
          abiertas: number;
        }>;
      expect((await resumen({ id: c3, rol: "conductor_mina" })).abiertas).toBe(1);
      expect((await resumen({ id: lider, rol: "leader_mina" })).abiertas).toBe(3);
      expect((await resumen({ id: adminId, rol: "admin" })).abiertas).toBe(4);
      const hoy = (u: { id: string; rol: string }) =>
        ver(u, (client, v) => ChecklistsService.deHoy(client, a.tenant.id, v)) as Promise<{
          total: number;
        }>;
      expect((await hoy({ id: c1, rol: "conductor_mina" })).total).toBe(1);
      expect((await hoy({ id: lider, rol: "leader_mina" })).total).toBe(3);
      expect((await hoy({ id: adminId, rol: "admin" })).total).toBe(5);
    });
  });

  describe("el líder sin reglas ve solo lo suyo", () => {
    it("no alcanza a nadie más", async () => {
      const admin = request.agent(app);
      await admin
        .post("/api/auth/login")
        .send({ tenantSlug: a.tenant.slug, email: a.usuario.email, password: PASSWORD });
      const otro = await alta(admin, "leader_mina", "Líder Sin Reglas");
      expect(await idsChecklists({ id: otro, rol: "leader_mina" })).toEqual([]);
      expect(await idsOrdenes({ id: otro, rol: "leader_mina" })).toEqual([]);
    });

    it("el segundo líder (leader_mina2) se comporta igual: sin reglas, solo lo suyo", async () => {
      const admin = request.agent(app);
      await admin
        .post("/api/auth/login")
        .send({ tenantSlug: a.tenant.slug, email: a.usuario.email, password: PASSWORD });
      const otro = await alta(admin, "leader_mina2", "Líder 2 Sin Reglas");
      expect(await idsChecklists({ id: otro, rol: "leader_mina2" })).toEqual([]);
      expect(await idsOrdenes({ id: otro, rol: "leader_mina2" })).toEqual([]);
    });
  });
});
