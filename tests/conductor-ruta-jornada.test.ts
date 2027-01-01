/** tests/conductor-ruta-jornada.test.ts
 *
 * «Mi jornada» del conductor de ruta, primera entrega (#811): llena su fatiga y su checklist. Por perfil:
 *   · conductor de ruta → registra lo suyo y ve solo lo suyo; sin IPERC ni Órdenes de trabajo.
 *   · líder             → ve lo de los conductores de ruta que el administrador puso en su grupo, y nada más.
 *   · administrador     → a los conductores que ya existían se la activa persona por persona.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { catalogosDe } from "../client/src/offline/precargaCatalogos";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, pool, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const SANO = ["si", "no", "no", "no", "no", "no", "no", "si"].map((respuesta) => ({ respuesta }));
const SQL_0256 = readFileSync(
  resolve(__dirname, "../migrations/0256_conductor_ruta_jornada_se_activa_por_persona.sql"),
  "utf8"
);

type Agente = ReturnType<typeof request.agent>;
interface Persona {
  ag: Agente;
  id: string;
  dni: string;
}

describe("«Mi jornada» del conductor de ruta (#811)", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let conductor: Persona;
  let otro: Persona;
  let antiguo: Persona;
  let lider: Persona;
  let otroLider: Persona;
  let plantillaId: number;
  let unidad: number;
  let otraUnidad: number;
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());

  const entrar = async (dni: string): Promise<Agente> => {
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return ag;
  };
  const persona = async (rol: string, nombre: string): Promise<Persona> => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    return { ag: await entrar(dni), id: alta.body.id as string, dni };
  };
  const fatiga = (quien: Agente, extra: object = {}) =>
    quien.post("/api/erp/fatiga").send({ licencia: "A-IIIb", respuestas: SANO, ...extra });
  const checklist = (quien: Agente, extra: object = {}) =>
    quien.post("/api/erp/checklists").send({
      plantilla_id: plantillaId,
      equipo_id: unidad,
      items: [{ descripcion: "Frenos", estado: "bien" }],
      ...extra,
    });
  const ids = async (quien: Agente, ruta: string) => {
    const r = await quien.get(ruta);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return (r.body.data as { id: number }[]).map((f) => Number(f.id));
  };
  const modulosDe = async (quien: Agente) => {
    const r = await quien.get("/api/auth/me");
    expect(r.status).toBe(200);
    return (r.body.usuario ?? r.body).modulosPermitidos as string[];
  };

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const encendidos = [
      "checklists",
      "fatiga",
      "iperc",
      "firmas",
      "ordenes_trabajo",
      "mantenimiento",
      "combustible",
      "viajes",
    ];
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: encendidos.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);

    conductor = await persona("conductor_ruta", "Ruta Uno");
    otro = await persona("conductor_ruta", "Ruta Dos");
    antiguo = await persona("conductor_ruta", "Ruta Antiguo");
    lider = await persona("leader_mina", "Líder Uno");
    otroLider = await persona("leader_mina2", "Líder Dos");
    // El que ya existía antes de esta entrega: solo Combustible y Viajes.
    await withTenant(tenantId, (c) =>
      c.query(
        `DELETE FROM usuario_modulos WHERE usuario_id = $1 AND modulo IN ('checklists','fatiga','firmas')`,
        [antiguo.id]
      )
    );
    antiguo.ag = await entrar(antiguo.dni);

    await withTenant(tenantId, async (c) => {
      const equipo = async (placa: string, dni: string | null) =>
        (
          await c.query<{ id: number }>(
            `INSERT INTO equipos (tenant_id, placa_codigo, tipo, conductor_dni)
             VALUES ($1,$2,'Tracto',$3) RETURNING id::int AS id`,
            [tenantId, placa, dni]
          )
        ).rows[0].id;
      unidad = await equipo("RUT-101", conductor.dni);
      otraUnidad = await equipo("RUT-202", null);
    });
    const formato = await admin.post("/api/erp/checklists/plantillas").send({
      nombre: "Pre-uso tracto",
      items: [{ descripcion: "Frenos", critica: true }],
      perfiles: ["conductor_ruta"],
    });
    expect(formato.status, JSON.stringify(formato.body)).toBe(201);
    plantillaId = formato.body.id;
    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${lider.id}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: conductor.id }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("el nuevo entra con fatiga y checklist, sin IPERC ni Órdenes de trabajo", async () => {
    const modulos = await modulosDe(conductor.ag);
    expect(modulos).toEqual(
      expect.arrayContaining(["combustible", "viajes", "checklists", "fatiga", "firmas"])
    );
    expect(modulos).not.toContain("iperc");
    expect(modulos).not.toContain("ordenes_trabajo");
    expect((await conductor.ag.get("/api/erp/iperc")).status).toBe(403);
    expect((await conductor.ag.get("/api/erp/ordenes_trabajo")).status).toBe(403);
  });

  it("llena su fatiga y su checklist con su unidad asignada, sin aviso", async () => {
    const mia = await conductor.ag.get("/api/erp/checklists/mi-unidad");
    expect(mia.body.data).toEqual({ equipo_id: unidad, placa_codigo: "RUT-101" });
    const f = await fatiga(conductor.ag, { equipo_id: unidad });
    expect(f.status, JSON.stringify(f.body)).toBe(201);
    expect(f.body.aviso_registro).toBeNull();
    const c = await checklist(conductor.ag);
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.aviso_registro ?? null).toBeNull();
  });

  it("con otra unidad deja el aviso; con una sin registrar, avisa a oficina", async () => {
    const f = await fatiga(conductor.ag, { equipo_id: otraUnidad, unidad_motivo: "Relevo" });
    expect(f.status, JSON.stringify(f.body)).toBe(201);
    expect(f.body.aviso_registro).toContain("RUT-101");
    const g = await fatiga(otro.ag, { activo_texto: "Tracto prestado" });
    expect(g.status, JSON.stringify(g.body)).toBe(201);
    expect(g.body.aviso_registro).toContain("Tracto prestado");
  });

  it("cada conductor ve solo lo suyo; el líder, lo de su grupo; el otro líder, nada", async () => {
    const suya = Number((await fatiga(conductor.ag, { equipo_id: unidad })).body.id);
    const ajena = Number((await fatiga(otro.ag, { equipo_id: otraUnidad })).body.id);
    const suyo = Number((await checklist(conductor.ag)).body.id);
    const ajeno = Number((await checklist(otro.ag, { equipo_id: otraUnidad })).body.id);
    const F = "/api/erp/fatiga?pageSize=50";
    const C = "/api/erp/checklists?pageSize=50";

    for (const quien of [conductor.ag, lider.ag]) {
      expect(await ids(quien, F)).toContain(suya);
      expect(await ids(quien, F)).not.toContain(ajena);
      expect(await ids(quien, C)).toContain(suyo);
      expect(await ids(quien, C)).not.toContain(ajeno);
    }
    expect(await ids(otroLider.ag, F)).toEqual([]);
    expect(await ids(otroLider.ag, C)).toEqual([]);
    // Tampoco abriendo el registro ajeno por su número.
    expect((await conductor.ag.get(`/api/erp/fatiga/${ajena}`)).status).toBe(404);
    expect((await conductor.ag.get(`/api/erp/checklists/${ajeno}`)).status).toBe(404);
  });

  it("el resumen de la jornada trae solo la suya", async () => {
    const r = await conductor.ag.get(`/api/erp/jornada?fecha=${hoy}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((r.body.data as { usuario_id: string }[]).map((f) => f.usuario_id)).toEqual([
      conductor.id,
    ]);
  });

  it("una falla crítica detiene la unidad y crea la orden para oficina", async () => {
    const contar = async () => (await ids(admin, "/api/erp/ordenes_trabajo?pageSize=50")).length;
    const antes = await contar();
    const c = await checklist(conductor.ag, {
      items: [{ descripcion: "Frenos", estado: "malo", observacion: "No frena" }],
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.resultado).toBe("no_apta");
    expect(await contar()).toBe(antes + 1);
  });

  it("no arma formatos ni autoriza salidas", async () => {
    const nuevo = await conductor.ag
      .post("/api/erp/checklists/plantillas")
      .send({ nombre: "Mío", items: [{ descripcion: "Luces" }] });
    expect(nuevo.status).toBe(403);
    const c = await checklist(conductor.ag);
    const salida = await conductor.ag
      .patch(`/api/erp/checklists/${c.body.id}/salida`)
      .send({ decision: "autorizada" });
    expect([400, 403]).toContain(salida.status);
  });

  it("el que ya existía no la recibe solo; el administrador se la activa", async () => {
    expect(await modulosDe(antiguo.ag)).not.toContain("checklists");
    expect((await fatiga(antiguo.ag)).status).toBe(403);
    expect((await checklist(antiguo.ag)).status).toBe(403);

    const { body } = await admin.get(`/api/erp/usuarios/${antiguo.id}/permisos`);
    const cambio = await admin.put(`/api/erp/usuarios/${antiguo.id}/permisos`).send({
      modulos: (body.modulos as { modulo: string }[]).map((m) =>
        ["checklists", "fatiga", "firmas"].includes(m.modulo)
          ? { ...m, asignado: true, nivel: "operar" }
          : m
      ),
      motivo: "Empieza a llenar su jornada",
    });
    expect(cambio.status, JSON.stringify(cambio.body)).toBe(200);
    antiguo.ag = await entrar(antiguo.dni);
    expect(await modulosDe(antiguo.ag)).toEqual(expect.arrayContaining(["checklists", "fatiga"]));
    expect((await fatiga(antiguo.ag)).status).toBe(201);
    expect((await checklist(antiguo.ag)).status).toBe(201);
  });

  it("la migración 0256 quita lo guardado que no se veía, solo a los conductores de ruta", async () => {
    // Sobre copias temporales: la migración real no se vuelve a correr contra las tablas de verdad.
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        `CREATE TEMP TABLE usuario_modulos (LIKE public.usuario_modulos INCLUDING ALL) ON COMMIT DROP`
      );
      await c.query(`CREATE TEMP TABLE usuarios (id uuid PRIMARY KEY, rol text) ON COMMIT DROP`);
      await c.query(`INSERT INTO usuarios VALUES ($1,'conductor_ruta'), ($2,'leader_mina')`, [
        antiguo.id,
        lider.id,
      ]);
      await c.query(
        `INSERT INTO usuario_modulos (usuario_id, modulo)
         SELECT u.id, m::modulo_erp FROM usuarios u,
                unnest(ARRAY['combustible','viajes','checklists','fatiga','iperc']) m`
      );
      await c.query(SQL_0256);
      const quedan = await c.query<{ rol: string; modulos: string[] }>(
        `SELECT u.rol, array_agg(um.modulo::text ORDER BY um.modulo::text) AS modulos
           FROM usuarios u JOIN usuario_modulos um ON um.usuario_id = u.id GROUP BY u.rol ORDER BY u.rol`
      );
      expect(quedan.rows).toEqual([
        { rol: "conductor_ruta", modulos: ["combustible", "iperc", "viajes"] },
        { rol: "leader_mina", modulos: ["checklists", "combustible", "fatiga", "iperc", "viajes"] },
      ]);
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
  });
});

describe("lo que se guarda en el teléfono al entrar con señal", () => {
  const FORMATOS = "/api/erp/checklists/plantillas?page=1&pageSize=50";
  const UNIDADES = "/api/erp/checklists/unidades";
  const COMBUSTIBLE = "/api/erp/combustible/tanquetas/formulario";

  it("el conductor de ruta con Checklists baja también los formatos y las unidades", () => {
    const urls = catalogosDe({
      rol: "conductor_ruta",
      modulosPermitidos: ["combustible", "viajes", "checklists", "fatiga"],
    });
    expect(urls).toEqual(expect.arrayContaining([COMBUSTIBLE, FORMATOS, UNIDADES]));
  });

  it("sin Combustible, solo lo de su jornada; sin Checklists, lo mismo que hoy", () => {
    expect(catalogosDe({ rol: "conductor_ruta", modulosPermitidos: ["checklists"] })).toEqual([
      FORMATOS,
      UNIDADES,
    ]);
    const sin = catalogosDe({ rol: "conductor_ruta", modulosPermitidos: ["combustible"] });
    expect(sin).toContain(COMBUSTIBLE);
    expect(sin).not.toContain(FORMATOS);
  });

  it("el conductor de mina baja su checklist y las tareas del IPERC, según sus módulos", () => {
    const de = (...modulosPermitidos: string[]) =>
      catalogosDe({ rol: "conductor_mina", modulosPermitidos });
    expect(de("checklists", "iperc")).toEqual([FORMATOS, UNIDADES, "/api/erp/iperc/para-llenar"]);
    expect(de("checklists")).toEqual([FORMATOS, UNIDADES]);
    expect(de("combustible")).not.toContain(FORMATOS);
  });

  it("los dos líderes de mina bajan su checklist y las tareas del IPERC, según sus módulos (#785)", () => {
    for (const rol of ["leader_mina", "leader_mina2"] as const) {
      const de = (...modulosPermitidos: string[]) => catalogosDe({ rol, modulosPermitidos });
      expect(de("checklists", "fatiga", "iperc", "mantenimiento")).toEqual([
        FORMATOS,
        UNIDADES,
        "/api/erp/iperc/para-llenar",
      ]);
      expect(de("iperc")).toEqual(["/api/erp/iperc/para-llenar"]);
      expect(de("checklists")).toEqual([FORMATOS, UNIDADES]);
      expect(de("mantenimiento")).toEqual([]);
    }
  });

  it("los demás perfiles bajan lo mismo que antes", () => {
    expect(catalogosDe({ rol: "grifero", modulosPermitidos: ["checklists"] })).toEqual([]);
    expect(catalogosDe({ rol: "admin", modulosPermitidos: ["combustible"] })).toEqual([]);
  });
});
