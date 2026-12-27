/** tests/unidad-asignada-jornada.test.ts
 *
 * La unidad asignada en «Mi jornada» (#764):
 *  · `GET /checklists/mi-unidad` devuelve la unidad que Equipos le asignó a quien llena (por su DNI), o null.
 *  · La fatiga y el checklist dejan un aviso en el registro cuando la unidad elegida no es la asignada, o cuando
 *    escribió una unidad que no está registrada. Con la unidad asignada no hay aviso.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const SANO = [
  { respuesta: "si" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "si", detalle: "Parar y avisar" },
];

describe("Unidad asignada en Mi jornada", () => {
  let tenantId: string;
  let slug: string;
  let admin: ReturnType<typeof request.agent>;
  let conAsignada: ReturnType<typeof request.agent>;
  let sinAsignada: ReturnType<typeof request.agent>;
  let propia: number;
  let otra: number;
  let plantillaId: number;

  const alta = async (nombre: string) => {
    const dni = dniUnico();
    const creada = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol: "conductor_mina" });
    expect(creada.status, JSON.stringify(creada.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, dni };
  };
  const checklist = (quien: ReturnType<typeof request.agent>, extra: object) =>
    quien.post("/api/erp/checklists").send({
      plantilla_id: plantillaId,
      items: [{ descripcion: "Frenos", estado: "bien" }],
      ...extra,
    });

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
          estado: ["checklists", "fatiga", "iperc", "mantenimiento"].includes(m.id)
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

    const c1 = await alta("Conductor Con Unidad");
    const c2 = await alta("Conductor Sin Unidad");
    conAsignada = c1.ag;
    sinAsignada = c2.ag;
    await withTenant(tenantId, async (cl) => {
      propia = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo, conductor_dni)
           VALUES ($1,'AKM-739','Volquete',$2) RETURNING id::int AS id`,
          [tenantId, c1.dni]
        )
      ).rows[0].id;
      otra = (
        await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,'BCD-111','Volquete')
           RETURNING id::int AS id`,
          [tenantId]
        )
      ).rows[0].id;
    });
    const pl = await admin
      .post("/api/erp/checklists/plantillas")
      .send({ nombre: "Pre-uso", items: [{ descripcion: "Frenos" }] });
    expect(pl.status, JSON.stringify(pl.body)).toBe(201);
    plantillaId = pl.body.id;
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("mi-unidad devuelve la asignada, o null si no tiene", async () => {
    const con = await conAsignada.get("/api/erp/checklists/mi-unidad");
    expect(con.status).toBe(200);
    expect(con.body.data).toEqual({ equipo_id: propia, placa_codigo: "AKM-739" });
    const sin = await sinAsignada.get("/api/erp/checklists/mi-unidad");
    expect(sin.status).toBe(200);
    expect(sin.body.data).toBeNull();
  });

  it("el IPERC tiene su propia ruta para la unidad asignada: no depende de Checklists (#771)", async () => {
    const con = await conAsignada.get("/api/erp/iperc/mi-unidad");
    expect(con.status, JSON.stringify(con.body)).toBe(200);
    expect(con.body.data).toEqual({ equipo_id: propia, placa_codigo: "AKM-739" });
    const sin = await sinAsignada.get("/api/erp/iperc/mi-unidad");
    expect(sin.status).toBe(200);
    expect(sin.body.data).toBeNull();
  });

  it("fatiga con su unidad asignada: sin aviso", async () => {
    const r = await conAsignada
      .post("/api/erp/fatiga")
      .send({ licencia: "A-IIb", respuestas: SANO, equipo_id: propia });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.aviso_registro).toBeNull();
  });

  it("fatiga con otra unidad: deja el aviso con la asignada y el motivo", async () => {
    const r = await conAsignada.post("/api/erp/fatiga").send({
      licencia: "A-IIb",
      respuestas: SANO,
      equipo_id: otra,
      unidad_motivo: "Relevo de turno",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.aviso_registro).toContain("AKM-739");
    expect(r.body.aviso_registro).toContain("Relevo de turno");
    // Lo ve quien revisa en la lista.
    const lista = await admin.get("/api/erp/fatiga?pageSize=50");
    const fila = lista.body.data.find((f: { id: number }) => f.id === r.body.id);
    expect(fila.aviso_registro).toContain("AKM-739");
  });

  it("fatiga con una unidad sin registrar: avisa a oficina que la cree", async () => {
    const r = await sinAsignada
      .post("/api/erp/fatiga")
      .send({ licencia: "A-IIb", respuestas: SANO, activo_texto: "Volquete 5" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.aviso_registro).toContain("Volquete 5");
    expect(r.body.aviso_registro).toContain("Oficina");
  });

  it("el «Activo o lugar» que escribe la oficina en el escritorio no genera aviso", async () => {
    const r = await admin
      .post("/api/erp/fatiga")
      .send({ licencia: "A-IIb", respuestas: SANO, activo_texto: "Horno 4" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.aviso_registro).toBeNull();
    const c = await checklist(admin, { activo_texto: "Horno 4" });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.aviso_registro ?? null).toBeNull();
  });

  it("sin unidad asignada y con una unidad registrada elegida: sin aviso", async () => {
    const r = await sinAsignada
      .post("/api/erp/fatiga")
      .send({ licencia: "A-IIb", respuestas: SANO, equipo_id: otra });
    expect(r.status).toBe(201);
    expect(r.body.aviso_registro).toBeNull();
  });

  it("el checklist avisa igual: asignada sin aviso, otra con aviso", async () => {
    const buena = await checklist(conAsignada, { equipo_id: propia });
    expect(buena.status, JSON.stringify(buena.body)).toBe(201);
    expect(buena.body.aviso_registro ?? null).toBeNull();
    const distinta = await checklist(conAsignada, {
      equipo_id: otra,
      unidad_motivo: "Falló la mía",
    });
    expect(distinta.status, JSON.stringify(distinta.body)).toBe(201);
    expect(distinta.body.aviso_registro).toContain("AKM-739");
    expect(distinta.body.aviso_registro).toContain("Falló la mía");
  });
});
