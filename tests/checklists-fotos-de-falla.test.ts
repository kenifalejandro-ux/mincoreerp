/** tests/checklists-fotos-de-falla.test.ts
 *
 * La foto (opcional) de una falla del checklist (0223): se sube detrás del checklist por su código y la pregunta,
 * un reenvío no la duplica, la ve quien ve el checklist y aparece en la orden que atiende esa falla.
 */
import { randomUUID } from "node:crypto";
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
const C = "/api/erp/checklists";
const OT = "/api/erp/ordenes_trabajo";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

type Agente = ReturnType<typeof request.agent>;

describe("Foto de una falla del checklist", () => {
  let tenantId: string;
  const admin = request.agent(app);
  let c1: Agente;
  let c2: Agente;
  let jefe: Agente;
  let mecanico: Agente;
  let mecanicoId: string;
  let plantillaId: number;
  const codigo = randomUUID();
  let checklistId: number;
  let fotoId: number;
  let ordenId: number;

  const subir = (ag: Agente, uuid: string, pregunta: string, contenido = PNG) =>
    ag
      .post(`${C}/por-uuid/${uuid}/fotos`)
      .field("cliente_uuid", randomUUID())
      .field("pregunta", pregunta)
      .attach("archivo", contenido, { filename: "falla.png", contentType: "image/png" });
  const archivos = () =>
    withTenant(tenantId, async (cl) => {
      const r = await cl.query<{ storage_key: string }>("SELECT storage_key FROM checklist_fotos");
      return r.rows.map((f) => path.join(env.documentosDir, f.storage_key));
    });

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    const mods = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["checklists", "ordenes_trabajo"].includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(mods.status).toBe(200);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    const persona = async (rol: string) => {
      const dni = dniUnico();
      const r = await admin
        .post("/api/erp/usuarios")
        .send({ nombre: `P ${rol}`, dni, password: PASSWORD, rol });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const ag = request.agent(app);
      const login = await ag
        .post("/api/auth/login")
        .send({ tenantSlug: e.tenant.slug, identificador: dni, password: PASSWORD });
      expect(login.status).toBe(200);
      return { ag, id: r.body.id as string };
    };
    c1 = (await persona("conductor_mina")).ag;
    c2 = (await persona("conductor_mina")).ag;
    jefe = (await persona("jefe_mantenimiento")).ag;
    const m = await persona("mecanico");
    mecanico = m.ag;
    mecanicoId = m.id;
    const pl = await admin.post(`${C}/plantillas`).send({
      nombre: "Pre-uso",
      items: [{ descripcion: "Frenos", critica: true }, { descripcion: "Luces" }],
    });
    expect(pl.status, JSON.stringify(pl.body)).toBe(201);
    plantillaId = pl.body.id;
    const ck = await c1.post(C).send({
      cliente_uuid: codigo,
      activo_texto: "VOL-001",
      plantilla_id: plantillaId,
      items: [
        { descripcion: "Frenos", estado: "malo" },
        { descripcion: "Luces", estado: "bien" },
      ],
    });
    expect(ck.status, JSON.stringify(ck.body)).toBe(201);
    checklistId = ck.body.id;
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("quien lo llenó sube la foto de la falla; un reenvío no la duplica", async () => {
    const r = await subir(c1, codigo, "Frenos");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    fotoId = r.body.id;
    const otra = await subir(c1, codigo, "Frenos");
    expect(otra.status).toBe(200);
    expect(otra.body.id).toBe(fotoId);
    expect(await archivos()).toHaveLength(1);
    const lista = await c1.get(C);
    expect(lista.body.data[0].fotos).toBe(1);
  });

  it("solo de una pregunta fallada, de su propio checklist y con una imagen de verdad", async () => {
    expect((await subir(c1, codigo, "Luces")).status).toBe(409);
    expect((await subir(c1, codigo, "No existe")).status).toBe(409);
    expect((await subir(c2, codigo, "Frenos")).status).toBe(404);
    expect((await subir(c1, randomUUID(), "Frenos")).status).toBe(404);
    expect((await subir(c1, "no-es-un-codigo", "Frenos")).status).toBe(404);
    expect((await subir(c1, codigo, "Frenos", Buffer.from("MZ"))).status).toBe(400);
  });

  it("la ve quien ve el checklist; otro conductor no", async () => {
    const lista = await c1.get(`${C}/${checklistId}/fotos`);
    expect(lista.body.fotos).toEqual([{ id: fotoId, descripcion: "Frenos" }]);
    const foto = await admin.get(`${C}/${checklistId}/fotos/${fotoId}`);
    expect(foto.status).toBe(200);
    expect(Buffer.compare(foto.body as Buffer, PNG)).toBe(0);
    expect((await c2.get(`${C}/${checklistId}/fotos`)).status).toBe(404);
    expect((await c2.get(`${C}/${checklistId}/fotos/${fotoId}`)).status).toBe(404);
  });

  it("aparece en la orden que atiende la falla, para el jefe y el mecánico asignado", async () => {
    const ordenes = await jefe.get(OT);
    ordenId = ordenes.body.data[0].id;
    const enOrden = await jefe.get(`${OT}/${ordenId}/fotos`);
    expect(enOrden.body.de_fallas).toEqual([{ id: fotoId, descripcion: "Frenos" }]);
    expect((await jefe.get(`${OT}/${ordenId}/fotos/falla/${fotoId}`)).status).toBe(200);
    // El mecánico solo cuando la orden es suya.
    expect((await mecanico.get(`${OT}/${ordenId}/fotos/falla/${fotoId}`)).status).toBe(404);
    await jefe.patch(`${OT}/${ordenId}/asignado`).send({ asignado_a: mecanicoId });
    expect((await mecanico.get(`${OT}/${ordenId}/fotos/falla/${fotoId}`)).status).toBe(200);
    // Una orden sin relación con el checklist no la muestra.
    const suelta = await admin.post(OT).send({ activo_texto: "Horno", titulo: "Otra" });
    expect((await admin.get(`${OT}/${suelta.body.id}/fotos`)).body.de_fallas).toEqual([]);
    expect((await admin.get(`${OT}/${suelta.body.id}/fotos/falla/${fotoId}`)).status).toBe(404);
  });

  it("borrar el checklist se lleva la foto y su archivo", async () => {
    const antes = await archivos();
    expect(antes.every((p) => existsSync(p))).toBe(true);
    // Un checklist vigente no se elimina (#730); con plazo 0 este cuenta como vencido.
    expect((await admin.delete(`${C}/${checklistId}`)).status).toBe(409);
    await withTenant(tenantId, (cl) =>
      cl.query(
        `INSERT INTO mantenimiento_config (tenant_id, retencion_anios) VALUES ($1, 0)
         ON CONFLICT (tenant_id) DO UPDATE SET retencion_anios = 0`,
        [tenantId]
      )
    );
    const r = await admin.delete(`${C}/${checklistId}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(antes.some((p) => existsSync(p))).toBe(false);
    expect(await archivos()).toHaveLength(0);
    expect((await jefe.get(`${OT}/${ordenId}/fotos`)).body.de_fallas).toEqual([]);
  });
});
