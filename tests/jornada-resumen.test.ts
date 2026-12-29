/** tests/jornada-resumen.test.ts
 *
 * El resumen de la jornada (#774), por perfil: el conductor ve lo suyo, el líder lo suyo y lo de su equipo, SSOMA y el
 * administrador lo de todos, y los demás perfiles no entran. El PDF sigue la misma regla.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const J = "/api/erp/jornada";
const SANO = ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({ respuesta }));

type Agente = ReturnType<typeof request.agent>;
interface Persona {
  ag: Agente;
  id: string;
}
interface Fila {
  usuario_id: string;
  fatiga?: unknown[];
  checklists?: unknown[];
  ipercs?: unknown[];
}

describe("resumen de la jornada", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let conductor: Persona;
  let otroConductor: Persona;
  let lider: Persona;
  let ssoma: Persona;
  let jefe: Persona;
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());

  const persona = async (rol: string, nombre: string): Promise<Persona> => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: alta.body.id as string };
  };
  const binario = (res: NodeJS.ReadableStream, cb: (e: Error | null, b: Buffer) => void): void => {
    const partes: Buffer[] = [];
    res.on("data", (c: Buffer) => partes.push(c));
    res.on("end", () => cb(null, Buffer.concat(partes)));
  };
  const pdf = (quien: Persona | Agente, de?: string) =>
    ("ag" in quien ? quien.ag : quien)
      .get(`${J}/pdf?fecha=${hoy}${de ? `&usuarioId=${de}` : ""}`)
      .buffer(true)
      .parse(binario as never);
  const esPdf = (r: { status: number; headers: Record<string, string>; body: unknown }) => {
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("application/pdf");
    expect((r.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
  };
  const jornadas = async (quien: Agente) => {
    const r = await quien.get(`${J}?fecha=${hoy}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.data as Fila[];
  };
  const quienes = async (quien: Agente) => (await jornadas(quien)).map((f) => f.usuario_id).sort();

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["checklists", "fatiga", "iperc", "firmas", "mantenimiento"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    conductor = await persona("conductor_mina", "Conductor Uno");
    otroConductor = await persona("conductor_mina", "Conductor Dos");
    lider = await persona("leader_mina", "Líder Uno");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");
    jefe = await persona("jefe_mantenimiento", "Jefe");
    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: conductor.id }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);

    const plantilla = await admin
      .post("/api/erp/checklists/plantillas")
      .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Frenos", critica: false }] });
    expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
    for (const quien of [conductor, otroConductor]) {
      const fatiga = await quien.ag
        .post("/api/erp/fatiga")
        .send({ licencia: "A-IIb", respuestas: SANO });
      expect(fatiga.status, JSON.stringify(fatiga.body)).toBe(201);
      const checklist = await quien.ag.post("/api/erp/checklists").send({
        activo_texto: "Volquete de prueba",
        plantilla_id: Number(plantilla.body.id),
        turno: "dia",
        items: [{ descripcion: "Frenos", estado: "bien" }],
      });
      expect(checklist.status, JSON.stringify(checklist.body)).toBe(201);
    }
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("el conductor ve solo lo suyo, con las tres partes", async () => {
    const filas = await jornadas(conductor.ag);
    expect(filas.map((f) => f.usuario_id)).toEqual([conductor.id]);
    expect(filas[0].fatiga).toHaveLength(1);
    expect(filas[0].checklists).toHaveLength(1);
    expect(filas[0].ipercs).toEqual([]);
  });

  it("el líder ve a su equipo y no al resto; SSOMA y el administrador, a todos", async () => {
    expect(await quienes(lider.ag)).toEqual([conductor.id]);
    const todos = [conductor.id, otroConductor.id].sort();
    expect(await quienes(ssoma.ag)).toEqual(todos);
    expect(await quienes(admin)).toEqual(todos);
  });

  it("un perfil ajeno al flujo de mina no entra", async () => {
    expect((await jefe.ag.get(`${J}?fecha=${hoy}`)).status).toBe(403);
    expect((await pdf(jefe, conductor.id)).status).toBe(403);
  });

  it("el PDF: el conductor baja el suyo y no el de otro", async () => {
    esPdf(await pdf(conductor));
    expect((await pdf(conductor, otroConductor.id)).status).toBe(404);
  });

  it("el PDF: el líder, el de su equipo; SSOMA y el administrador, cualquiera", async () => {
    esPdf(await pdf(lider, conductor.id));
    expect((await pdf(lider, otroConductor.id)).status).toBe(404);
    // El líder todavía no llenó nada: el suyo se baja igual y dice que no hay registros.
    esPdf(await pdf(lider));
    esPdf(await pdf(ssoma, otroConductor.id));
    esPdf(await pdf(admin, conductor.id));
  });

  it("un día sin registros no inventa jornadas", async () => {
    const r = await ssoma.ag.get(`${J}?fecha=2020-01-01`);
    expect(r.body.data).toEqual([]);
    expect((await ssoma.ag.get(`${J}?fecha=ayer`)).status).toBe(400);
  });
});
