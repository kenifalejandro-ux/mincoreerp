/** tests/checklists-visto-bueno-ssoma.test.ts
 *
 * El visto bueno de SSOMA al checklist de un líder (#739), con la firma digital de siempre (tipo `checklist_ssoma`).
 *  · Solo piden visto bueno los checklists de los líderes de la última semana; los de conductores, no.
 *  · SSOMA ve su lista de pendientes y la firma; el líder ve la marca en lo suyo.
 *  · Cuenta solo la firma de un supervisor SSOMA que no sea quien llenó el checklist.
 *  · Es un visto bueno: no cambia la salida de la unidad.
 *  · El Centro cuenta cuántos esperan; otra empresa no ve nada.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const CK = "/api/erp/checklists";
const ORIGEN = "http://localhost:5173";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Fila = {
  id: number;
  salida: string | null;
  de_lider: boolean;
  visto_bueno: { firmado_en: string; por_nombre: string } | null;
};

describe("Visto bueno de SSOMA al checklist de los líderes", () => {
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;
  let lider1: Agente;
  let lider2: Agente;
  let conductor: Agente;
  let ssoma: Agente;
  let jefe: Agente;
  let plantillaId: number;

  const habilitar = async (e: Empresa) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["mantenimiento", "checklists", "firmas", "ordenes_trabajo"].includes(m.id)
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
  const persona = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return ag;
  };
  const llenar = async (quien: Agente, items: { estado: string; critica?: boolean }[] = []) => {
    const r = await quien.post(CK).send({
      plantilla_id: plantillaId,
      activo_texto: idUnico("Unidad"),
      items: (items.length ? items : [{ estado: "bien" }]).map((i) => ({
        descripcion: "Frenos",
        estado: i.estado,
      })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };
  const firmar = (quien: Agente, id: number, tipo = "checklist_ssoma") =>
    quien.post(`/api/erp/firmas/registros/${tipo}/${id}/dibujada`).set("Origin", ORIGEN).send({
      firmaPng: PNG,
    });
  const lista = async (quien: Agente, extra = "") =>
    (await quien.get(`${CK}?pageSize=100${extra}`)).body.data as Fila[];
  const fila = async (quien: Agente, id: number) =>
    (await lista(quien)).find((f) => f.id === id) as Fila;
  const pendientes = async (quien: Agente) =>
    (await lista(quien, "&visto_bueno=pendiente")).map((f) => f.id);

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    await habilitar(a);
    await habilitar(b);
    admin = await entrarAdmin(a);
    adminB = await entrarAdmin(b);
    lider1 = await persona("leader_mina", "Líder Uno");
    lider2 = await persona("leader_mina2", "Líder Dos");
    conductor = await persona("conductor_mina", "Conductor");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");
    jefe = await persona("jefe_mantenimiento", "Jefe");
    const plantilla = await admin
      .post(`${CK}/plantillas`)
      .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Frenos", critica: false }] });
    expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
    plantillaId = Number(plantilla.body.id);
  }, 180_000);

  afterAll(async () => {
    await borrarTenantDePrueba(a.tenant.id);
    await borrarTenantDePrueba(b.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("la firma de quien lo llenó va en el registro; la de otra persona no cuenta como suya", async () => {
    const id = await llenar(conductor);
    const suFirma = async () => ({
      lista: ((await fila(conductor, id)) as Fila & { firmada_en: string | null }).firmada_en,
      detalle: (await conductor.get(`${CK}/${id}`)).body.firmada_en as string | null,
    });
    expect(await suFirma()).toEqual({ lista: null, detalle: null });
    expect((await firmar(admin, id, "checklist")).status).toBe(201);
    expect(await suFirma()).toEqual({ lista: null, detalle: null });
    expect((await firmar(conductor, id, "checklist")).status).toBe(201);
    const firmada = await suFirma();
    expect(firmada.lista).toBeTruthy();
    expect(firmada.detalle).toBe(firmada.lista);
    const avisos = await withTenant(a.tenant.id, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real
          WHERE tenant_id = $1 AND tipo = 'checklists.firmado' AND payload->>'checklistId' = $2`,
        [a.tenant.id, String(id)]
      )
    );
    expect(avisos.rows.length).toBe(2);
  });

  it("solo los checklists de los líderes piden visto bueno, los de conductores no", async () => {
    const delLider1 = await llenar(lider1);
    const delLider2 = await llenar(lider2);
    const delConductor = await llenar(conductor);

    expect(await fila(admin, delLider1)).toMatchObject({ de_lider: true, visto_bueno: null });
    expect(await fila(admin, delLider2)).toMatchObject({ de_lider: true, visto_bueno: null });
    expect(await fila(admin, delConductor)).toMatchObject({ de_lider: false, visto_bueno: null });

    const p = await pendientes(ssoma);
    expect(p).toEqual(expect.arrayContaining([delLider1, delLider2]));
    expect(p).not.toContain(delConductor);
  });

  it("SSOMA da su visto bueno: sale de pendientes y lo ven él, el líder y el administrador", async () => {
    const id = await llenar(lider1);
    expect(await pendientes(ssoma)).toContain(id);
    const antes = (await ssoma.get(`${CK}/hoy`)).body.sin_visto_bueno as number;

    const r = await firmar(ssoma, id);
    expect(r.status, JSON.stringify(r.body)).toBe(201);

    expect(await pendientes(ssoma)).not.toContain(id);
    expect(
      ((await ssoma.get(`${CK}/hoy`)).body as { sin_visto_bueno: number }).sin_visto_bueno
    ).toBe(antes - 1);
    for (const quien of [ssoma, lider1, admin]) {
      const f = await fila(quien, id);
      expect(f.visto_bueno?.por_nombre).toBe("Ing. SSOMA");
    }
    const detalle = (await lider1.get(`${CK}/${id}`)).body as Fila;
    expect(detalle).toMatchObject({ de_lider: true });
    expect(detalle.visto_bueno?.por_nombre).toBe("Ing. SSOMA");
    // El líder no ve de los demás: el otro líder no ve este.
    expect((await lista(lider2)).map((f) => f.id)).not.toContain(id);
  });

  it("solo SSOMA ve el contador de pendientes en lo de hoy", async () => {
    expect((await ssoma.get(`${CK}/hoy`)).body).toHaveProperty("sin_visto_bueno");
    expect((await admin.get(`${CK}/hoy`)).body).not.toHaveProperty("sin_visto_bueno");
    expect((await lider1.get(`${CK}/hoy`)).body).not.toHaveProperty("sin_visto_bueno");
  });

  it("la firma de quien no es SSOMA, o la del propio líder, no cuenta como visto bueno", async () => {
    const id = await llenar(lider1);
    for (const quien of [lider1, lider2, admin, conductor]) {
      const r = await firmar(quien, id);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    // También la firma de siempre del líder sobre su checklist (tipo `checklist`).
    expect((await firmar(lider1, id, "checklist")).status).toBe(201);

    expect((await fila(admin, id)).visto_bueno).toBeNull();
    expect(await pendientes(ssoma)).toContain(id);
  });

  it("es un visto bueno: no cambia la salida de la unidad", async () => {
    const observado = await llenar(lider1, [{ estado: "malo" }]);
    const antes = await fila(admin, observado);
    expect(antes.salida).toBe("por_autorizar");

    expect((await firmar(ssoma, observado)).status).toBe(201);
    const despues = await fila(admin, observado);
    expect(despues.visto_bueno).not.toBeNull();
    expect(despues.salida).toBe("por_autorizar");
  });

  it("solo cuentan los checklists de los últimos 7 días", async () => {
    const reciente = await llenar(lider2);
    // Uno de hace 10 días, metido directo (mover la fecha de uno ya guardado lo impide su partición).
    const viejo = (
      await withTenant(a.tenant.id, (cl) =>
        cl.query<{ id: number }>(
          `INSERT INTO checklists (tenant_id, activo_texto, plantilla_id, usuario_id, resultado, creado_en)
           SELECT $1, 'Unidad vieja', $2, u.id, 'bien', now() - interval '10 days'
             FROM usuarios u WHERE u.tenant_id = $1 AND u.rol = 'leader_mina2'
           RETURNING id::int AS id`,
          [a.tenant.id, plantillaId]
        )
      )
    ).rows[0].id;
    const p = await pendientes(ssoma);
    expect(p).toContain(reciente);
    expect(p).not.toContain(viejo);
    // Un checklist viejo sigue mostrando su estado, pero no cuenta como pendiente.
    expect(await fila(admin, viejo)).toMatchObject({ de_lider: true, visto_bueno: null });
  });

  it("el Centro cuenta cuántos esperan a SSOMA; el jefe de mantenimiento no lo ve", async () => {
    const id = await llenar(lider1);
    const deSsoma = (await ssoma.get("/api/erp/mantenimiento/resumen")).body;
    expect(deSsoma.checklists.sin_visto_bueno.total).toBeGreaterThanOrEqual(1);
    expect(deSsoma.checklists.sin_visto_bueno.casos.map((c: { id: number }) => c.id)).toContain(id);

    const deAdmin = (await admin.get("/api/erp/mantenimiento/resumen")).body;
    expect(deAdmin.checklists.sin_visto_bueno.total).toBe(deSsoma.checklists.sin_visto_bueno.total);

    const deJefe = (await jefe.get("/api/erp/mantenimiento/resumen")).body;
    expect(deJefe.checklists?.sin_visto_bueno ?? null).toBeNull();

    expect((await firmar(ssoma, id)).status).toBe(201);
    const despues = (await ssoma.get("/api/erp/mantenimiento/resumen")).body;
    expect(despues.checklists.sin_visto_bueno.total).toBe(
      deSsoma.checklists.sin_visto_bueno.total - 1
    );
  });

  it("otra empresa no ve nada de esto", async () => {
    expect(await pendientes(adminB)).toEqual([]);
    const resumen = (await adminB.get("/api/erp/mantenimiento/resumen")).body;
    expect(resumen.checklists?.sin_visto_bueno?.total ?? 0).toBe(0);
  });
});
