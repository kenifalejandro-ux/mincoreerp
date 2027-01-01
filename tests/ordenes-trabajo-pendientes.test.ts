/** Lo que una orden espera de la gente de mina («Mi jornada»): la firma de quien llenó el checklist y, del líder, la
 *  recepción, pasarla al jefe y liberar la unidad. Cada uno ve solo lo suyo y solo lo que de verdad le falta. */
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { app, borrarTenantDePrueba, crearTenantDePrueba, dniUnico, idUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";
const CK = "/api/erp/checklists";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;
interface Fila {
  id: number;
  activo_texto: string;
  por_recibir: boolean;
  firme: boolean;
  conductor_firmo: boolean;
  por_liberar: boolean;
  conductor_nombre: string | null;
}

describe("Órdenes que esperan a la gente de mina", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let conductor: Agente;
  let otroConductor: Agente;
  let lider: Agente;
  let lider2: Agente;
  let liderAjeno: Agente;
  let jefe: Agente;
  let plantillaId: number;

  const TODOS = ["ordenes_trabajo", "mantenimiento", "checklists", "firmas"];
  const modulos = async (lista: string[]) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: lista.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const alta = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const r = await admin.post("/api/erp/usuarios").send({ nombre, dni, password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: r.body.id as string };
  };
  const config = async (data: object) => {
    const r = await admin.put("/api/erp/mantenimiento/config").send(data);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  /** Un checklist con una falla crítica: devuelve la orden que nace. */
  const falla = async (quien: Agente = conductor) => {
    const unidad = idUnico("VQ");
    const r = await quien.post(CK).send({
      plantilla_id: plantillaId,
      activo_texto: unidad,
      items: [{ descripcion: "Frenos", estado: "malo" }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const orden = (await admin.get(OT)).body.data.find((o: { titulo: string }) =>
      o.titulo.includes(unidad)
    );
    return Number(orden.id);
  };
  const firmar = async (quien: Agente, tipo: string, id: number) => {
    const r = await quien
      .post(`/api/erp/firmas/registros/${tipo}/${id}/dibujada`)
      .set("Origin", "http://localhost:5173")
      .send({ firmaPng: PNG });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const leer = async (quien: Agente, lista: "por-firmar" | "por-confirmar") => {
    const r = await quien.get(`${OT}/${lista}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.data as Fila[];
  };
  const ids = async (quien: Agente, lista: "por-firmar" | "por-confirmar") =>
    (await leer(quien, lista)).map((o) => Number(o.id));
  const laOrden = async (quien: Agente, id: number) =>
    (await leer(quien, "por-confirmar")).find((o) => Number(o.id) === id);
  const pasar = (quien: Agente, id: number) => quien.patch(`${OT}/${id}/pasar-al-jefe`);
  const estado = async (id: number, nuevo: string) => {
    const r = await jefe.patch(`${OT}/${id}/estado`).send({ estado: nuevo });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    await modulos(TODOS);
    admin = request.agent(app);
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    const c = await alta("conductor_mina", "Conductor Uno");
    conductor = c.ag;
    otroConductor = (await alta("conductor_mina", "Conductor Dos")).ag;
    const l = await alta("leader_mina", "Líder Uno");
    const l2 = await alta("leader_mina2", "Líder Dos");
    lider = l.ag;
    lider2 = l2.ag;
    liderAjeno = (await alta("leader_mina", "Líder Sin Equipo")).ag;
    jefe = (await alta("jefe_mantenimiento", "Jefe Uno")).ag;
    for (const id of [l.id, l2.id]) {
      const r = await admin
        .put(`/api/erp/mantenimiento/lideres/${id}/alcance`)
        .send({ reglas: [{ tipo: "persona", id: c.id }] });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const plantilla = await admin
      .post(`${CK}/plantillas`)
      .send({ nombre: idUnico("Pre-uso"), items: [{ descripcion: "Frenos", critica: true }] });
    expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
    plantillaId = Number(plantilla.body.id);
  }, 120_000);

  beforeEach(async () => {
    await config({ recepcion_ot_falla: "sin_pasos", exige_liberacion: false });
  });

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  }, 60_000);

  it("con la regla apagada no se le pide nada a nadie", async () => {
    const id = await falla();
    expect(await ids(conductor, "por-firmar")).not.toContain(id);
    expect(await laOrden(lider, id)).toBeUndefined();
  });

  it("modo líder: cada firma quita lo suyo y la orden sale al pasarla", async () => {
    await config({ recepcion_ot_falla: "lider" });
    const id = await falla();
    expect(await ids(conductor, "por-firmar")).toContain(id);
    expect(await laOrden(lider, id)).toMatchObject({
      por_recibir: true,
      firme: false,
      conductor_firmo: false,
      por_liberar: false,
      conductor_nombre: "Conductor Uno",
    });
    expect(await laOrden(lider2, id)).toMatchObject({ por_recibir: true });
    // Ni otro conductor ni un líder de otro equipo.
    expect(await ids(otroConductor, "por-firmar")).not.toContain(id);
    expect(await laOrden(liderAjeno, id)).toBeUndefined();

    await firmar(lider, "ot_recepcion", id);
    expect(await laOrden(lider, id)).toMatchObject({ firme: true, conductor_firmo: false });
    // Cada líder firma por su cuenta: lo que firmó uno no cuenta como del otro.
    expect(await laOrden(lider2, id)).toMatchObject({ firme: false });

    // La firma de otra persona no vale por la de quien llenó el checklist.
    await firmar(otroConductor, "ot_confirmacion_conductor", id);
    expect(await ids(conductor, "por-firmar")).toContain(id);
    expect(await laOrden(lider, id)).toMatchObject({ conductor_firmo: false });

    await firmar(conductor, "ot_confirmacion_conductor", id);
    expect(await ids(conductor, "por-firmar")).not.toContain(id);
    expect(await laOrden(lider, id)).toMatchObject({ firme: true, conductor_firmo: true });

    expect((await pasar(lider, id)).status).toBe(200);
    expect(await laOrden(lider, id)).toBeUndefined();
    expect(await laOrden(lider2, id)).toBeUndefined();
  });

  it("los pasos dicen si este líder ya firmó, para no ofrecerle firmar otra vez", async () => {
    await config({ recepcion_ot_falla: "lider" });
    const id = await falla();
    const firme = async (quien: Agente) =>
      (await quien.get(`${OT}/${id}/pasos`)).body.pasos.firme_recepcion;
    expect(await firme(lider)).toBe(false);
    await firmar(lider, "ot_recepcion", id);
    expect(await firme(lider)).toBe(true);
    expect(await firme(lider2)).toBe(false);
  });

  it("modo jefe: solo firma el conductor", async () => {
    await config({ recepcion_ot_falla: "jefe" });
    const id = await falla();
    expect(await ids(conductor, "por-firmar")).toContain(id);
    expect(await laOrden(lider, id)).toBeUndefined();
  });

  it("el líder que llenó su propio checklist firma también como quien lo llenó", async () => {
    await config({ recepcion_ot_falla: "lider" });
    const id = await falla(lider);
    expect(await ids(lider, "por-firmar")).toContain(id);
    expect(await laOrden(lider, id)).toMatchObject({ por_recibir: true });
    expect(await ids(lider2, "por-firmar")).not.toContain(id);
  });

  it("una orden cancelada ya no espera a nadie", async () => {
    await config({ recepcion_ot_falla: "lider" });
    const id = await falla();
    await estado(id, "cancelada");
    expect(await ids(conductor, "por-firmar")).not.toContain(id);
    expect(await laOrden(lider, id)).toBeUndefined();
  });

  it("la unidad se libera solo después de cerrar la orden, y va primero en la lista", async () => {
    await config({ recepcion_ot_falla: "lider", exige_liberacion: true });
    const antes = await falla();
    const id = await falla();
    await firmar(conductor, "ot_confirmacion_conductor", id);
    await estado(id, "en_progreso");
    expect(await laOrden(lider, id)).toMatchObject({ por_liberar: false });
    await estado(id, "completada");
    expect(await laOrden(lider, id)).toMatchObject({ por_liberar: true, por_recibir: true });
    const orden = await ids(lider, "por-confirmar");
    expect(orden.indexOf(id)).toBeLessThan(orden.indexOf(antes));

    expect((await liderAjeno.patch(`${OT}/${id}/liberar-unidad`)).status).toBe(404);
    expect((await lider.patch(`${OT}/${id}/liberar-unidad`)).status).toBe(200);
    // Falta todavía pasarla al jefe: sigue en la lista solo por eso.
    expect(await laOrden(lider, id)).toMatchObject({ por_liberar: false, por_recibir: true });
  });

  it("la lista del líder es solo de los líderes", async () => {
    for (const quien of [conductor, jefe, admin]) {
      expect((await quien.get(`${OT}/por-confirmar`)).status).toBe(403);
    }
  });

  it("las firmas de una orden se avisan en vivo", async () => {
    await config({ recepcion_ot_falla: "lider" });
    const id = await falla();
    await firmar(lider, "ot_recepcion", id);
    await firmar(conductor, "ot_confirmacion_conductor", id);
    const avisos = await withTenant(tenantId, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real
          WHERE tenant_id = $1 AND tipo = 'ordenes_trabajo.firmada' AND payload->>'ordenTrabajoId' = $2`,
        [tenantId, String(id)]
      )
    );
    expect(avisos.rows).toHaveLength(2);
  });

  it("sin Firmas o sin Mantenimiento en la empresa no se reclama ninguna firma", async () => {
    await config({ recepcion_ot_falla: "lider" });
    const id = await falla();
    try {
      for (const falta of ["firmas", "mantenimiento"]) {
        await modulos(TODOS.filter((m) => m !== falta));
        expect(await ids(conductor, "por-firmar"), falta).toEqual([]);
        expect(await laOrden(lider, id), falta).toBeUndefined();
      }
    } finally {
      await modulos(TODOS);
    }
  });
});
