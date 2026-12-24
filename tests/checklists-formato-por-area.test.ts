/** tests/checklists-formato-por-area.test.ts
 *
 * El formato del checklist según el área de la unidad (#770):
 *  · Un formato se liga a un área de Mantenimiento (o se deja sin área); solo admin y operador, y solo con un área de su empresa.
 *  · `GET /checklists/areas` da las áreas y el área de cada unidad; sin Mantenimiento viene vacío.
 *  · La lista de formatos trae su `area_id`.
 *  · Si la unidad no tiene área y quien llena eligió una a mano, el checklist deja un aviso para oficina.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const C = "/api/erp/checklists";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;

describe("Checklist: formato por área", () => {
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let conductor: Agente;
  let areaMina: number;
  let areaTaller: number;
  let areaDeB: number;
  let conArea: number;
  let sinArea: number;
  let formatoMina: number;

  const habilitar = async (e: Empresa, modulos: string[]) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: modulos.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const entrar = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    await habilitar(a, ["checklists", "mantenimiento"]);
    await habilitar(b, ["checklists"]);
    admin = await entrar(a);

    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "Conductor Área", dni, password: PASSWORD, rol: "conductor_mina" });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    conductor = request.agent(app);
    const login = await conductor
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status).toBe(200);

    await withTenant(a.tenant.id, async (cl) => {
      const ins = async (nombre: string) =>
        Number(
          (
            await cl.query(
              `INSERT INTO mantenimiento_areas (tenant_id, nombre) VALUES ($1,$2) RETURNING id`,
              [a.tenant.id, nombre]
            )
          ).rows[0].id
        );
      areaMina = await ins("Mina");
      areaTaller = await ins("Taller");
      conArea = (
        await cl.query(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'ARE-001','Volquete') RETURNING id::int AS id`,
          [a.tenant.id]
        )
      ).rows[0].id;
      sinArea = (
        await cl.query(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'ARE-002','Volquete') RETURNING id::int AS id`,
          [a.tenant.id]
        )
      ).rows[0].id;
      await cl.query(
        `INSERT INTO mantenimiento_equipo_datos (tenant_id, equipo_id, area_id) VALUES ($1,$2,$3)`,
        [a.tenant.id, conArea, areaMina]
      );
    });
    await withTenant(b.tenant.id, async (cl) => {
      areaDeB = Number(
        (
          await cl.query(
            `INSERT INTO mantenimiento_areas (tenant_id, nombre) VALUES ($1,'Ajena') RETURNING id`,
            [b.tenant.id]
          )
        ).rows[0].id
      );
    });
    const pl = await admin
      .post(`${C}/plantillas`)
      .send({ nombre: "Pre-uso mina", items: [{ descripcion: "Frenos" }] });
    expect(pl.status, JSON.stringify(pl.body)).toBe(201);
    formatoMina = pl.body.id;
  }, 180_000);

  afterAll(async () => {
    await borrarTenantDePrueba(a.tenant.id);
    await borrarTenantDePrueba(b.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("liga un formato a un área y la lista lo trae; null lo deja sin área", async () => {
    const r = await admin.patch(`${C}/plantillas/${formatoMina}/area`).send({ area_id: areaMina });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const lista = await conductor.get(`${C}/plantillas?pageSize=50`);
    const f = lista.body.data.find((p: { id: number }) => p.id === formatoMina);
    expect(f.area_id).toBe(areaMina);
    const detalle = await conductor.get(`${C}/plantillas/${formatoMina}`);
    expect(detalle.body.area_id).toBe(areaMina);

    const cambia = await admin
      .patch(`${C}/plantillas/${formatoMina}/area`)
      .send({ area_id: areaTaller });
    expect(cambia.status).toBe(200);
    const quita = await admin.patch(`${C}/plantillas/${formatoMina}/area`).send({ area_id: null });
    expect(quita.status).toBe(200);
    const otra = await admin.get(`${C}/plantillas/${formatoMina}`);
    expect(otra.body.area_id).toBeNull();
    await admin.patch(`${C}/plantillas/${formatoMina}/area`).send({ area_id: areaMina });
  });

  it("rechaza un área de otra empresa, un formato que no existe y a quien no edita formatos", async () => {
    const ajena = await admin
      .patch(`${C}/plantillas/${formatoMina}/area`)
      .send({ area_id: areaDeB });
    expect(ajena.status).toBe(400);
    const noExiste = await admin.patch(`${C}/plantillas/999999/area`).send({ area_id: areaMina });
    expect(noExiste.status).toBe(404);
    const conductorNo = await conductor
      .patch(`${C}/plantillas/${formatoMina}/area`)
      .send({ area_id: areaTaller });
    expect(conductorNo.status).toBe(403);
  });

  it("«areas» da las áreas y el área de cada unidad; sin Mantenimiento viene vacío", async () => {
    const r = await conductor.get(`${C}/areas`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.areas.map((x: { nombre: string }) => x.nombre)).toEqual(["Mina", "Taller"]);
    expect(r.body.unidades).toEqual([{ equipo_id: conArea, area_id: areaMina }]);

    const adminB = await entrar(b);
    const vacio = await adminB.get(`${C}/areas`);
    expect(vacio.status).toBe(200);
    expect(vacio.body).toEqual({ areas: [], unidades: [] });
  });

  it("si la unidad no tiene área y se eligió una a mano, queda un aviso para oficina", async () => {
    const llenar = (extra: object) =>
      conductor.post(C).send({
        plantilla_id: formatoMina,
        items: [{ descripcion: "Frenos", estado: "bien" }],
        ...extra,
      });
    const manual = await llenar({ equipo_id: sinArea, area_id: areaMina });
    expect(manual.status, JSON.stringify(manual.body)).toBe(201);
    expect(manual.body.aviso_registro).toContain("ARE-002");
    expect(manual.body.aviso_registro).toContain("«Mina»");

    // Con la unidad que ya tiene área no hay nada que avisar, aunque el celular mande el área.
    const propia = await llenar({ equipo_id: conArea, area_id: areaMina });
    expect(propia.status).toBe(201);
    expect(propia.body.aviso_registro ?? null).toBeNull();
  });
});
