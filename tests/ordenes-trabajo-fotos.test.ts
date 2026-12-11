/** tests/ordenes-trabajo-fotos.test.ts
 *
 * Fotos de una orden (F8): quién sube, ve y borra; solo imágenes reales; tope de 10; con la orden cerrada no se
 * cambian; borrar la orden se lleva sus archivos.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";
/** Un PNG de 1×1 de verdad. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;

describe("Fotos de la orden de trabajo", () => {
  const empresas: Empresa[] = [];
  let a: Empresa;
  const admin = request.agent(app);
  const otraEmpresa = request.agent(app);
  let ana: Agente;
  let beto: Agente;
  let jefe: Agente;
  let lectura: Agente;
  let anaId: string;

  const preparar = async (agente: Agente) => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "ordenes_trabajo" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    await agente
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    return e;
  };
  const persona = async (rol: string) => {
    const dni = dniUnico();
    const r = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: `P ${rol}`, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const agente = request.agent(app);
    const login = await agente
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status).toBe(200);
    return { agente, id: r.body.id as string };
  };
  const nueva = async () => {
    const r = await admin
      .post(OT)
      .send({ activo_texto: "Horno 4", titulo: "Frenos", asignado_a: anaId });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const subir = (ag: Agente, id: number, contenido = PNG, tipo = "image/png") =>
    ag.post(`${OT}/${id}/fotos`).attach("archivo", contenido, {
      filename: "falla.png",
      contentType: tipo,
    });
  const lista = async (ag: Agente, id: number) =>
    (await ag.get(`${OT}/${id}/fotos`)).body as {
      fotos: { id: number; puede_borrar: boolean }[];
    };
  const rutas = (id: number) =>
    withTenant(a.tenant.id, async (c) => {
      const r = await c.query<{ storage_key: string }>(
        "SELECT storage_key FROM orden_trabajo_fotos WHERE orden_trabajo_id = $1",
        [id]
      );
      return r.rows.map((f) => path.join(env.documentosDir, f.storage_key));
    });

  beforeAll(async () => {
    a = await preparar(admin);
    await preparar(otraEmpresa);
    const x = await persona("mecanico");
    ana = x.agente;
    anaId = x.id;
    beto = (await persona("mecanico")).agente;
    jefe = (await persona("jefe_mantenimiento")).agente;
    lectura = (await persona("lectura")).agente;
  }, 120_000);

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("el mecánico sube la foto de su orden y se descarga igual", async () => {
    const id = await nueva();
    const r = await subir(ana, id);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const foto = await jefe.get(`${OT}/${id}/fotos/${r.body.id}`);
    expect(foto.status).toBe(200);
    expect(foto.headers["content-type"]).toContain("image/png");
    expect(Buffer.compare(foto.body as Buffer, PNG)).toBe(0);
    expect((await lista(lectura, id)).fotos).toHaveLength(1);
  });

  it("otro mecánico y otra empresa no la ven ni suben; Lectura no sube", async () => {
    const id = await nueva();
    const foto = (await subir(ana, id)).body.id as number;
    for (const ag of [beto, otraEmpresa]) {
      expect((await ag.get(`${OT}/${id}/fotos`)).status).toBe(404);
      expect((await ag.get(`${OT}/${id}/fotos/${foto}`)).status).toBe(404);
      expect((await subir(ag, id)).status).toBe(404);
    }
    expect((await subir(lectura, id)).status).toBe(403);
  });

  it("solo imágenes de verdad", async () => {
    const id = await nueva();
    expect((await subir(ana, id, Buffer.from("MZ ejecutable"), "image/png")).status).toBe(400);
    expect((await subir(ana, id, Buffer.from("%PDF-1.4"), "application/pdf")).status).toBe(400);
    expect((await lista(admin, id)).fotos).toHaveLength(0);
  });

  it("borra quien la subió, el jefe o el administrador", async () => {
    const id = await nueva();
    const delAdmin = (await subir(admin, id)).body.id as number;
    const mia = (await subir(ana, id)).body.id as number;
    expect((await lista(ana, id)).fotos.map((f) => f.puede_borrar)).toEqual([false, true]);
    expect((await ana.delete(`${OT}/${id}/fotos/${delAdmin}`)).status).toBe(403);
    const antes = await rutas(id);
    expect(antes.every((p) => existsSync(p))).toBe(true);
    expect((await ana.delete(`${OT}/${id}/fotos/${mia}`)).status).toBe(200);
    expect((await jefe.delete(`${OT}/${id}/fotos/${delAdmin}`)).status).toBe(200);
    expect(antes.some((p) => existsSync(p))).toBe(false);
  });

  it("admite hasta 10 y con la orden cerrada no se cambian", async () => {
    const id = await nueva();
    for (let i = 0; i < 10; i++) expect((await subir(ana, id)).status).toBe(201);
    expect((await subir(ana, id)).status).toBe(409);
    const foto = (await lista(admin, id)).fotos[0].id;
    await ana.patch(`${OT}/${id}/estado`).send({ estado: "en_progreso" });
    await ana.patch(`${OT}/${id}/estado`).send({ estado: "completada" });
    expect((await admin.delete(`${OT}/${id}/fotos/${foto}`)).status).toBe(409);
    expect((await subir(admin, id)).status).toBe(409);
    expect((await lista(admin, id)).fotos.every((f) => !f.puede_borrar)).toBe(true);
  });

  it("borrar la orden se lleva sus archivos", async () => {
    const id = await nueva();
    await subir(ana, id);
    const archivos = await rutas(id);
    expect(archivos.every((p) => existsSync(p))).toBe(true);
    expect((await admin.delete(`${OT}/${id}`)).status).toBe(200);
    expect(archivos.some((p) => existsSync(p))).toBe(false);
  });
});
