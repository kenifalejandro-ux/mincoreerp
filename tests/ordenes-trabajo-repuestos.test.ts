/** tests/ordenes-trabajo-repuestos.test.ts
 *
 * E5-11, primera entrega: anotar, quitar y listar los repuestos de una orden de trabajo, y buscar en el catálogo de
 * Almacén. Todavía no tocan el stock. Lo básico; los ataques los agrega QA.
 *
 * 1. Con Órdenes de trabajo y Almacén: del catálogo y en texto libre, con y sin precio.
 * 2. Con SOLO Órdenes de trabajo: texto libre sí, catálogo no (sin 403 ni 500).
 * 3. Reglas: orden cerrada, datos absurdos, reintento, perfil Lectura, otra empresa.
 */
import { randomUUID } from "node:crypto";

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, pool, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const OT = "/api/erp/ordenes_trabajo";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("Repuestos de la orden de trabajo (E5-11)", () => {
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
  const persona = async (e: Empresa, ag: Agente, rol: string) => {
    const dni = dniUnico();
    const alta = await ag
      .post("/api/erp/usuarios")
      .send({ nombre: `P ${rol}`, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const sesion = request.agent(app);
    const res = await sesion
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, identificador: dni, password: PASSWORD });
    expect(res.status).toBe(200);
    return sesion;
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
    return { id: r.body.id as number, codigo, nombre: `Filtro ${codigo}` };
  };
  const linea = (extra: object = {}) => ({
    cliente_uuid: randomUUID(),
    cantidad: 2,
    ...extra,
  });
  const anotar = (ag: Agente, id: number, cuerpo: object) =>
    ag.post(`${OT}/${id}/repuestos`).send(cuerpo);
  const lineas = async (ag: Agente, id: number) => {
    const r = await ag.get(`${OT}/${id}/repuestos`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { con_almacen: boolean; lineas: { id: number; estado: string }[] };
  };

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

  it("anota del catálogo y en texto libre, con el precio escrito o sin él, y lista en orden", async () => {
    const id = await orden(admin);
    const r1 = await repuesto(admin);
    const del = await anotar(admin, id, linea({ repuesto_id: r1.id, cantidad: 3 }));
    expect(del.status, JSON.stringify(del.body)).toBe(201);
    expect(del.body).toMatchObject({
      repuesto_id: r1.id,
      descripcion: `${r1.codigo} · ${r1.nombre}`,
      cantidad: 3,
      // El precio del catálogo se fija al completar la orden, no al anotar.
      precio_unitario: null,
      estado: "anotado",
      movimiento_id: null,
    });
    const libre = await anotar(
      admin,
      id,
      linea({ descripcion: "  Perno especial  ", precio_unitario: 12.345 })
    );
    expect(libre.status, JSON.stringify(libre.body)).toBe(201);
    expect(libre.body).toMatchObject({
      repuesto_id: null,
      descripcion: "Perno especial",
      precio_unitario: 12.35,
      estado: "texto_libre",
    });
    const lista = await lineas(admin, id);
    expect(lista.con_almacen).toBe(true);
    expect(lista.lineas.map((l) => l.estado)).toEqual(["anotado", "texto_libre"]);
  });

  it("el buscador encuentra por código o nombre, sin comodines y sin pasar del tope", async () => {
    const r = await repuesto(admin, { nombre: "Zeta único búsqueda" });
    const buscar = (q: string) => admin.get(`${OT}/repuestos/catalogo`).query({ q });
    const porNombre = await buscar("zeta único");
    expect(porNombre.body.disponible).toBe(true);
    expect(porNombre.body.items.map((x: { id: number }) => x.id)).toContain(r.id);
    expect(porNombre.body.items[0]).toEqual(
      expect.objectContaining({ codigo: r.codigo, stock: 10, precio: 25.5 })
    );
    expect((await buscar(r.codigo.toLowerCase())).body.items).toHaveLength(1);
    // Un % o un _ se buscan tal cual: no son «todo».
    expect((await buscar("%")).body.items).toEqual([]);
    expect((await buscar("_")).body.items).toEqual([]);
  });

  it("quita una línea de una orden abierta", async () => {
    const id = await orden(admin);
    const a = await anotar(admin, id, linea({ descripcion: "Tuerca" }));
    const q = await admin.delete(`${OT}/${id}/repuestos/${a.body.id}`);
    expect(q.status, JSON.stringify(q.body)).toBe(200);
    expect((await lineas(admin, id)).lineas).toEqual([]);
    expect((await admin.delete(`${OT}/${id}/repuestos/${a.body.id}`)).status).toBe(404);
  });

  it("con solo Órdenes de trabajo: texto libre sí; catálogo no, sin 403 ni 500", async () => {
    const id = await orden(adminSolo);
    const libre = await anotar(adminSolo, id, linea({ descripcion: "Aceite 15W40" }));
    expect(libre.status, JSON.stringify(libre.body)).toBe(201);
    expect((await lineas(adminSolo, id)).con_almacen).toBe(false);
    const catalogo = await adminSolo.get(`${OT}/repuestos/catalogo`).query({ q: "filtro" });
    expect(catalogo.status).toBe(200);
    expect(catalogo.body).toEqual({ disponible: false, items: [] });
    const delCatalogo = await anotar(adminSolo, id, linea({ repuesto_id: 1 }));
    expect(delCatalogo.status).toBe(409);
  });

  it("una orden cerrada no cambia sus repuestos", async () => {
    const id = await orden(admin);
    const a = await anotar(admin, id, linea({ descripcion: "Tuerca" }));
    for (const estado of ["en_progreso", "completada"]) {
      const r = await admin.patch(`${OT}/${id}/estado`).send({ estado });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    expect((await anotar(admin, id, linea({ descripcion: "Otra" }))).status).toBe(409);
    expect((await admin.delete(`${OT}/${id}/repuestos/${a.body.id}`)).status).toBe(409);
    expect((await lineas(admin, id)).lineas).toHaveLength(1);
  });

  it("datos absurdos dan 400 o 404, nunca 500", async () => {
    const id = await orden(admin);
    const r1 = await repuesto(admin);
    const malos: [string, object, number][] = [
      ["ninguno de los dos", {}, 400],
      ["los dos", { repuesto_id: r1.id, descripcion: "x" }, 400],
      ["cantidad 0", { descripcion: "x", cantidad: 0 }, 400],
      ["cantidad decimal", { descripcion: "x", cantidad: 1.5 }, 400],
      ["cantidad enorme", { descripcion: "x", cantidad: 100001 }, 400],
      ["precio negativo", { descripcion: "x", precio_unitario: -1 }, 400],
      ["texto vacío", { descripcion: "   " }, 400],
      ["texto larguísimo", { descripcion: "x".repeat(201) }, 400],
      ["campo de más", { descripcion: "x", estado: "descontado" }, 400],
      ["código no uuid", { descripcion: "x", cliente_uuid: "1" }, 400],
      ["repuesto que no existe", { repuesto_id: 999_999_999 }, 404],
    ];
    for (const [que, extra, estado] of malos) {
      const r = await anotar(admin, id, { ...linea(), ...extra });
      expect(r.status, que).toBe(estado);
    }
    expect((await anotar(admin, 999_999_999, linea({ descripcion: "x" }))).status).toBe(404);
    expect((await admin.get(`${OT}/99999999999999/repuestos`)).status).toBe(404);
    expect((await lineas(admin, id)).lineas).toEqual([]);
  });

  it("un reintento con el mismo código no repite la línea; el mismo código para otra cosa es 409", async () => {
    const id = await orden(admin);
    const cuerpo = linea({ descripcion: "Correa" });
    const uno = await anotar(admin, id, cuerpo);
    const dos = await anotar(admin, id, cuerpo);
    expect([uno.status, dos.status]).toEqual([201, 200]);
    expect(dos.body.id).toBe(uno.body.id);
    expect((await lineas(admin, id)).lineas).toHaveLength(1);
    const otra = await anotar(admin, id, { ...cuerpo, descripcion: "Otra cosa" });
    expect(otra.status).toBe(409);
  });

  it("perfil Lectura mira pero no anota; otra empresa no ve ni toca", async () => {
    const id = await orden(admin);
    await anotar(admin, id, linea({ descripcion: "Correa" }));
    const lectura = await persona(con, admin, "lectura");
    expect((await lineas(lectura, id)).lineas).toHaveLength(1);
    expect((await anotar(lectura, id, linea({ descripcion: "x" }))).status).toBe(403);
    expect((await lectura.get(`${OT}/repuestos/catalogo`)).status).toBe(403);
    expect((await adminSolo.get(`${OT}/${id}/repuestos`)).status).toBe(404);
    expect((await anotar(adminSolo, id, linea({ descripcion: "x" }))).status).toBe(404);
  });

  it("una orden admite hasta 100 repuestos", async () => {
    const id = await orden(adminSolo);
    await withTenant(solo.tenant.id, (c) =>
      c.query(
        `INSERT INTO orden_trabajo_repuestos (tenant_id, orden_trabajo_id, descripcion, cantidad, estado)
         SELECT $1, $2, 'Tuerca ' || g, 1, 'texto_libre' FROM generate_series(1, 100) g`,
        [solo.tenant.id, id]
      )
    );
    expect((await anotar(adminSolo, id, linea({ descripcion: "La 101" }))).status).toBe(409);
  });

  // ── QA: ataques ──────────────────────────────────────────────────────────

  const auditorias = async (e: Empresa) =>
    (
      await pool.query(
        `SELECT accion, detalle FROM platform_audit_log
          WHERE tenant_id = $1 AND accion LIKE 'ordenes_trabajo.repuesto%' ORDER BY id`,
        [e.tenant.id]
      )
    ).rows;
  const sql = <T>(e: Empresa, consulta: string, params: unknown[] = []) =>
    withTenant(
      e.tenant.id,
      async (c) => (await c.query(consulta, [e.tenant.id, ...params])).rows as T[]
    );

  it("al clonar el respaldo, las líneas apuntan a la orden y al repuesto copiados", async () => {
    const origen = await nueva(["ordenes_trabajo", "repuestos"]);
    const destino = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(origen);
    const id = await orden(ag);
    const r1 = await repuesto(ag);
    await anotar(ag, id, linea({ repuesto_id: r1.id, cantidad: 4 }));
    await anotar(ag, id, linea({ descripcion: "Perno libre", precio_unitario: 3 }));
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
      descripcion: string;
      cantidad: number;
      repuesto_codigo: string | null;
      orden_titulo: string;
      precio_unitario: string | null;
      estado: string;
    }>(
      destino,
      `SELECT l.descripcion, l.cantidad, r.codigo AS repuesto_codigo, o.titulo AS orden_titulo,
              l.precio_unitario, l.estado
         FROM orden_trabajo_repuestos l
         JOIN ordenes_trabajo o ON o.id = l.orden_trabajo_id AND o.tenant_id = l.tenant_id
         LEFT JOIN repuestos r ON r.id = l.repuesto_id AND r.tenant_id = l.tenant_id
        WHERE l.tenant_id = $1 ORDER BY l.id`
    );
    expect(copia).toHaveLength(2);
    expect(copia[0]).toMatchObject({ cantidad: 4, repuesto_codigo: r1.codigo, estado: "anotado" });
    expect(copia[1]).toMatchObject({ repuesto_codigo: null, estado: "texto_libre" });
    expect(Number(copia[1].precio_unitario)).toBe(3);
  });

  it("cinco a la vez sobre el borde de 100: entran solo las que caben", async () => {
    const id = await orden(adminSolo);
    await sql(
      solo,
      `INSERT INTO orden_trabajo_repuestos (tenant_id, orden_trabajo_id, descripcion, cantidad, estado)
       SELECT $1, $2, 'Tuerca ' || g, 1, 'texto_libre' FROM generate_series(1, 98) g`,
      [id]
    );
    const r = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        anotar(adminSolo, id, linea({ descripcion: `Carrera ${i}` }))
      )
    );
    expect(r.map((x) => x.status).sort()).toEqual([201, 201, 409, 409, 409]);
    expect((await lineas(adminSolo, id)).lineas).toHaveLength(100);
  });

  it("cerrar la orden mientras se anotan repuestos: lo que quedó anotado coincide con lo que se respondió", async () => {
    const id = await orden(adminSolo);
    await adminSolo.patch(`${OT}/${id}/estado`).send({ estado: "en_progreso" });
    const [cierre, ...anotadas] = await Promise.all([
      adminSolo.patch(`${OT}/${id}/estado`).send({ estado: "completada" }),
      ...Array.from({ length: 5 }, (_, i) =>
        anotar(adminSolo, id, linea({ descripcion: `Mientras ${i}` }))
      ),
    ]);
    expect(cierre.status).toBe(200);
    const aceptadas = anotadas.filter((x) => x.status === 201).length;
    expect(anotadas.every((x) => [201, 409].includes(x.status))).toBe(true);
    expect((await lineas(adminSolo, id)).lineas).toHaveLength(aceptadas);
  });

  it("un repuesto borrado del catálogo deja su línea con el nombre que tenía", async () => {
    const id = await orden(admin);
    const r1 = await repuesto(admin);
    const a = await anotar(admin, id, linea({ repuesto_id: r1.id }));
    expect((await admin.delete(`/api/erp/repuestos/${r1.id}`)).status).toBe(200);
    const lista = await lineas(admin, id);
    expect(lista.lineas).toHaveLength(1);
    expect(lista.lineas[0]).toMatchObject({ descripcion: `${r1.codigo} · ${r1.nombre}` });
    expect((await anotar(admin, id, linea({ repuesto_id: r1.id }))).status).toBe(404);
    expect((await admin.delete(`${OT}/${id}/repuestos/${a.body.id}`)).status).toBe(200);
  });

  it("un repuesto de OTRA empresa no se puede anotar", async () => {
    const ajena = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(ajena);
    const suyo = await repuesto(ag);
    const id = await orden(admin);
    expect((await anotar(admin, id, linea({ repuesto_id: suyo.id }))).status).toBe(404);
    expect((await lineas(admin, id)).lineas).toEqual([]);
  });

  it("los caracteres invisibles se limpian, los extremos valen y el precio se redondea a centavos", async () => {
    const id = await orden(adminSolo);
    const ok = async (extra: object) => {
      const r = await anotar(adminSolo, id, linea(extra));
      expect(r.status, JSON.stringify(extra) + JSON.stringify(r.body)).toBe(201);
      return r.body;
    };
    // Un carácter nulo no llega a la base (daría 500): se cambia por un espacio.
    expect((await ok({ descripcion: "a\u0000b" })).descripcion).not.toContain("\u0000");
    expect((await ok({ descripcion: "ñ 🔧 válvula" })).descripcion).toBe("ñ 🔧 válvula");
    expect((await ok({ descripcion: "x".repeat(200) })).descripcion).toHaveLength(200);
    expect((await ok({ descripcion: "p", precio_unitario: 0 })).precio_unitario).toBe(0);
    expect((await ok({ descripcion: "p", precio_unitario: 9_999_999.99 })).precio_unitario).toBe(
      9_999_999.99
    );
    expect((await ok({ descripcion: "p", precio_unitario: 0.004 })).precio_unitario).toBe(0);
    expect((await ok({ descripcion: "p", precio_unitario: null })).precio_unitario).toBeNull();
    expect((await ok({ descripcion: "p", cantidad: 100_000 })).cantidad).toBe(100_000);
    for (const malo of [
      { precio_unitario: 10_000_000 },
      { precio_unitario: "12" },
      { descripcion: "\u0000" },
    ]) {
      expect((await anotar(adminSolo, id, linea({ descripcion: "p", ...malo }))).status).toBe(400);
    }
  });

  it("el mismo código reusado para otra orden o en una orden ya cerrada se comporta", async () => {
    const uno = await orden(adminSolo);
    const dos = await orden(adminSolo);
    const cuerpo = linea({ descripcion: "Correa" });
    const creada = await anotar(adminSolo, uno, cuerpo);
    expect(creada.status).toBe(201);
    // Otra orden con el mismo código: es otro registro.
    expect((await anotar(adminSolo, dos, cuerpo)).status).toBe(409);
    // El reintento después de cerrar la orden responde lo que ya se guardó (no pierde el aviso).
    for (const estado of ["en_progreso", "completada"]) {
      await adminSolo.patch(`${OT}/${uno}/estado`).send({ estado });
    }
    const reintento = await anotar(adminSolo, uno, cuerpo);
    expect(reintento.status).toBe(200);
    expect(reintento.body.id).toBe(creada.body.id);
  });

  it("un código ya usado para CREAR una orden no devuelve una línea que no es suya", async () => {
    const id = await orden(adminSolo);
    const mia = await anotar(adminSolo, id, linea({ descripcion: "Línea que ya existe" }));
    expect(mia.status).toBe(201);

    // Una clave sin huella que apunta justo al id de esa línea: lo que deja la creación de una orden cuyo id
    // coincide con el de una línea (los ids de las dos tablas son números corridos que se cruzan).
    const codigo = randomUUID();
    await sql(
      solo,
      `INSERT INTO idempotency_keys (tenant_id, modulo, cliente_uuid, fila_id)
       VALUES ($1, 'ordenes_trabajo', $2, $3)`,
      [codigo, mia.body.id]
    );
    const r = await anotar(adminSolo, id, {
      ...linea({ descripcion: "Otra cosa" }),
      cliente_uuid: codigo,
    });
    // El código ya es de otro tipo de registro: se rechaza; devolver la línea ajena como si fuera suya es el error.
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect((await lineas(adminSolo, id)).lineas).toHaveLength(1);

    // Y con un código de una orden creada de verdad, igual.
    const codigoDeOrden = randomUUID();
    const creada = await adminSolo
      .post(OT)
      .send({ cliente_uuid: codigoDeOrden, activo_texto: "Horno 9", titulo: "Con código" });
    expect(creada.status, JSON.stringify(creada.body)).toBe(201);
    const otra = await anotar(adminSolo, id, {
      ...linea({ descripcion: "Mía" }),
      cliente_uuid: codigoDeOrden,
    });
    expect(otra.status, JSON.stringify(otra.body)).toBe(409);
  });

  it("quitar una línea de otra orden da 404 y una que ya salió del stock da 409", async () => {
    const uno = await orden(adminSolo);
    const dos = await orden(adminSolo);
    const a = await anotar(adminSolo, uno, linea({ descripcion: "Tuerca" }));
    expect((await adminSolo.delete(`${OT}/${dos}/repuestos/${a.body.id}`)).status).toBe(404);
    for (const estado of ["descontado", "sin_stock"]) {
      await sql(
        solo,
        `UPDATE orden_trabajo_repuestos SET estado = $2, repuesto_id = 1 WHERE tenant_id = $1 AND id = $3`,
        [estado, a.body.id]
      );
      expect((await adminSolo.delete(`${OT}/${uno}/repuestos/${a.body.id}`)).status, estado).toBe(
        409
      );
    }
    expect((await lineas(adminSolo, uno)).lineas).toHaveLength(1);
  });

  it("los perfiles sin el módulo no entran, y borrar la orden se lleva sus líneas", async () => {
    const id = await orden(admin);
    await anotar(admin, id, linea({ descripcion: "Correa" }));
    for (const rol of ["grifero", "operario"]) {
      const p = await persona(con, admin, rol);
      expect((await p.get(`${OT}/${id}/repuestos`)).status, rol).toBe(403);
      expect((await anotar(p, id, linea({ descripcion: "x" }))).status, rol).toBe(403);
    }
    const operador = await persona(con, admin, "operador");
    expect((await anotar(operador, id, linea({ descripcion: "Del operador" }))).status).toBe(201);
    expect((await admin.delete(`${OT}/${id}`)).status).toBe(200);
    expect(
      await sql(
        con,
        `SELECT 1 FROM orden_trabajo_repuestos WHERE tenant_id = $1 AND orden_trabajo_id = $2`,
        [id]
      )
    ).toEqual([]);
  });

  it("la auditoría guarda ids; lo rechazado y el reintento no dejan rastro", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    const id = await orden(ag);
    const r1 = await repuesto(ag);
    const cuerpo = linea({ repuesto_id: r1.id, cantidad: 5 });
    const a = await anotar(ag, id, cuerpo);
    await anotar(ag, id, cuerpo);
    await anotar(ag, id, linea({ cantidad: 0, descripcion: "x" }));
    await ag.delete(`${OT}/${id}/repuestos/${a.body.id}`);
    await ag.delete(`${OT}/${id}/repuestos/${a.body.id}`);
    expect(await auditorias(c)).toEqual([
      {
        accion: "ordenes_trabajo.repuesto_anotar",
        detalle: { ordenTrabajoId: id, lineaId: a.body.id, repuestoId: r1.id, cantidad: 5 },
      },
      {
        accion: "ordenes_trabajo.repuesto_quitar",
        detalle: { ordenTrabajoId: id, lineaId: a.body.id, repuestoId: r1.id, cantidad: 5 },
      },
    ]);
  });

  it("el buscador encuentra aunque falten las tildes o se escriban palabras sueltas", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    const hecho = await ag
      .post("/api/erp/repuestos")
      .send({ codigo: "VAL-1", nombre: "Válvula de admisión", stock: 4 });
    expect(hecho.status).toBe(201);
    const buscar = async (q: string) =>
      ((await ag.get(`${OT}/repuestos/catalogo`).query({ q })).body.items as { id: number }[])
        .length;
    expect(await buscar("válvula")).toBe(1);
    expect(await buscar("VAL-1")).toBe(1);
    expect((await ag.get(`${OT}/repuestos/catalogo`).query({ q: "a".repeat(61) })).status).toBe(
      400
    );
    // El cliente del resto del ERP busca sin acentos y por palabras; este también debería.
    expect.soft(await buscar("valvula"), "«valvula» no encuentra «Válvula»").toBe(1);
    expect.soft(await buscar("valvula admision"), "dos palabras sueltas no encuentran").toBe(1);
    expect.soft(await buscar("admisión valvula"), "palabras en otro orden no encuentran").toBe(1);
  });

  it("con 20 000 repuestos el buscador sigue respondiendo rápido y cada palabra cuenta", async () => {
    const c = await nueva(["ordenes_trabajo", "repuestos"]);
    const ag = await entrar(c);
    await sql(
      c,
      `INSERT INTO repuestos (tenant_id, codigo, nombre, stock, precio)
       SELECT $1, 'MASIVO-' || g, 'Rodamiento número ' || g, 1, 1 FROM generate_series(1, 20000) g`
    );
    await ag
      .post("/api/erp/repuestos")
      .send({ codigo: "UNICO-1", nombre: "Válvula de admisión grande", stock: 2 });
    const inicio = Date.now();
    const r = await ag.get(`${OT}/repuestos/catalogo`).query({ q: "valvula grande" });
    expect(Date.now() - inicio).toBeLessThan(1_500);
    expect(r.body.items.map((x: { codigo: string }) => x.codigo)).toEqual(["UNICO-1"]);
    const amplia = await ag.get(`${OT}/repuestos/catalogo`).query({ q: "rodamiento" });
    expect(amplia.body.items).toHaveLength(20);
    // Un solo carácter, sin palabra completa, tampoco pasa del tope.
    expect(
      (await ag.get(`${OT}/repuestos/catalogo`).query({ q: "e" })).body.items.length
    ).toBeLessThanOrEqual(20);
  });
});
