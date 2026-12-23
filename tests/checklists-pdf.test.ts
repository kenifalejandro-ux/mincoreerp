/** tests/checklists-pdf.test.ts
 *
 * El resumen en PDF del checklist (#755): el de uno y el de un rango de días.
 *  · Lo baja quien puede ver ese checklist («solo lo suyo»): el conductor el suyo, SSOMA y el administrador todos.
 *  · El resumen de un rango lo bajan el administrador, SSOMA y los líderes; el conductor no. Otra empresa no ve nada.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const CK = "/api/erp/checklists";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;

describe("Resumen en PDF del checklist", () => {
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;
  let lider: Agente;
  let conductor: Agente;
  let otroConductor: Agente;
  let ssoma: Agente;
  let plantillaId: number;

  const habilitar = async (e: Empresa) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["mantenimiento", "checklists", "firmas"].includes(m.id)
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
  const llenar = async (quien: Agente) => {
    const r = await quien.post(CK).send({
      plantilla_id: plantillaId,
      activo_texto: idUnico("Unidad"),
      items: [
        { descripcion: "Frenos", estado: "bien" },
        { descripcion: "Luces", estado: "malo", observacion: "Se quemó una" },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };

  const binario = (res: NodeJS.ReadableStream, cb: (e: Error | null, b: Buffer) => void): void => {
    const partes: Buffer[] = [];
    res.on("data", (c: Buffer) => partes.push(c));
    res.on("end", () => cb(null, Buffer.concat(partes)));
  };
  const pdf = (quien: Agente, ruta: string) =>
    quien
      .get(`${CK}${ruta}`)
      .buffer(true)
      .parse(binario as never);
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
  const rango = `?desde=${hoy}&hasta=${hoy}`;
  const esPdf = (r: { status: number; headers: Record<string, string>; body: unknown }) => {
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("application/pdf");
    expect((r.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
  };

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    await habilitar(a);
    await habilitar(b);
    admin = await entrarAdmin(a);
    adminB = await entrarAdmin(b);
    lider = await persona("leader_mina", "Líder Uno");
    conductor = await persona("conductor_mina", "Conductor Uno");
    otroConductor = await persona("conductor_mina", "Conductor Dos");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");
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

  it("quien llenó el checklist baja el suyo; el de otro no", async () => {
    const mio = await llenar(conductor);
    const ajeno = await llenar(otroConductor);
    esPdf(await pdf(conductor, `/${mio}/pdf`));
    expect((await pdf(conductor, `/${ajeno}/pdf`)).status).toBe(404);
  });

  it("SSOMA y el administrador bajan el de todos; el líder, el suyo; otra empresa, no", async () => {
    const delLider = await llenar(lider);
    const delConductor = await llenar(conductor);
    for (const quien of [ssoma, admin]) {
      esPdf(await pdf(quien, `/${delLider}/pdf`));
      esPdf(await pdf(quien, `/${delConductor}/pdf`));
    }
    esPdf(await pdf(lider, `/${delLider}/pdf`));
    expect((await pdf(adminB, `/${delConductor}/pdf`)).status).toBe(404);
    expect((await pdf(admin, `/999999999/pdf`)).status).toBe(404);
  });

  it("el resumen de un rango lo bajan el administrador, SSOMA y el líder; el conductor no", async () => {
    await llenar(conductor);
    for (const quien of [admin, ssoma, lider]) {
      esPdf(await pdf(quien, `/resumen/pdf${rango}`));
    }
    expect((await pdf(conductor, `/resumen/pdf${rango}`)).status).toBe(403);
  });

  it("el resumen valida el rango", async () => {
    expect((await pdf(admin, `/resumen/pdf?desde=${hoy}`)).status).toBe(400);
    expect((await pdf(admin, `/resumen/pdf?desde=2026-12-10&hasta=2026-12-01`)).status).toBe(400);
    expect((await pdf(admin, `/resumen/pdf?desde=2026-01-01&hasta=2026-12-01`)).status).toBe(400);
  });
});
