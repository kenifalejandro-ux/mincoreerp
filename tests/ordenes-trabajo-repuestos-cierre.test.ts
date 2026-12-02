/** tests/ordenes-trabajo-repuestos-cierre.test.ts
 *
 * E5-11, segunda entrega: al cerrar una orden de trabajo, sus repuestos mueven (o no) el stock y se fija el precio del
 * día. Lo básico; las carreras y los ataques los agrega QA.
 *
 * 1. Completada con stock: sale del stock, deja su movimiento y el precio del catálogo.
 * 2. Completada sin stock: la orden se cierra igual y la línea queda «sin stock», sin mover nada.
 * 3. Precios: lo escrito manda (también un 0); un 0 del catálogo es «sin precio».
 * 4. Cancelada anula las líneas. Sin Almacén, el texto libre se queda como está.
 */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, pool, withTenant } from "../src/server/config/database";
import { fijarCuotaTenant } from "../src/server/services/platformCuotas.service";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("Repuestos al cerrar la orden de trabajo (E5-11)", () => {
  const empresas: Empresa[] = [];
  let con: Empresa;
  let solo: Empresa;
  let admin: Agente;
  let adminSolo: Agente;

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
  const orden = async (ag: Agente) => {
    const r = await ag
      .post(OT)
      .send({ activo_texto: "Horno 4", titulo: `Orden ${randomUUID().slice(0, 6)}` });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const repuesto = async (ag: Agente, extra: object = {}) => {
    const codigo = `R-${randomUUID().slice(0, 6)}`;
    const r = await ag
      .post("/api/erp/repuestos")
      .send({ codigo, nombre: `Filtro ${codigo}`, stock: 10, precio: 25.5, ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const anotar = async (ag: Agente, id: number, extra: object) => {
    const r = await ag
      .post(`${OT}/${id}/repuestos`)
      .send({ cliente_uuid: randomUUID(), cantidad: 2, ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body as { id: number };
  };
  const estado = (ag: Agente, id: number, nuevo: string) =>
    ag.patch(`${OT}/${id}/estado`).send({ estado: nuevo });
  const completar = async (ag: Agente, id: number) => {
    expect((await estado(ag, id, "en_progreso")).status).toBe(200);
    const r = await estado(ag, id, "completada");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  const lineas = async (ag: Agente, id: number) =>
    (await ag.get(`${OT}/${id}/repuestos`)).body.lineas as {
      id: number;
      estado: string;
      precio_unitario: number | null;
      movimiento_id: number | null;
      cantidad: number;
    }[];
  const stockDe = async (ag: Agente, id: number) =>
    (await ag.get("/api/erp/repuestos")).body.data.find((x: { id: number }) => x.id === id)
      .stock as number;
  const movimientos = (e: Empresa, ordenId: number) =>
    withTenant(
      e.tenant.id,
      async (c) =>
        (
          await c.query(
            `SELECT tipo, cantidad, estado, origen, motivo, repuesto_id FROM repuestos_movimientos
            WHERE tenant_id = $1 AND orden_trabajo_id = $2 ORDER BY id`,
            [e.tenant.id, ordenId]
          )
        ).rows
    );

  beforeAll(async () => {
    con = await nueva(["ordenes_trabajo", "repuestos"]);
    solo = await nueva(["ordenes_trabajo"]);
    admin = await entrar(con);
    adminSolo = await entrar(solo);
  });

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  it("completada con stock: sale del stock, deja su movimiento y fija el precio del catálogo", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin, { stock: 10, precio: 25.5 });
    await anotar(admin, id, { repuesto_id: r, cantidad: 3 });
    const cierre = await completar(admin, id);
    expect(cierre.estado).toBe("completada");
    expect(cierre.repuestos).toMatchObject({
      descontados: 1,
      sin_stock: 0,
      sin_precio: 0,
      error: false,
    });
    expect(await stockDe(admin, r)).toBe(7);
    const [l] = await lineas(admin, id);
    expect(l).toMatchObject({ estado: "descontado", precio_unitario: 25.5 });
    expect(l.movimiento_id).not.toBeNull();
    expect(await movimientos(con, id)).toEqual([
      expect.objectContaining({
        tipo: "salida",
        cantidad: 3,
        estado: "aplicado",
        origen: "orden_trabajo",
        motivo: `Orden de trabajo #${id}`,
        repuesto_id: r,
      }),
    ]);
  });

  it("completada sin stock: la orden se cierra igual, queda «sin stock» y no mueve nada", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin, { stock: 1, precio: 10 });
    await anotar(admin, id, { repuesto_id: r, cantidad: 5 });
    const cierre = await completar(admin, id);
    expect(cierre.repuestos).toMatchObject({ descontados: 0, sin_stock: 1 });
    expect(await stockDe(admin, r)).toBe(1);
    const [l] = await lineas(admin, id);
    expect(l).toMatchObject({ estado: "sin_stock", precio_unitario: 10, movimiento_id: null });
    expect(await movimientos(con, id)).toEqual([]);
  });

  it("dos líneas del mismo repuesto: la primera que cabe sale, la otra queda sin stock", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin, { stock: 3 });
    await anotar(admin, id, { repuesto_id: r, cantidad: 2 });
    await anotar(admin, id, { repuesto_id: r, cantidad: 2 });
    await completar(admin, id);
    expect((await lineas(admin, id)).map((l) => l.estado)).toEqual(["descontado", "sin_stock"]);
    expect(await stockDe(admin, r)).toBe(1);
  });

  it("el precio escrito manda (también un 0); un 0 del catálogo es «sin precio»", async () => {
    const id = await orden(admin);
    const caro = await repuesto(admin, { precio: 100 });
    const gratis = await repuesto(admin, { precio: 100 });
    const sinPrecio = await repuesto(admin, { precio: 0 });
    const conPrecioEscrito = await repuesto(admin, { precio: 0 });
    await anotar(admin, id, { repuesto_id: caro, precio_unitario: 40 });
    await anotar(admin, id, { repuesto_id: gratis, precio_unitario: 0 });
    await anotar(admin, id, { repuesto_id: sinPrecio });
    await anotar(admin, id, { repuesto_id: conPrecioEscrito, precio_unitario: 7.5 });
    await anotar(admin, id, { descripcion: "Perno suelto" });
    await anotar(admin, id, { descripcion: "Perno con precio", precio_unitario: 3 });
    const cierre = await completar(admin, id);
    expect((await lineas(admin, id)).map((l) => l.precio_unitario)).toEqual([
      40,
      0,
      null,
      7.5,
      null,
      3,
    ]);
    // Sin precio: el del catálogo en 0 y el texto libre que no lo trae.
    expect(cierre.repuestos).toMatchObject({ descontados: 4, texto_libre: 2, sin_precio: 2 });
  });

  it("cancelada anula las líneas y no toca el stock", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin, { stock: 10 });
    await anotar(admin, id, { repuesto_id: r, cantidad: 4 });
    await anotar(admin, id, { descripcion: "Libre" });
    const c = await estado(admin, id, "cancelada");
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.repuestos).toMatchObject({ anuladas: 2, descontados: 0 });
    expect((await lineas(admin, id)).map((l) => l.estado)).toEqual(["anulado", "anulado"]);
    expect(await stockDe(admin, r)).toBe(10);
    expect(await movimientos(con, id)).toEqual([]);
  });

  it("sin Almacén el texto libre se queda como está y la orden cierra igual", async () => {
    const id = await orden(adminSolo);
    await anotar(adminSolo, id, { descripcion: "Aceite", precio_unitario: 15 });
    await anotar(adminSolo, id, { descripcion: "Correa" });
    const cierre = await completar(adminSolo, id);
    expect(cierre.repuestos).toMatchObject({
      descontados: 0,
      sin_stock: 0,
      texto_libre: 2,
      sin_precio: 1,
    });
    expect((await lineas(adminSolo, id)).map((l) => l.estado)).toEqual([
      "texto_libre",
      "texto_libre",
    ]);
  });

  it("una orden sin repuestos se cierra como siempre", async () => {
    const id = await orden(admin);
    const cierre = await completar(admin, id);
    expect(cierre.repuestos).toMatchObject({
      descontados: 0,
      sin_stock: 0,
      texto_libre: 0,
      anuladas: 0,
    });
  });

  it("un repuesto borrado del catálogo antes de cerrar queda «sin stock» y la orden cierra", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin);
    await anotar(admin, id, { repuesto_id: r });
    expect((await admin.delete(`/api/erp/repuestos/${r}`)).status).toBe(200);
    const cierre = await completar(admin, id);
    expect(cierre.repuestos).toMatchObject({ sin_stock: 1, error: false });
    expect((await lineas(admin, id))[0]).toMatchObject({
      estado: "sin_stock",
      movimiento_id: null,
    });
  });

  // ── QA: carreras y ataques ───────────────────────────────────────────────

  const sql = <T>(e: Empresa, consulta: string, params: unknown[] = []) =>
    withTenant(
      e.tenant.id,
      async (c) => (await c.query(consulta, [e.tenant.id, ...params])).rows as T[]
    );
  const iniciar = async (ag: Agente, id: number) => {
    expect((await estado(ag, id, "en_progreso")).status).toBe(200);
  };

  it("cinco cierres de la misma orden a la vez: uno solo saca el stock", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin, { stock: 10 });
    await anotar(admin, id, { repuesto_id: r, cantidad: 3 });
    await iniciar(admin, id);
    const res = await Promise.all(Array.from({ length: 5 }, () => estado(admin, id, "completada")));
    expect(res.map((x) => x.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(await stockDe(admin, r)).toBe(7);
    expect(await movimientos(con, id)).toHaveLength(1);
    expect((await lineas(admin, id)).map((l) => l.estado)).toEqual(["descontado"]);
  });

  it("órdenes que se cierran a la vez con los mismos repuestos en orden contrario no se traban", async () => {
    const a = await repuesto(admin, { stock: 100 });
    const b = await repuesto(admin, { stock: 100 });
    const parejas = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const uno = await orden(admin);
        const dos = await orden(admin);
        await anotar(admin, uno, { repuesto_id: a, cantidad: 1 });
        await anotar(admin, uno, { repuesto_id: b, cantidad: 1 });
        await anotar(admin, dos, { repuesto_id: b, cantidad: 1 });
        await anotar(admin, dos, { repuesto_id: a, cantidad: 1 });
        await iniciar(admin, uno);
        await iniciar(admin, dos);
        return [uno, dos];
      })
    );
    const res = await Promise.all(parejas.flat().map((id) => estado(admin, id, "completada")));
    expect(res.map((x) => x.status)).toEqual(Array(12).fill(200));
    expect(await stockDe(admin, a)).toBe(88);
    expect(await stockDe(admin, b)).toBe(88);
  });

  it("cinco órdenes por la última unidades: el stock nunca queda negativo", async () => {
    const r = await repuesto(admin, { stock: 3 });
    const ids = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const id = await orden(admin);
        await anotar(admin, id, { repuesto_id: r, cantidad: 1 });
        await iniciar(admin, id);
        return id;
      })
    );
    const res = await Promise.all(ids.map((id) => estado(admin, id, "completada")));
    expect(res.every((x) => x.status === 200)).toBe(true);
    const descontados = res.filter((x) => x.body.repuestos.descontados === 1).length;
    expect(descontados).toBe(3);
    expect(res.filter((x) => x.body.repuestos.sin_stock === 1)).toHaveLength(2);
    expect(await stockDe(admin, r)).toBe(0);
    const aplicados = await sql<{ n: number }>(
      con,
      `SELECT count(*)::int AS n FROM repuestos_movimientos
        WHERE tenant_id = $1 AND repuesto_id = $2 AND origen = 'orden_trabajo'`,
      [r]
    );
    expect(aplicados[0].n).toBe(3);
  });

  it("el stock cambia entre anotar y cerrar: manda el de la hora de cerrar", async () => {
    const r = await repuesto(admin, { stock: 5 });
    const baja = await orden(admin);
    const sube = await orden(admin);
    await anotar(admin, baja, { repuesto_id: r, cantidad: 4 });
    await anotar(admin, sube, { repuesto_id: r, cantidad: 4 });
    // Alguien más gasta casi todo antes de que se cierre la primera.
    const salida = await admin.post("/api/erp/repuestos/movimientos").send({
      cliente_uuid: randomUUID(),
      repuesto_id: r,
      tipo: "salida",
      cantidad: 4,
      motivo: "Otro trabajo",
    });
    expect(salida.status, JSON.stringify(salida.body)).toBe(201);
    expect((await completar(admin, baja)).repuestos).toMatchObject({
      sin_stock: 1,
      descontados: 0,
    });
    // Y entra una compra antes de cerrar la segunda.
    const entrada = await admin.post("/api/erp/repuestos/movimientos").send({
      cliente_uuid: randomUUID(),
      repuesto_id: r,
      tipo: "entrada",
      cantidad: 10,
      motivo: "Compra",
    });
    expect(entrada.status).toBe(201);
    expect((await completar(admin, sube)).repuestos).toMatchObject({
      descontados: 1,
      sin_stock: 0,
    });
    expect(await stockDe(admin, r)).toBe(7);
  });

  it("si falla la salida de stock, la orden cierra igual, avisa el error y deja todo como estaba", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    const id = await orden(ag);
    const r = await repuesto(ag, { stock: 10 });
    await anotar(ag, id, { repuesto_id: r, cantidad: 2 });
    await anotar(ag, id, { descripcion: "Libre" });
    const sufijo = c.tenant.id.replaceAll("-", "").slice(0, 12);
    await pool.query(
      `CREATE OR REPLACE FUNCTION falla_mov_${sufijo}() RETURNS trigger AS $$
       BEGIN
         IF NEW.tenant_id = '${c.tenant.id}'::uuid THEN RAISE EXCEPTION 'falla simulada'; END IF;
         RETURN NEW;
       END $$ LANGUAGE plpgsql`
    );
    await pool.query(
      `CREATE TRIGGER t_falla_${sufijo} BEFORE INSERT ON repuestos_movimientos
         FOR EACH ROW EXECUTE FUNCTION falla_mov_${sufijo}()`
    );
    try {
      await iniciar(ag, id);
      const cierre = await estado(ag, id, "completada");
      expect(cierre.status, JSON.stringify(cierre.body)).toBe(200);
      expect(cierre.body.estado).toBe("completada");
      expect(cierre.body.repuestos).toMatchObject({ error: true, descontados: 0 });
      // Nada a medias: el stock no bajó y las líneas siguen como estaban.
      expect(await stockDe(ag, r)).toBe(10);
      expect((await lineas(ag, id)).map((l) => l.estado)).toEqual(["anotado", "texto_libre"]);
      expect(await movimientos(c, id)).toEqual([]);
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS t_falla_${sufijo} ON repuestos_movimientos`);
      await pool.query(`DROP FUNCTION IF EXISTS falla_mov_${sufijo}()`);
    }
  });

  it("con 100 líneas del catálogo el cierre sigue siendo rápido y cada una queda en su estado", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    const id = await orden(ag);
    await sql(
      c,
      `INSERT INTO repuestos (tenant_id, codigo, nombre, stock, precio)
       SELECT $1, 'P-' || g, 'Pieza ' || g, CASE WHEN g % 2 = 0 THEN 5 ELSE 0 END, g
         FROM generate_series(1, 100) g`
    );
    await sql(
      c,
      `INSERT INTO orden_trabajo_repuestos (tenant_id, orden_trabajo_id, repuesto_id, descripcion, cantidad, estado)
       SELECT $1, $2, r.id, r.codigo, 1, 'anotado' FROM repuestos r WHERE r.tenant_id = $1`,
      [id]
    );
    await iniciar(ag, id);
    const inicio = Date.now();
    const cierre = await estado(ag, id, "completada");
    expect(Date.now() - inicio).toBeLessThan(4_000);
    expect(cierre.body.repuestos).toMatchObject({ descontados: 50, sin_stock: 50, sin_precio: 0 });
    expect((await movimientos(c, id)).length).toBe(50);
  });

  it("apagar Almacén entre anotar y cerrar: no se toca su stock y la línea queda «sin stock»", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    const id = await orden(ag);
    const r = await repuesto(ag, { stock: 10 });
    await anotar(ag, id, { repuesto_id: r, cantidad: 2 });
    await modulos(c, ["ordenes_trabajo"]);
    const cierre = await completar(ag, id);
    expect(cierre.repuestos).toMatchObject({ descontados: 0, sin_stock: 1 });
    const stock = await sql<{ stock: number }>(
      c,
      `SELECT stock FROM repuestos WHERE tenant_id = $1 AND id = $2`,
      [r]
    );
    expect(stock[0].stock).toBe(10);
  });

  it("una línea que apunta al repuesto de OTRA empresa no le toca el stock", async () => {
    const otra = await nueva(["ordenes_trabajo", "repuestos"]);
    const agOtra = await entrar(otra);
    const ajeno = await repuesto(agOtra, { stock: 10 });
    const id = await orden(admin);
    await sql(
      con,
      `INSERT INTO orden_trabajo_repuestos (tenant_id, orden_trabajo_id, repuesto_id, descripcion, cantidad, estado)
       VALUES ($1, $2, $3, 'Ajeno', 2, 'anotado')`,
      [id, ajeno]
    );
    const cierre = await completar(admin, id);
    expect(cierre.repuestos).toMatchObject({ descontados: 0, sin_stock: 1 });
    expect(await stockDe(agOtra, ajeno)).toBe(10);
  });

  it("la hora del movimiento es la de cierre de la orden, y cancelar después de completar es 409", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin, { stock: 5 });
    await anotar(admin, id, { repuesto_id: r });
    await iniciar(admin, id);
    const cierreEn = new Date(Date.now() - 60_000).toISOString();
    const cierre = await admin.patch(`${OT}/${id}/estado`).send({
      estado: "completada",
      inicio_en: new Date(Date.now() - 120_000).toISOString(),
      fecha_cierre: cierreEn,
    });
    expect(cierre.status, JSON.stringify(cierre.body)).toBe(200);
    const [m] = await sql<{ registrado_en: Date }>(
      con,
      `SELECT registrado_en FROM repuestos_movimientos WHERE tenant_id = $1 AND orden_trabajo_id = $2`,
      [id]
    );
    expect(new Date(m.registrado_en).toISOString()).toBe(cierreEn);
    expect((await estado(admin, id, "cancelada")).status).toBe(409);
    expect((await lineas(admin, id)).map((l) => l.estado)).toEqual(["descontado"]);
  });

  it("la auditoría del cierre guarda las cantidades y nunca los nombres de los repuestos", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    const id = await orden(ag);
    const r = await repuesto(ag, { stock: 5 });
    await anotar(ag, id, { repuesto_id: r });
    await anotar(ag, id, { descripcion: "Secreto del taller" });
    await completar(ag, id);
    const filas = await pool.query(
      `SELECT detalle FROM platform_audit_log WHERE tenant_id = $1 AND accion = 'ordenes_trabajo.cambiar_estado' ORDER BY id DESC LIMIT 1`,
      [c.tenant.id]
    );
    expect(filas.rows[0].detalle.repuestos).toEqual({
      descontados: 1,
      sinStock: 0,
      anuladas: 0,
      error: false,
    });
    expect(JSON.stringify(filas.rows[0])).not.toContain("Secreto del taller");
  });

  it("al clonar el respaldo, el movimiento y la línea apuntan a la orden y al repuesto copiados", async () => {
    const origen = await nueva(["ordenes_trabajo", "repuestos"]);
    const destino = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(origen);
    const id = await orden(ag);
    const r = await repuesto(ag, { stock: 8, precio: 12 });
    await anotar(ag, id, { repuesto_id: r, cantidad: 3 });
    await completar(ag, id);
    const backup = await request(app)
      .post(`/api/platform/tenants/${origen.tenant.id}/backups`)
      .set("Authorization", BEARER);
    expect(backup.status, JSON.stringify(backup.body)).toBe(201);
    const restaurado = await request(app)
      .post(`/api/platform/backups/${backup.body.backup.id}/restaurar`)
      .set("Authorization", BEARER)
      .send({ targetTenantId: destino.tenant.id, confirmar: true });
    expect(restaurado.status, JSON.stringify(restaurado.body)).toBe(200);
    const copia = await sql<{
      estado: string;
      precio_unitario: string;
      cantidad_mov: number;
      origen: string;
      codigo: string;
      orden_estado: string;
    }>(
      destino,
      `SELECT l.estado, l.precio_unitario, m.cantidad AS cantidad_mov, m.origen, r.codigo, o.estado AS orden_estado
         FROM orden_trabajo_repuestos l
         JOIN repuestos_movimientos m ON m.id = l.movimiento_id AND m.tenant_id = l.tenant_id
         JOIN repuestos r ON r.id = l.repuesto_id AND r.tenant_id = l.tenant_id
         JOIN ordenes_trabajo o ON o.id = l.orden_trabajo_id AND o.tenant_id = l.tenant_id
        WHERE l.tenant_id = $1`
    );
    expect(copia).toHaveLength(1);
    expect(copia[0]).toMatchObject({
      estado: "descontado",
      cantidad_mov: 3,
      origen: "orden_trabajo",
      orden_estado: "completada",
    });
    expect(Number(copia[0].precio_unitario)).toBe(12);
  });

  it("borrar una orden ya cerrada se lleva sus líneas pero el movimiento y el stock gastado quedan", async () => {
    const id = await orden(admin);
    const r = await repuesto(admin, { stock: 6 });
    await anotar(admin, id, { repuesto_id: r, cantidad: 2 });
    await completar(admin, id);
    expect((await admin.delete(`${OT}/${id}`)).status).toBe(200);
    expect(await stockDe(admin, r)).toBe(4);
    const mov = await sql<{ orden_trabajo_id: number | null; origen: string }>(
      con,
      `SELECT orden_trabajo_id, origen FROM repuestos_movimientos
        WHERE tenant_id = $1 AND repuesto_id = $2 AND origen = 'orden_trabajo'`,
      [r]
    );
    expect(mov).toEqual([{ orden_trabajo_id: null, origen: "orden_trabajo" }]);
    expect(
      await sql(
        con,
        `SELECT 1 FROM orden_trabajo_repuestos WHERE tenant_id = $1 AND orden_trabajo_id = $2`,
        [id]
      )
    ).toEqual([]);
  });

  it("una empresa en el tope de movimientos igual cierra sus órdenes: el cierre no se traba por la cuota", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    const r = await repuesto(ag, { stock: 5 });
    const id = await orden(ag);
    await anotar(ag, id, { repuesto_id: r, cantidad: 1 });
    await fijarCuotaTenant(c.tenant.id, "repuestos_movimientos", 0, "prueba");
    const cierre = await completar(ag, id);
    expect(cierre.repuestos).toMatchObject({ descontados: 1, error: false });
    expect(await stockDe(ag, r)).toBe(4);
  });
});
