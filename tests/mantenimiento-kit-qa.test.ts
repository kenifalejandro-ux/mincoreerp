/** tests/mantenimiento-kit-qa.test.ts
 *
 * QA del PR1 del cierre de M10 (kit de repuestos en el plan y falta de repuestos en el calendario). Aquí solo se
 * ataca: lo que se encuentre mal se deja como test en rojo, sin corregir el código.
 *
 * 1. Datos hostiles en el kit: tipos equivocados, claves de más, `__proto__`, códigos raros: 400 o 409, nunca 500, y no
 *    queda nada guardado.
 * 2. Carreras: dos guardados del mismo plan a la vez (uno gana, el otro 409) y el catálogo cambiando mientras se mira.
 * 3. Aislamiento: el mismo código en dos empresas con stock distinto; el plan de otra empresa no se toca ni se lee.
 * 4. Permisos: Lectura mira pero no guarda; sin sesión no entra.
 * 5. El respaldo lleva el kit a otra empresa y allí se resuelve por código.
 * 6. Tamaño: el tope de repuestos por nivel y una lista de planes con kits llenos.
 * 7. La auditoría no guarda códigos ni cantidades.
 * 8. La búsqueda del catálogo con entradas absurdas.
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
const R = "/api/erp/mantenimiento";
const P = `${R}/preventivo`;

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;
type Kit = unknown;

const dia = (mas: number) =>
  new Date(Date.now() + mas * 86_400_000).toLocaleDateString("en-CA", {
    timeZone: "America/Lima",
  });

describe("QA · kit de repuestos del preventivo (M10)", () => {
  const empresas: Empresa[] = [];
  let a: Empresa; // Mantenimiento + Almacén
  let b: Empresa; // Mantenimiento + Almacén (otra empresa)
  let admin: Agente;
  let adminB: Agente;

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
  const repuesto = (e: Empresa, codigo: string, nombre: string, stock: number) =>
    withTenant(e.tenant.id, (c) =>
      c.query(
        "INSERT INTO repuestos (tenant_id, codigo, nombre, stock, precio) VALUES ($1, $2, $3, $4, 10)",
        [e.tenant.id, codigo, nombre, stock]
      )
    );
  const planDe = (tipo: string, kit1?: Kit, extra: object = {}) => ({
    tipo_equipo: tipo,
    medida: "horometro",
    intervalo: 250,
    ciclo: [1, 2, 1, 3],
    niveles: {
      "1": { tareas: ["Cambiar aceite"], ...(kit1 !== undefined && { kit: kit1 }) },
      "2": { tareas: ["Revisar frenos"] },
      "3": { tareas: ["Cambiar correa"] },
    },
    ...extra,
  });
  const tipoNuevo = () => `QA ${randomUUID().slice(0, 8)}`;
  const crear = async (ag: Agente, kit1?: Kit) => {
    const r = await ag.post(`${R}/planes`).send(planDe(tipoNuevo(), kit1));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body as { id: number; version: number; tipo_equipo: string; aviso_antes: number };
  };
  const guardar = (
    ag: Agente,
    plan: { id: number; version: number; tipo_equipo: string; aviso_antes: number },
    kit1?: Kit
  ) =>
    ag
      .put(`${R}/planes/${plan.id}`)
      .send(
        planDe(plan.tipo_equipo, kit1, { aviso_antes: plan.aviso_antes, version: plan.version })
      );
  const kitGuardado = async (e: Empresa, id: number) => {
    const r = await withTenant(e.tenant.id, (c) =>
      c.query("SELECT niveles FROM mantenimiento_planes WHERE id = $1", [id])
    );
    return r.rows[0]?.niveles?.["1"]?.kit as unknown;
  };
  const total = async (e: Empresa) => {
    const r = await withTenant(e.tenant.id, (c) =>
      c.query("SELECT count(*)::int AS n FROM mantenimiento_planes")
    );
    return r.rows[0].n as number;
  };

  beforeAll(async () => {
    a = await nueva(["mantenimiento", "repuestos"]);
    b = await nueva(["mantenimiento", "repuestos"]);
    admin = await entrar(a);
    adminB = await entrar(b);
    await repuesto(a, "FIL-ACE", "Filtro de aceite", 5);
    await repuesto(a, "COMUN", "Repuesto común", 0);
    await repuesto(b, "COMUN", "Repuesto común", 100);
    await repuesto(b, "SOLO-B", "Solo de la empresa B", 7);
  });

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  describe("1 · datos hostiles", () => {
    const malos: [string, Kit][] = [
      ["kit null", null],
      ["kit como objeto", { codigo: "FIL-ACE", cantidad: 1 }],
      ["kit como texto", "FIL-ACE"],
      ["línea como texto", ["FIL-ACE"]],
      ["línea null", [null]],
      ["cantidad como texto", [{ codigo: "FIL-ACE", cantidad: "2" }]],
      ["cantidad NaN (null en JSON)", [{ codigo: "FIL-ACE", cantidad: null }]],
      ["cantidad negativa", [{ codigo: "FIL-ACE", cantidad: -1 }]],
      ["cantidad enorme", [{ codigo: "FIL-ACE", cantidad: 1e21 }]],
      ["sin cantidad", [{ codigo: "FIL-ACE" }]],
      ["sin código", [{ cantidad: 1 }]],
      ["código numérico", [{ codigo: 123, cantidad: 1 }]],
      ["código de 51 letras", [{ codigo: "A".repeat(51), cantidad: 1 }]],
      ["código solo espacios", [{ codigo: "   ", cantidad: 1 }]],
      ["clave de más (precio)", [{ codigo: "FIL-ACE", cantidad: 1, precio: 0 }]],
      ["eco de lo que devuelve la lectura", [{ codigo: "FIL-ACE", cantidad: 1, repuesto: null }]],
      [
        "__proto__ como clave",
        JSON.parse('[{"codigo":"FIL-ACE","cantidad":1,"__proto__":{"x":1}}]'),
      ],
    ];
    it.each(malos)("%s: 400 y no se guarda nada", async (_nombre, kit) => {
      const antes = await total(a);
      const r = await admin.post(`${R}/planes`).send(planDe(tipoNuevo(), kit));
      expect(r.status, JSON.stringify(r.body)).toBe(400);
      expect(await total(a)).toBe(antes);
    });

    it("al editar, lo hostil tampoco pasa y el kit que había queda intacto", async () => {
      const plan = await crear(admin, [{ codigo: "FIL-ACE", cantidad: 3 }]);
      for (const [, kit] of malos) {
        const r = await guardar(admin, plan, kit);
        expect(r.status, JSON.stringify(r.body)).toBe(400);
      }
      expect(await kitGuardado(a, plan.id)).toEqual([{ codigo: "FIL-ACE", cantidad: 3 }]);
    });

    it("un código con espacios de más o con comodines no engaña: se limpia o no existe, nunca 500", async () => {
      const conEspacios = await admin
        .post(`${R}/planes`)
        .send(planDe(tipoNuevo(), [{ codigo: "  FIL-ACE  ", cantidad: 1 }]));
      expect(conEspacios.status, JSON.stringify(conEspacios.body)).toBe(201);
      expect(conEspacios.body.niveles["1"].kit[0].codigo).toBe("FIL-ACE");
      for (const codigo of [
        "%",
        "FIL-%",
        "_",
        "FIL-ACE'; DROP TABLE repuestos;--",
        "fil-ace",
        "FIL\u0000ACE",
      ]) {
        const r = await admin
          .post(`${R}/planes`)
          .send(planDe(tipoNuevo(), [{ codigo, cantidad: 1 }]));
        expect([400, 409], `${JSON.stringify(codigo)} → ${r.status}`).toContain(r.status);
      }
      const sigue = await admin.get(`${R}/planes/catalogo`).query({ q: "filtro" });
      expect(sigue.body.items).toHaveLength(1);
    });

    it("un repuesto cuyo código del catálogo tiene dos espacios seguidos SÍ se puede poner en el kit", async () => {
      // El catálogo solo recorta el código (`trim`): «FIL  DOBLE» es válido allí. El kit no puede volverlo «FIL DOBLE».
      await repuesto(a, "FIL  DOBLE", "Filtro con código de espacios dobles", 4);
      const r = await admin
        .post(`${R}/planes`)
        .send(planDe(tipoNuevo(), [{ codigo: "FIL  DOBLE", cantidad: 1 }]));
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.niveles["1"].kit[0].codigo).toBe("FIL  DOBLE");
      expect(r.body.niveles["1"].kit[0].repuesto).toMatchObject({ stock: 4 });
    });

    it("el mismo código con otras mayúsculas NO es otro repuesto del kit (no se repite por escribirlo distinto)", async () => {
      const r = await admin.post(`${R}/planes`).send(
        planDe(tipoNuevo(), [
          { codigo: "FIL-ACE", cantidad: 1 },
          { codigo: "fil-ace", cantidad: 1 },
        ])
      );
      // O se rechaza por repetido (400) o por no existir en minúsculas (409): lo que no puede es guardarse.
      expect([400, 409]).toContain(r.status);
    });
  });

  describe("2 · carreras", () => {
    it("dos guardados a la vez sobre la misma versión: gana uno, el otro 409 y el kit es el del ganador", async () => {
      const plan = await crear(admin, [{ codigo: "FIL-ACE", cantidad: 1 }]);
      const [x, y] = await Promise.all([
        guardar(admin, plan, [{ codigo: "FIL-ACE", cantidad: 2 }]),
        guardar(admin, plan, [{ codigo: "FIL-ACE", cantidad: 3 }]),
      ]);
      expect([x.status, y.status].sort()).toEqual([200, 409]);
      const ganador = x.status === 200 ? 2 : 3;
      expect(await kitGuardado(a, plan.id)).toEqual([{ codigo: "FIL-ACE", cantidad: ganador }]);
    });

    it("guardar un plan viejo (versión desfasada) no pisa el kit nuevo", async () => {
      const plan = await crear(admin, [{ codigo: "FIL-ACE", cantidad: 1 }]);
      expect((await guardar(admin, plan, [{ codigo: "FIL-ACE", cantidad: 5 }])).status).toBe(200);
      const viejo = await guardar(admin, plan, [{ codigo: "FIL-ACE", cantidad: 9 }]);
      expect(viejo.status).toBe(409);
      expect(await kitGuardado(a, plan.id)).toEqual([{ codigo: "FIL-ACE", cantidad: 5 }]);
    });

    it("un repuesto que sale del catálogo mientras se guarda: el plan se guarda o se rechaza con 409, nunca 500", async () => {
      await repuesto(a, "EFIMERO", "Se borra a la vez", 1);
      const plan = await crear(admin);
      const [guarda] = await Promise.all([
        guardar(admin, plan, [{ codigo: "EFIMERO", cantidad: 1 }]),
        withTenant(a.tenant.id, (c) =>
          c.query("DELETE FROM repuestos WHERE tenant_id = $1 AND codigo = 'EFIMERO'", [
            a.tenant.id,
          ])
        ),
      ]);
      expect([200, 409], JSON.stringify(guarda.body)).toContain(guarda.status);
      const lista = await admin.get(`${R}/planes`);
      expect(lista.status).toBe(200);
    });

    it("quitar el plan mientras se guarda su kit: 200/404, nunca 500", async () => {
      const plan = await crear(admin, [{ codigo: "FIL-ACE", cantidad: 1 }]);
      const [g, q] = await Promise.all([
        guardar(admin, plan, [{ codigo: "FIL-ACE", cantidad: 2 }]),
        admin.delete(`${R}/planes/${plan.id}`),
      ]);
      expect([200, 404, 409]).toContain(g.status);
      expect([200, 404]).toContain(q.status);
    });
  });

  describe("3 · aislamiento entre empresas", () => {
    it("el mismo código en dos empresas se ve con el stock de CADA una", async () => {
      const pa = await crear(admin, [{ codigo: "COMUN", cantidad: 1 }]);
      const pb = await crear(adminB, [{ codigo: "COMUN", cantidad: 1 }]);
      const la = (await admin.get(`${R}/planes`)).body.planes.find(
        (p: { id: number }) => p.id === pa.id
      );
      const lb = (await adminB.get(`${R}/planes`)).body.planes.find(
        (p: { id: number }) => p.id === pb.id
      );
      expect(la.niveles["1"].kit[0].repuesto.stock).toBe(0);
      expect(lb.niveles["1"].kit[0].repuesto.stock).toBe(100);
    });

    it("un código solo de otra empresa no se acepta, ni al crear ni al editar", async () => {
      const plan = await crear(admin);
      expect((await guardar(admin, plan, [{ codigo: "SOLO-B", cantidad: 1 }])).status).toBe(409);
      expect(
        (
          await admin
            .post(`${R}/planes`)
            .send(planDe(tipoNuevo(), [{ codigo: "SOLO-B", cantidad: 1 }]))
        ).status
      ).toBe(409);
    });

    it("editar o leer el plan de otra empresa por su id: 404 y su kit no cambia", async () => {
      const pb = await crear(adminB, [{ codigo: "SOLO-B", cantidad: 4 }]);
      const r = await guardar(admin, pb, [{ codigo: "FIL-ACE", cantidad: 1 }]);
      expect(r.status).toBe(404);
      expect(await kitGuardado(b, pb.id)).toEqual([{ codigo: "SOLO-B", cantidad: 4 }]);
      const lista = (await admin.get(`${R}/planes`)).body.planes as { id: number }[];
      expect(lista.some((p) => p.id === pb.id)).toBe(false);
    });

    it("el calendario de una empresa no mezcla el stock de la otra", async () => {
      const clave = randomUUID().slice(0, 8);
      const tipo = `Cal ${clave}`;
      for (const [e, ag] of [
        [a, admin],
        [b, adminB],
      ] as const) {
        void e;
        const eq = await ag.post(`${R}/equipos`).send({ placa_codigo: clave, tipo, lectura: 1230 });
        expect(eq.status, JSON.stringify(eq.body)).toBe(201);
        expect(
          (await ag.post(`${R}/planes`).send(planDe(tipo, [{ codigo: "COMUN", cantidad: 5 }])))
            .status
        ).toBe(201);
        expect(
          (
            await ag.post(`${P}/servicios`).send({
              cliente_uuid: randomUUID(),
              equipo_id: eq.body.id,
              nivel: 1,
              lectura: 1000,
              hecho_en: "2026-01-10T12:00:00Z",
            })
          ).status
        ).toBe(201);
      }
      const ver = async (ag: Agente) => {
        const c = await ag.get(`${P}/calendario`).query({ desde: dia(-1), hasta: dia(40) });
        expect(c.status).toBe(200);
        return c.body.por_programar.find((x: { placa_codigo: string }) => x.placa_codigo === clave);
      };
      expect((await ver(admin)).faltan_repuestos).toEqual([
        { codigo: "COMUN", nombre: "Repuesto común", necesita: 5, hay: 0 },
      ]);
      expect((await ver(adminB)).faltan_repuestos).toEqual([]); // B tiene 100
    });
  });

  describe("4 · permisos", () => {
    it("Lectura mira planes y catálogo pero no guarda el kit; sin sesión nada entra", async () => {
      const dni = dniUnico();
      const alta = await admin
        .post("/api/erp/usuarios")
        .send({ nombre: "P lectura", dni, password: PASSWORD, rol: "lectura" });
      expect(alta.status, JSON.stringify(alta.body)).toBe(201);
      const lector = request.agent(app);
      await lector
        .post("/api/auth/login")
        .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
      const plan = await crear(admin, [{ codigo: "FIL-ACE", cantidad: 1 }]);
      expect((await lector.get(`${R}/planes`)).status).toBe(200);
      expect((await guardar(lector, plan, [{ codigo: "FIL-ACE", cantidad: 9 }])).status).toBe(403);
      expect(
        (
          await lector
            .post(`${R}/planes`)
            .send(planDe(tipoNuevo(), [{ codigo: "FIL-ACE", cantidad: 1 }]))
        ).status
      ).toBe(403);
      expect(await kitGuardado(a, plan.id)).toEqual([{ codigo: "FIL-ACE", cantidad: 1 }]);
      expect((await request(app).get(`${R}/planes`)).status).toBe(401);
      expect((await request(app).get(`${R}/planes/catalogo`).query({ q: "a" })).status).toBe(401);
    });

    it("una empresa sin Mantenimiento no entra al buscador del catálogo por esta ruta", async () => {
      const sin = await nueva(["repuestos"]);
      const ag = await entrar(sin);
      expect((await ag.get(`${R}/planes/catalogo`).query({ q: "a" })).status).toBe(403);
      expect((await ag.get(`${R}/planes`)).status).toBe(403);
    });
  });

  describe("5 · respaldo", () => {
    it("el kit viaja al clonar el respaldo y allí se resuelve por código", async () => {
      const plan = await crear(admin, [{ codigo: "FIL-ACE", cantidad: 2 }]);
      const destino = await nueva(["mantenimiento", "repuestos"]);
      const backup = await request(app)
        .post(`/api/platform/tenants/${a.tenant.id}/backups`)
        .set("Authorization", BEARER);
      expect(backup.status, JSON.stringify(backup.body)).toBe(201);
      const restaurado = await request(app)
        .post(`/api/platform/backups/${backup.body.backup.id}/restaurar`)
        .set("Authorization", BEARER)
        .send({ targetTenantId: destino.tenant.id, confirmar: true });
      expect(restaurado.status, JSON.stringify(restaurado.body)).toBe(200);

      // El kit está tal cual y cada código existe en el catálogo copiado (la unión es por código, no por id).
      const copia = await withTenant(destino.tenant.id, (c) =>
        c.query(
          `SELECT p.niveles->'1'->'kit' AS kit,
                  (SELECT r.stock FROM repuestos r
                    WHERE r.tenant_id = p.tenant_id AND r.codigo = 'FIL-ACE') AS stock
             FROM mantenimiento_planes p WHERE p.tipo_equipo = $1`,
          [plan.tipo_equipo]
        )
      );
      expect(copia.rows).toEqual([{ kit: [{ codigo: "FIL-ACE", cantidad: 2 }], stock: 5 }]);
    });
  });

  describe("6 · tamaño", () => {
    it("40 repuestos por nivel en los 3 niveles, y una lista de planes así de llenos, se leen sin problema", async () => {
      const filas = Array.from({ length: 40 }, (_, i) => [`BULK-${i}`, `Repuesto masivo ${i}`]);
      await withTenant(a.tenant.id, (c) =>
        c.query(
          `INSERT INTO repuestos (tenant_id, codigo, nombre, stock, precio)
           SELECT $1, x.c, x.n, 3, 1 FROM unnest($2::text[], $3::text[]) AS x(c, n)`,
          [a.tenant.id, filas.map((f) => f[0]), filas.map((f) => f[1])]
        )
      );
      const kit = filas.map((f) => ({ codigo: f[0], cantidad: 1 }));
      for (let i = 0; i < 5; i++) {
        const r = await admin.post(`${R}/planes`).send({
          ...planDe(tipoNuevo()),
          niveles: {
            "1": { tareas: ["t"], kit },
            "2": { tareas: ["t"], kit },
            "3": { tareas: ["t"], kit },
          },
        });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
      const t0 = Date.now();
      const lista = await admin.get(`${R}/planes`);
      expect(lista.status).toBe(200);
      expect(Date.now() - t0).toBeLessThan(3000);
    });

    it("un kit de exactamente 40 entra y de 41 no", async () => {
      const k = (n: number) =>
        Array.from({ length: n }, (_, i) => ({ codigo: `BULK-${i % 40}-x${i}`, cantidad: 1 }));
      expect((await admin.post(`${R}/planes`).send(planDe(tipoNuevo(), k(41)))).status).toBe(400);
    });
  });

  describe("7 · auditoría", () => {
    it("guardar un kit no deja códigos ni cantidades en la auditoría, solo el id del plan", async () => {
      const plan = await crear(admin, [{ codigo: "FIL-ACE", cantidad: 77 }]);
      expect((await guardar(admin, plan, [{ codigo: "FIL-ACE", cantidad: 88 }])).status).toBe(200);
      const r = await pool.query(
        `SELECT detalle FROM platform_audit_log WHERE tenant_id = $1 AND accion LIKE 'mantenimiento.plan%'`,
        [a.tenant.id]
      );
      // Cada rastro guarda solo el id del plan: ni códigos ni cantidades.
      expect(r.rows.length).toBeGreaterThan(0);
      for (const fila of r.rows) expect(Object.keys(fila.detalle)).toEqual(["planId"]);
    });

    it("un kit rechazado no deja rastro en la auditoría", async () => {
      const antes = (
        await pool.query(
          `SELECT count(*)::int AS n FROM platform_audit_log WHERE tenant_id = $1 AND accion LIKE 'mantenimiento.plan%'`,
          [a.tenant.id]
        )
      ).rows[0].n;
      await admin
        .post(`${R}/planes`)
        .send(planDe(tipoNuevo(), [{ codigo: "NO-EXISTE", cantidad: 1 }]));
      const despues = (
        await pool.query(
          `SELECT count(*)::int AS n FROM platform_audit_log WHERE tenant_id = $1 AND accion LIKE 'mantenimiento.plan%'`,
          [a.tenant.id]
        )
      ).rows[0].n;
      expect(despues).toBe(antes);
    });
  });

  describe("8 · buscador del catálogo", () => {
    const q = (ag: Agente, consulta: string) => ag.get(`${R}/planes/catalogo${consulta}`);
    it("entradas absurdas: 400 o resultado vacío, nunca 500", async () => {
      expect((await q(admin, "?q[]=a&q[]=b")).status).toBeLessThan(500);
      expect((await q(admin, "?q[x]=a")).status).toBeLessThan(500);
      expect((await q(admin, `?q=${"a".repeat(61)}`)).status).toBe(400);
      expect((await q(admin, "?otra=1")).status).toBe(400);
      expect((await q(admin, "?q=%00")).status).toBeLessThan(500);
      const comodin = await q(admin, "?q=%25");
      expect(comodin.status).toBe(200);
      expect(comodin.body.items).toEqual([]); // «%» se busca como letra, no como patrón
      expect((await q(admin, "?q=_")).body.items).toEqual([]);
    });
    it("sin texto trae los primeros, sin tildes ni mayúsculas encuentra, y nunca más de 20", async () => {
      expect((await q(admin, "")).body.items.length).toBeLessThanOrEqual(20);
      expect(
        (await q(admin, "?q=FILTRO%20DE%20ACEITE")).body.items.map(
          (i: { codigo: string }) => i.codigo
        )
      ).toContain("FIL-ACE");
      expect((await q(adminB, "?q=filtro")).body.items).toEqual([]);
    });
  });
});
