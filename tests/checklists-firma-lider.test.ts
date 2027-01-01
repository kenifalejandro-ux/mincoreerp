/** tests/checklists-firma-lider.test.ts
 *
 * La firma del líder de mina en el checklist de su conductor (acordado el 2026-12-08), con la firma digital de siempre
 * (tipo `checklist_lider`).
 *  · La piden los checklists de conductores de mina, con o sin fallas; los de otros perfiles, no.
 *  · El líder ve como pendientes los de su gente de la última semana; los ajenos no le aparecen.
 *  · Cuenta solo la firma de un líder. No cambia la salida de la unidad.
 *  · La ven el conductor, SSOMA y el administrador; sale en el PDF. Sin el módulo de firmas no se pide nada.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const PASSWORD = "ClaveDePrueba123";
const CK = "/api/erp/checklists";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Persona = { ag: Agente; id: string };
type Fila = {
  id: number;
  salida: string | null;
  pide_firma_lider: boolean;
  firma_lider: { firmado_en: string; por_nombre: string } | null;
};

describe("Firma del líder en el checklist de su conductor de mina", () => {
  let a: Empresa;
  let sinFirmas: Empresa;
  let admin: Agente;
  let adminSin: Agente;
  let lider: Persona;
  let lider2: Persona;
  let conductor: Persona;
  let ajeno: Persona;
  let deRuta: Persona;
  let ssoma: Persona;
  let plantillaId: number;

  const habilitar = async (e: Empresa, modulos: string[]) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: modulos.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const entrar = async (e: Empresa, quien: object) => {
    const ag = request.agent(app);
    const r = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, password: PASSWORD, ...quien });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return ag;
  };
  const persona = async (
    rol: string,
    nombre: string,
    e = a,
    conAdmin = admin
  ): Promise<Persona> => {
    const dni = dniUnico();
    const alta = await conAdmin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    return { ag: await entrar(e, { identificador: dni }), id: alta.body.id as string };
  };
  const formato = async (quien: Agente) => {
    const r = await quien.post(`${CK}/plantillas`).send({
      nombre: idUnico("Pre-uso"),
      items: [
        { descripcion: "Luces", critica: false },
        { descripcion: "Frenos", critica: true },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };
  const llenar = async (
    quien: Agente,
    { luces = "bien", frenos = "bien" } = {},
    plantilla = plantillaId
  ) => {
    const r = await quien.post(CK).send({
      plantilla_id: plantilla,
      activo_texto: idUnico("Unidad"),
      items: [
        { descripcion: "Luces", estado: luces },
        { descripcion: "Frenos", estado: frenos },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return Number(r.body.id);
  };
  const firmar = async (quien: Agente, id: number, espera = 201) => {
    const r = await quien
      .post(`/api/erp/firmas/registros/checklist_lider/${id}/dibujada`)
      .set("Origin", "http://localhost:5173")
      .send({ firmaPng: PNG });
    expect(r.status, JSON.stringify(r.body)).toBe(espera);
  };
  const detalle = async (quien: Agente, id: number) =>
    (await quien.get(`${CK}/${id}`)).body as Fila;
  const pendientes = async (quien: Agente, extra = "") =>
    ((await quien.get(`${CK}?pageSize=100&firma_lider=pendiente${extra}`)).body.data as Fila[]).map(
      (f) => f.id
    );
  const sinFirmar = async (quien: Agente) =>
    (await quien.get(`${CK}/hoy`)).body.sin_firma_lider as number;
  const pdf = async (quien: Agente, id: number) => {
    const r = await quien
      .get(`${CK}/${id}/pdf`)
      .buffer(true)
      .parse(((res: NodeJS.ReadableStream, cb: (e: null, b: Buffer) => void) => {
        const partes: Buffer[] = [];
        res.on("data", (p: Buffer) => partes.push(p));
        res.on("end", () => cb(null, Buffer.concat(partes)));
      }) as never);
    expect(r.status).toBe(200);
    return (r.body as Buffer).toString("latin1");
  };

  beforeAll(async () => {
    [a, sinFirmas] = await Promise.all([
      crearTenantDePrueba(PASSWORD),
      crearTenantDePrueba(PASSWORD),
    ]);
    await habilitar(a, ["mantenimiento", "checklists", "firmas"]);
    await habilitar(sinFirmas, ["mantenimiento", "checklists"]);
    admin = await entrar(a, { email: a.usuario.email });
    adminSin = await entrar(sinFirmas, { email: sinFirmas.usuario.email });
    lider = await persona("leader_mina", "Líder Uno");
    lider2 = await persona("leader_mina2", "Líder Dos");
    conductor = await persona("conductor_mina", "Conductor Uno");
    ajeno = await persona("conductor_mina", "Conductor Ajeno");
    deRuta = await persona("conductor_ruta", "Conductor de Ruta");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");
    for (const [l, gente] of [
      [lider, [conductor, deRuta]],
      [lider2, [conductor]],
    ] as const) {
      const r = await admin
        .put(`/api/erp/mantenimiento/lideres/${l.id}/alcance`)
        .send({ reglas: gente.map((g) => ({ tipo: "persona", id: g.id })) });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    plantillaId = await formato(admin);
  }, 180_000);

  afterAll(async () => {
    await borrarTenantDePrueba(a.tenant.id);
    await borrarTenantDePrueba(sinFirmas.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("le llegan los de su conductor de mina, con o sin fallas; lo ajeno, lo de ruta y lo suyo no", async () => {
    const limpio = await llenar(conductor.ag);
    const conFalla = await llenar(conductor.ag, { luces: "malo" });
    const noApta = await llenar(conductor.ag, { frenos: "malo" });
    const otros = [await llenar(ajeno.ag), await llenar(deRuta.ag), await llenar(lider.ag)];

    for (const l of [lider, lider2]) {
      const p = await pendientes(l.ag);
      expect(p).toEqual(expect.arrayContaining([limpio, conFalla, noApta]));
      for (const id of otros) expect(p).not.toContain(id);
    }
    // El que espera la decisión de salida se firma al decidir: la pantalla lo pide aparte.
    const resueltos = await pendientes(lider.ag, "&salida=resuelta");
    expect(resueltos).toEqual(expect.arrayContaining([limpio, noApta]));
    expect(resueltos).not.toContain(conFalla);
    expect((await detalle(admin, otros[1])).pide_firma_lider).toBe(false);
  });

  it("firma: sale de pendientes de los dos líderes y lo ven el conductor, SSOMA y el administrador", async () => {
    const id = await llenar(conductor.ag);
    const antes = await sinFirmar(lider.ag);
    expect(await detalle(conductor.ag, id)).toMatchObject({
      pide_firma_lider: true,
      firma_lider: null,
    });

    await firmar(lider.ag, id);

    expect(await sinFirmar(lider.ag)).toBe(antes - 1);
    expect(await pendientes(lider.ag)).not.toContain(id);
    expect(await pendientes(lider2.ag)).not.toContain(id);
    for (const quien of [conductor.ag, ssoma.ag, admin]) {
      const c = await detalle(quien, id);
      expect(c.firma_lider?.por_nombre).toBe("Líder Uno");
      expect(c.firma_lider?.firmado_en).toBeTruthy();
    }
    // El conductor se entera sin recargar.
    const avisos = await withTenant(a.tenant.id, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real
          WHERE tenant_id = $1 AND tipo = 'checklists.firmado' AND payload->>'checklistId' = $2`,
        [a.tenant.id, String(id)]
      )
    );
    expect(avisos.rows).toHaveLength(1);
  });

  it("la firma de quien no es líder no cuenta; la de un líder en lo que no le toca, tampoco", async () => {
    const id = await llenar(conductor.ag);
    for (const quien of [conductor.ag, ssoma.ag, admin]) await firmar(quien, id);
    expect((await detalle(admin, id)).firma_lider).toBeNull();
    expect(await pendientes(lider.ag)).toContain(id);

    const delLider = await llenar(lider.ag);
    await firmar(lider2.ag, delLider, 404);
    expect((await detalle(admin, delLider)).firma_lider).toBeNull();
  });

  it("un líder no puede firmar el checklist de un conductor de otro equipo", async () => {
    const id = await llenar(ajeno.ag);
    for (const l of [lider, lider2]) await firmar(l.ag, id, 404);
    expect((await detalle(admin, id)).firma_lider).toBeNull();
    // No es «prohibido siempre»: con ese conductor en su equipo, sí.
    const alcance = (reglas: object[]) =>
      admin.put(`/api/erp/mantenimiento/lideres/${lider2.id}/alcance`).send({ reglas });
    const suyos = [{ tipo: "persona", id: conductor.id }];
    expect((await alcance([...suyos, { tipo: "persona", id: ajeno.id }])).status).toBe(200);
    await firmar(lider2.ag, id);
    // Y al salir de su equipo, la firma que ya dio sigue valiendo.
    expect((await alcance(suyos)).status).toBe(200);
    expect((await detalle(admin, id)).firma_lider?.por_nombre).toBe("Líder Dos");
  });

  it("es una constancia: firmar no cambia la salida, y decidir la salida no firma por él", async () => {
    const id = await llenar(conductor.ag, { luces: "malo" });
    await firmar(lider.ag, id);
    expect(await detalle(admin, id)).toMatchObject({ salida: "por_autorizar" });

    const otro = await llenar(conductor.ag, { luces: "malo" });
    const r = await lider.ag
      .patch(`${CK}/${otro}/salida`)
      .send({ autoriza: true, motivo: "Se cambia al volver" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await detalle(admin, otro)).toMatchObject({ salida: "autorizada", firma_lider: null });
    expect(await pendientes(lider.ag, "&salida=resuelta")).toContain(otro);
  });

  it("lo de hace más de una semana no se reclama, pero se puede firmar", async () => {
    // Metido directo: mover la fecha de uno ya guardado lo impide su partición.
    const viejo = (
      await withTenant(a.tenant.id, (c) =>
        c.query<{ id: number }>(
          `INSERT INTO checklists (tenant_id, activo_texto, plantilla_id, usuario_id, resultado, creado_en)
           VALUES ($1, 'Unidad vieja', $2, $3, 'bien', now() - interval '10 days') RETURNING id::int AS id`,
          [a.tenant.id, plantillaId, conductor.id]
        )
      )
    ).rows[0].id;
    expect(await pendientes(lider.ag)).not.toContain(viejo);
    await firmar(lider.ag, viejo);
    expect((await detalle(admin, viejo)).firma_lider?.por_nombre).toBe("Líder Uno");
  });

  it("solo el líder ve la cuenta de lo que le falta firmar", async () => {
    expect(await sinFirmar(lider.ag)).toBe((await pendientes(lider.ag)).length);
    for (const quien of [admin, ssoma.ag, conductor.ag]) {
      expect(await sinFirmar(quien)).toBeUndefined();
    }
  });

  it("el PDF lleva el trazo del líder cuando firmó; una imagen dañada no lo deja sin PDF", async () => {
    const id = await llenar(conductor.ag);
    expect(await pdf(admin, id)).not.toContain("/Subtype /Image");
    await firmar(lider.ag, id);
    expect(await pdf(admin, id)).toContain("/Subtype /Image");

    await withTenant(a.tenant.id, (c) =>
      c.query(
        `INSERT INTO firmas_registros (tenant_id, registro_tipo, registro_id, usuario_id, usuario_nombre, usuario_email,
                                       metodo, evidencia, firmado_en)
         SELECT $1, 'checklist_lider', $2, id, nombre, email, 'dibujada',
                '{"firmaPng":"data:image/png;base64,iVBORw0KGgoAAAAN"}'::jsonb, now() - interval '1 hour'
           FROM usuarios WHERE tenant_id = $1 AND id = $3`,
        [a.tenant.id, String(id), lider2.id]
      )
    );
    const danado = await pdf(admin, id);
    expect(danado.startsWith("%PDF-")).toBe(true);
    expect(danado).not.toContain("/Subtype /Image");
  });

  it("una empresa sin el módulo de firmas no pide nada", async () => {
    const l = await persona("leader_mina", "Líder", sinFirmas, adminSin);
    const c = await persona("conductor_mina", "Conductor", sinFirmas, adminSin);
    await adminSin
      .put(`/api/erp/mantenimiento/lideres/${l.id}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: c.id }] });
    const id = await llenar(c.ag, {}, await formato(adminSin));
    expect(await detalle(l.ag, id)).toMatchObject({ pide_firma_lider: false, firma_lider: null });
    expect(await pendientes(l.ag)).toEqual([]);
    expect(await sinFirmar(l.ag)).toBe(0);
  });
});
