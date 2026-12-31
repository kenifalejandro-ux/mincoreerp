/** tests/checklists-formato-asignado.test.ts
 *
 * «Asignado a» en los formatos de checklist (#833):
 *  · Se marca al crear y se cambia después (admin y operador), sin hacer una versión nueva. Sin marcar, lo llenan todos.
 *  · El servidor rechaza un checklist con un formato de otro perfil.
 *  · Lo que se llenó sin señal antes del cambio se guarda, y el reintento de algo ya guardado no se rechaza.
 */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { app, borrarTenantDePrueba, crearTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const PASSWORD = "ClaveDePrueba123";
const C = "/api/erp/checklists";
type Agente = ReturnType<typeof request.agent>;
interface Formato {
  id: number;
  version: number;
  perfiles: string[];
  perfiles_en: string | null;
}

describe("Formatos de checklist: asignado a", () => {
  const tenants: string[] = [];
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let otraEmpresa: Agente;
  let operador: Agente;
  let conductor: Agente;
  let lider: Agente;
  let deTodos: number;
  let deConductor: number;

  const empresa = async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenants.push(e.tenant.id);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "checklists" ? "habilitado" : "deshabilitado",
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
  const persona = async (rol: string) => {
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
  const crear = async (nombre: string, extra: object = {}) => {
    const r = await admin
      .post(`${C}/plantillas`)
      .send({ nombre, items: [{ descripcion: "Frenos" }], ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const asignar = (quien: Agente, id: number, perfiles: unknown) =>
    quien.patch(`${C}/plantillas/${id}/perfiles`).send({ perfiles });
  const formato = async (id: number) => {
    const r = await admin.get(`${C}/plantillas?pageSize=50`);
    return (r.body.data as Formato[]).find((f) => f.id === id)!;
  };
  const llenar = (quien: Agente, id: number, extra: object = {}) =>
    quien.post(C).send({
      activo_texto: "Horno 4",
      plantilla_id: id,
      items: [{ descripcion: "Frenos", estado: "bien" }],
      ...extra,
    });

  beforeAll(async () => {
    const propia = await empresa();
    tenantId = propia.e.tenant.id;
    slug = propia.e.tenant.slug;
    admin = propia.ag;
    otraEmpresa = (await empresa()).ag;
    operador = await persona("operador");
    conductor = await persona("conductor_mina");
    lider = await persona("leader_mina2");
    deTodos = await crear("De todos");
    deConductor = await crear("Del conductor", { perfiles: ["conductor_mina"] });
  }, 240_000);

  afterAll(async () => {
    for (const id of tenants) await borrarTenantDePrueba(id);
    await closeDatabase();
  }, 60_000);

  it("la lista y el detalle dicen a quién está asignado; sin marcar, vacío", async () => {
    expect(await formato(deTodos)).toMatchObject({ perfiles: [], perfiles_en: null });
    expect((await formato(deConductor)).perfiles).toEqual(["conductor_mina"]);
    const detalle = await conductor.get(`${C}/plantillas/${deConductor}`);
    expect(detalle.body.perfiles).toEqual(["conductor_mina"]);
  });

  it("solo se llena un formato del propio perfil o de todos", async () => {
    expect((await llenar(conductor, deTodos)).status).toBe(201);
    expect((await llenar(lider, deTodos)).status).toBe(201);
    expect((await llenar(conductor, deConductor)).status).toBe(201);
    const ajeno = await llenar(lider, deConductor);
    expect(ajeno.status).toBe(403);
    expect(ajeno.body.message).toMatch(/no está asignado a tu perfil/);
    // El operador no es un perfil de campo: no se le quita ninguno.
    expect((await llenar(operador, deConductor)).status).toBe(201);
  });

  it("lo cambian admin y operador, sin versión nueva, con auditoría y aviso en vivo", async () => {
    expect((await asignar(conductor, deTodos, [])).status).toBe(403);
    expect((await asignar(lider, deTodos, [])).status).toBe(403);
    expect((await asignar(otraEmpresa, deTodos, [])).status).toBe(404);
    expect((await asignar(admin, deTodos, ["gerente"])).status).toBe(400);

    const r = await asignar(operador, deTodos, ["mecanico", "leader_mina", "mecanico"]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.perfiles).toEqual(["leader_mina", "mecanico"]);
    const despues = await formato(deTodos);
    expect(despues.version).toBe(1);
    expect(despues.perfiles_en).toEqual(expect.any(String));
    expect((await llenar(conductor, deTodos)).status).toBe(403);
    // Los dos líderes son el mismo perfil.
    expect((await llenar(lider, deTodos)).status).toBe(201);

    // Guardar lo mismo no cuenta como un cambio.
    await asignar(admin, deTodos, ["leader_mina", "mecanico"]);
    expect((await formato(deTodos)).perfiles_en).toBe(despues.perfiles_en);

    await withTenant(tenantId, async (cl) => {
      const evento = await cl.query(
        `SELECT 1 FROM eventos_tiempo_real WHERE tenant_id = $1 AND tipo = 'checklists.plantilla_actualizada'`,
        [tenantId]
      );
      expect(evento.rowCount).toBeGreaterThan(0);
    });
    await asignar(admin, deTodos, []);
  });

  it("editar las preguntas o volver a una versión no cambia a quién está asignado", async () => {
    const edita = await admin.put(`${C}/plantillas/${deConductor}`).send({
      version_base: 1,
      cambio: "Se agrega la bocina",
      nombre: "Del conductor",
      items: [{ descripcion: "Frenos" }, { descripcion: "Bocina" }],
    });
    expect(edita.status, JSON.stringify(edita.body)).toBe(200);
    const vuelve = await admin
      .post(`${C}/plantillas/${deConductor}/versiones/1/restaurar`)
      .send({ version_base: 2 });
    expect(vuelve.status, JSON.stringify(vuelve.body)).toBe(200);
    expect(await formato(deConductor)).toMatchObject({ version: 3, perfiles: ["conductor_mina"] });
  });

  it("lo que se llenó sin señal antes del cambio se guarda; después, ya no", async () => {
    const antes = (await formato(deConductor)).perfiles_en;
    const cliente_uuid = randomUUID();
    const enviado = { cliente_uuid, perfiles_vistos_en: antes };
    expect((await llenar(conductor, deConductor, enviado)).status).toBe(201);

    await asignar(admin, deConductor, ["mecanico"]);
    expect((await llenar(conductor, deConductor, { perfiles_vistos_en: antes })).status).toBe(201);
    // El reintento de uno que ya se guardó no se rechaza, aunque el formato ya no sea suyo.
    expect((await llenar(conductor, deConductor, { cliente_uuid })).status).toBe(200);

    const ahora = (await formato(deConductor)).perfiles_en;
    expect((await llenar(conductor, deConductor, { perfiles_vistos_en: ahora })).status).toBe(403);
    expect((await llenar(conductor, deConductor)).status).toBe(403);
  });
});
