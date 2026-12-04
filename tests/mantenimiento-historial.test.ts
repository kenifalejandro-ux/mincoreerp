/** tests/mantenimiento-historial.test.ts
 *
 * Historial diario de mantenimiento (M13, PR1): la foto por unidad y día (`guardarFotoDelDia`). Lo básico; los
 * ataques los agrega QA.
 *
 * 1. Solo Mantenimiento: una fila por unidad con tipo, área, propiedad, estado y preventivo; las horas van en null.
 * 2. Con Órdenes de trabajo: horas perdidas del día (una orden que cruza la medianoche se reparte; la cancelada
 *    no cuenta; el día sin órdenes da 0).
 * 3. Repetir el día no duplica ni pisa lo guardado; una unidad nueva sí entra.
 * 4. Una unidad quitada o con otra área después no cambia su foto.
 * 5. Un día que no llegó se rechaza.
 * 6. Otra empresa no ve nada y no se puede escribir en nombre de otra (RLS). */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { guardarFotoDelDia } from "../src/modules/mantenimiento/mantenimiento.historial";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const R = "/api/erp/mantenimiento";
const OT = "/api/erp/ordenes_trabajo";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;
interface Fila {
  equipo_id: number;
  tipo: string;
  area_id: number | null;
  propiedad: string;
  estado_unidad: string;
  estado_preventivo: string | null;
  horas_perdidas: string | null;
}

describe("Historial diario de Mantenimiento (M13)", () => {
  const empresas: Empresa[] = [];
  let conOrdenes: Empresa; // Mantenimiento + Órdenes
  let solo: Empresa; // solo Mantenimiento
  let otra: Empresa; // igual que `conOrdenes`
  let adminOrdenes: Agente;
  let adminSolo: Agente;
  let ayer: string; // YYYY-MM-DD en Lima
  let anteayer: string;

  const modulos = async (e: Empresa, lista: string[]) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: lista.includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const entrar = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  const nueva = async (lista: string[]) => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    await modulos(e, lista);
    return e;
  };
  const sql = (e: Empresa, texto: string, params: unknown[] = []) =>
    withTenant(e.tenant.id, (c) => c.query(texto, params));
  const foto = (e: Empresa, fecha: string, ordenes: boolean) =>
    withTenant(e.tenant.id, (c) =>
      guardarFotoDelDia(c, e.tenant.id, fecha, { conOrdenes: ordenes, conChecklists: false })
    );
  const filas = async (e: Empresa, fecha: string) =>
    (
      await sql(
        e,
        `SELECT equipo_id, tipo, area_id, propiedad, estado_unidad, estado_preventivo, horas_perdidas
           FROM mantenimiento_historial_diario WHERE fecha = $1::date ORDER BY equipo_id`,
        [fecha]
      )
    ).rows as Fila[];
  const equipo = async (ag: Agente, extra: object = {}) => {
    const r = await ag
      .post(`${R}/equipos`)
      .send({ placa_codigo: `H-${randomUUID().slice(0, 6)}`, tipo: "Volquete", ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  /** Una orden correctiva ya cerrada, con la hora de Lima de su inicio y su cierre en un día dado. */
  const correctiva = async (
    e: Empresa,
    ag: Agente,
    equipoId: number,
    desde: string,
    hasta: string,
    estado = "completada"
  ) => {
    const r = await ag.post(OT).send({
      equipo_id: equipoId,
      titulo: `Falla ${randomUUID().slice(0, 6)}`,
      tipo: "correctivo",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await sql(
      e,
      `UPDATE ordenes_trabajo SET estado = $2::text, creado_en = $3::timestamp AT TIME ZONE 'America/Lima',
              fecha_cierre = $4::timestamp AT TIME ZONE 'America/Lima' WHERE id = $1`,
      [r.body.id, estado, desde, hasta]
    );
  };

  beforeAll(async () => {
    conOrdenes = await nueva(["mantenimiento", "ordenes_trabajo"]);
    solo = await nueva(["mantenimiento"]);
    otra = await nueva(["mantenimiento", "ordenes_trabajo"]);
    adminOrdenes = await entrar(conOrdenes);
    adminSolo = await entrar(solo);
    const d = await sql(
      conOrdenes,
      `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date - 1, 'YYYY-MM-DD') AS ayer,
              to_char((now() AT TIME ZONE 'America/Lima')::date - 2, 'YYYY-MM-DD') AS anteayer`
    );
    ({ ayer, anteayer } = d.rows[0]);
  }, 90_000);

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("solo Mantenimiento: una fila por unidad con su tipo, área, propiedad, estado y preventivo; horas en null", async () => {
    const area = await adminSolo
      .post(`${R}/areas`)
      .send({ nombre: `Taller ${randomUUID().slice(0, 4)}` });
    expect(area.status, JSON.stringify(area.body)).toBe(201);
    const conPlan = await equipo(adminSolo, {
      tipo: "Cargador",
      lectura: 1230,
      area_id: area.body.id,
      propiedad: "alquilada",
    });
    const sinPlan = await equipo(adminSolo, { tipo: "Camioneta" });
    const plan = await adminSolo.post(`${R}/planes`).send({
      tipo_equipo: "Cargador",
      medida: "horometro",
      intervalo: 250,
      ciclo: [1, 2, 1, 3],
      niveles: {
        "1": { tareas: ["Aceite"] },
        "2": { tareas: ["Frenos"] },
        "3": { tareas: ["Correa"] },
      },
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(201);
    const s = await adminSolo.post(`${R}/preventivo/servicios`).send({
      cliente_uuid: randomUUID(),
      equipo_id: conPlan,
      nivel: 1,
      lectura: 1000,
      hecho_en: "2026-01-10T12:00:00Z",
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);

    expect(await foto(solo, ayer, false)).toEqual({ guardadas: 2 });
    const f = await filas(solo, ayer);
    expect(f.find((x) => x.equipo_id === conPlan)).toMatchObject({
      tipo: "Cargador",
      area_id: area.body.id,
      propiedad: "alquilada",
      estado_unidad: "operativa",
      estado_preventivo: "proximo",
      horas_perdidas: null,
    });
    expect(f.find((x) => x.equipo_id === sinPlan)).toMatchObject({
      tipo: "Camioneta",
      area_id: null,
      propiedad: "propia",
      estado_preventivo: null,
      horas_perdidas: null,
    });
  });

  it("con Órdenes: horas perdidas del día; la que cruza la medianoche se reparte y la cancelada no cuenta", async () => {
    const a = await equipo(adminOrdenes);
    const b = await equipo(adminOrdenes);
    const sinFallas = await equipo(adminOrdenes);
    await correctiva(conOrdenes, adminOrdenes, a, `${ayer} 10:00`, `${ayer} 14:00`);
    // Empieza anteayer 22:00 y cierra ayer 02:00: 2 h son de anteayer y 2 h de ayer.
    await correctiva(conOrdenes, adminOrdenes, b, `${anteayer} 22:00`, `${ayer} 02:00`);
    await correctiva(
      conOrdenes,
      adminOrdenes,
      sinFallas,
      `${ayer} 08:00`,
      `${ayer} 20:00`,
      "cancelada"
    );

    await foto(conOrdenes, ayer, true);
    await foto(conOrdenes, anteayer, true);
    const horas = async (dia: string, id: number) =>
      Number((await filas(conOrdenes, dia)).find((x) => x.equipo_id === id)?.horas_perdidas);
    expect(await horas(ayer, a)).toBe(4);
    expect(await horas(ayer, b)).toBe(2);
    expect(await horas(anteayer, b)).toBe(2);
    expect(await horas(anteayer, a)).toBe(0);
    expect(await horas(ayer, sinFallas)).toBe(0);
  });

  it("repetir el día no duplica ni pisa lo guardado, pero una unidad nueva sí entra", async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    await modulos(e, ["mantenimiento"]);
    const ag = await entrar(e);
    const uno = await equipo(ag, { tipo: "Original" });
    expect(await foto(e, ayer, false)).toEqual({ guardadas: 1 });
    expect(await foto(e, ayer, false)).toEqual({ guardadas: 0 });

    // Después cambia el tipo y llega otra unidad: la foto vieja queda, la nueva se suma.
    await sql(e, "UPDATE equipos SET tipo = 'Cambiado' WHERE id = $1", [uno]);
    const dos = await equipo(ag);
    expect(await foto(e, ayer, false)).toEqual({ guardadas: 1 });
    const f = await filas(e, ayer);
    expect(f).toHaveLength(2);
    expect(f.find((x) => x.equipo_id === uno)?.tipo).toBe("Original");
    expect(f.find((x) => x.equipo_id === dos)).toBeTruthy();
  });

  it("una unidad quitada después conserva su foto; el día siguiente ya no la trae", async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    await modulos(e, ["mantenimiento"]);
    const ag = await entrar(e);
    const id = await equipo(ag);
    await foto(e, anteayer, false);
    await sql(e, "UPDATE equipos SET activo = false WHERE id = $1", [id]);
    expect(await foto(e, ayer, false)).toEqual({ guardadas: 0 });
    expect(await filas(e, anteayer)).toHaveLength(1);
    expect(await filas(e, ayer)).toHaveLength(0);
  });

  it("un día que no llegó se rechaza; hoy sí se puede", async () => {
    const hoyYManana = await sql(
      solo,
      `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS hoy,
              to_char((now() AT TIME ZONE 'America/Lima')::date + 1, 'YYYY-MM-DD') AS manana`
    );
    const { hoy, manana } = hoyYManana.rows[0];
    await expect(foto(solo, manana, false)).rejects.toMatchObject({ statusCode: 400 });
    await expect(foto(solo, hoy, false)).resolves.toBeTruthy();
  });

  it("otra empresa no ve nada y no se puede guardar en nombre de otra", async () => {
    expect((await filas(otra, ayer)).length).toBe(0);
    await expect(
      sql(
        otra,
        `INSERT INTO mantenimiento_historial_diario
           (tenant_id, fecha, equipo_id, tipo, propiedad, estado_unidad)
         VALUES ($1, $2::date, 1, 'X', 'propia', 'operativa')`,
        [conOrdenes.tenant.id, ayer]
      )
    ).rejects.toThrow();
  });
});
