/** tests/mantenimiento-historial-qa.test.ts
 *
 * QA del PR1 de M13 (la foto del día): ataques sobre `guardarFotoDelDia` y la tabla. No corrige nada: lo que
 * falle se reporta.
 *
 * 1. Estado de la unidad: detenida / en mantenimiento / operativa, y sin Órdenes la foto NO las lee.
 * 2. Estado del preventivo: vencido, al día, sin datos (sin servicio, otro medidor) y sin plan (null).
 * 3. Horas: tope de 24 h con órdenes que se cruzan, orden abierta de días atrás, orden de hoy, preventiva, orden
 *    sin unidad, cierre anterior al inicio y los límites exactos de medianoche.
 * 4. Sin unidades; tipo con símbolos y 60 letras; una fecha que no existe.
 * 5. Dos guardados a la vez y 1900 unidades (el tope por empresa es 2000).
 * 6. Las restricciones de la tabla y el aislamiento entre empresas. */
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
  estado_unidad: string;
  estado_preventivo: string | null;
  horas_perdidas: string | null;
}

describe("QA · Historial diario de Mantenimiento (M13)", () => {
  const empresas: Empresa[] = [];
  let a: Empresa; // Mantenimiento + Órdenes
  let b: Empresa; // igual, otra empresa
  let admin: Agente;
  let adminB: Agente;
  let hoy: string;
  let ayer: string;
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
  const nueva = async (lista = ["mantenimiento", "ordenes_trabajo"]) => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    await modulos(e, lista);
    return e;
  };
  const sql = (e: Empresa, texto: string, params: unknown[] = []) =>
    withTenant(e.tenant.id, (c) => c.query(texto, params));
  const foto = (e: Empresa, fecha: string, ordenes = true) =>
    withTenant(e.tenant.id, (c) =>
      guardarFotoDelDia(c, e.tenant.id, fecha, { conOrdenes: ordenes, conChecklists: false })
    );
  const filas = async (e: Empresa, fecha: string) =>
    (
      await sql(
        e,
        `SELECT equipo_id, tipo, estado_unidad, estado_preventivo, horas_perdidas
           FROM mantenimiento_historial_diario WHERE fecha = $1::date ORDER BY equipo_id`,
        [fecha]
      )
    ).rows as Fila[];
  const deUnidad = async (e: Empresa, fecha: string, id: number) =>
    (await filas(e, fecha)).find((f) => f.equipo_id === id);
  const equipo = async (ag: Agente, extra: object = {}) => {
    const r = await ag
      .post(`${R}/equipos`)
      .send({ placa_codigo: `Q-${randomUUID().slice(0, 6)}`, tipo: "Volquete", ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  /** Una orden con sus fechas puestas a mano (hora de Lima). `hasta` null = sigue abierta. */
  const orden = async (
    e: Empresa,
    ag: Agente,
    equipoId: number | null,
    desde: string,
    hasta: string | null,
    extra: { tipo?: string; estado?: string; prioridad?: string } = {}
  ) => {
    const r = await ag.post(OT).send({
      ...(equipoId ? { equipo_id: equipoId } : { activo_texto: "Horno 4" }),
      titulo: `Orden ${randomUUID().slice(0, 6)}`,
      tipo: extra.tipo ?? "correctivo",
      ...(extra.prioridad ? { prioridad: extra.prioridad } : {}),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await sql(
      e,
      `UPDATE ordenes_trabajo SET estado = $2::text,
              creado_en = $3::timestamp AT TIME ZONE 'America/Lima',
              fecha_cierre = $4::timestamp AT TIME ZONE 'America/Lima'
        WHERE id = $1`,
      [r.body.id, extra.estado ?? (hasta ? "completada" : "abierta"), desde, hasta]
    );
    return r.body.id as number;
  };
  const plan = async (ag: Agente, tipo: string, medida = "horometro") => {
    const r = await ag.post(`${R}/planes`).send({
      tipo_equipo: tipo,
      medida,
      intervalo: 250,
      ciclo: [1, 2, 1, 3],
      niveles: { "1": { tareas: ["t"] }, "2": { tareas: ["t"] }, "3": { tareas: ["t"] } },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const servicio = async (ag: Agente, equipoId: number, lectura: number) => {
    const r = await ag.post(`${R}/preventivo/servicios`).send({
      cliente_uuid: randomUUID(),
      equipo_id: equipoId,
      nivel: 1,
      lectura,
      hecho_en: "2026-01-10T12:00:00Z",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };

  beforeAll(async () => {
    a = await nueva();
    b = await nueva();
    admin = await entrar(a);
    adminB = await entrar(b);
    const d = await sql(
      a,
      `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS hoy,
              to_char((now() AT TIME ZONE 'America/Lima')::date - 1, 'YYYY-MM-DD') AS ayer,
              to_char((now() AT TIME ZONE 'America/Lima')::date - 2, 'YYYY-MM-DD') AS anteayer`
    );
    ({ hoy, ayer, anteayer } = d.rows[0]);
  }, 90_000);

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  describe("1 · estado de la unidad", () => {
    it("detenida con una orden urgente, en mantenimiento con una en progreso; sin Órdenes la foto no las lee", async () => {
      const e = await nueva();
      const ag = await entrar(e);
      const detenida = await equipo(ag);
      const enTaller = await equipo(ag);
      const libre = await equipo(ag);
      await orden(e, ag, detenida, `${ayer} 08:00`, null, { prioridad: "urgente" });
      await orden(e, ag, enTaller, `${ayer} 08:00`, null, { estado: "en_progreso" });

      await foto(e, ayer, true);
      expect((await deUnidad(e, ayer, detenida))?.estado_unidad).toBe("detenida");
      expect((await deUnidad(e, ayer, enTaller))?.estado_unidad).toBe("en_mantenimiento");
      expect((await deUnidad(e, ayer, libre))?.estado_unidad).toBe("operativa");

      // La misma empresa pero sin leer Órdenes (el módulo apagado): todo operativo, horas en null.
      await foto(e, anteayer, false);
      const sinLeer = await filas(e, anteayer);
      expect(sinLeer).toHaveLength(3);
      expect(sinLeer.every((f) => f.estado_unidad === "operativa")).toBe(true);
      expect(sinLeer.every((f) => f.horas_perdidas === null)).toBe(true);
    });
  });

  describe("2 · estado del preventivo", () => {
    it("vencido, al día, sin datos (sin servicio y con otro medidor) y sin plan", async () => {
      const e = await nueva(["mantenimiento"]);
      const ag = await entrar(e);
      await plan(ag, "Pesado");
      const vencido = await equipo(ag, { tipo: "Pesado", lectura: 1600 });
      const alDia = await equipo(ag, { tipo: "Pesado", lectura: 1050 });
      const sinServicio = await equipo(ag, { tipo: "Pesado", lectura: 500 });
      const otroMedidor = await equipo(ag, { tipo: "Pesado", medidor: "odometro", lectura: 900 });
      const sinPlan = await equipo(ag, { tipo: "Liviano" });
      await servicio(ag, vencido, 1000);
      await servicio(ag, alDia, 1000);

      await foto(e, ayer, false);
      const estado = async (id: number) => (await deUnidad(e, ayer, id))?.estado_preventivo;
      expect(await estado(vencido)).toBe("vencido");
      expect(await estado(alDia)).toBe("al_dia");
      expect(await estado(sinServicio)).toBe("sin_datos");
      expect(await estado(otroMedidor)).toBe("sin_datos");
      expect(await estado(sinPlan)).toBeNull();
    });
  });

  describe("3 · horas perdidas", () => {
    it("dos órdenes que se cruzan no pasan de 24 h; una abierta de días atrás da 24; la de hoy y la preventiva dan 0", async () => {
      const e = await nueva();
      const ag = await entrar(e);
      const cruzadas = await equipo(ag);
      const abierta = await equipo(ag);
      const deHoy = await equipo(ag);
      const preventiva = await equipo(ag);
      await orden(e, ag, cruzadas, `${ayer} 00:00`, `${hoy} 00:00`);
      await orden(e, ag, cruzadas, `${ayer} 06:00`, `${ayer} 22:00`);
      await orden(e, ag, abierta, `${anteayer} 09:00`, null);
      await orden(e, ag, deHoy, `${hoy} 00:01`, null);
      await orden(e, ag, preventiva, `${ayer} 08:00`, `${ayer} 12:00`, { tipo: "preventivo" });

      await foto(e, ayer, true);
      const horas = async (id: number) => Number((await deUnidad(e, ayer, id))?.horas_perdidas);
      expect(await horas(cruzadas)).toBe(24);
      expect(await horas(abierta)).toBe(24);
      expect(await horas(deHoy)).toBe(0);
      expect(await horas(preventiva)).toBe(0);
    });

    it("una orden sin unidad no rompe la foto, y un cierre anterior al inicio no da horas negativas", async () => {
      const e = await nueva();
      const ag = await entrar(e);
      const id = await equipo(ag);
      await orden(e, ag, null, `${ayer} 08:00`, `${ayer} 12:00`);
      await orden(e, ag, id, `${ayer} 14:00`, `${ayer} 10:00`); // datos mal puestos: cierra antes de empezar
      await expect(foto(e, ayer, true)).resolves.toEqual({ guardadas: 1 });
      expect(Number((await deUnidad(e, ayer, id))?.horas_perdidas)).toBe(0);
    });

    it("los límites de la medianoche: lo que termina justo al empezar el día no cuenta, lo que empieza justo al terminar tampoco", async () => {
      const e = await nueva();
      const ag = await entrar(e);
      const antes = await equipo(ag);
      const despues = await equipo(ag);
      await orden(e, ag, antes, `${anteayer} 20:00`, `${ayer} 00:00`);
      await orden(e, ag, despues, `${hoy} 00:00`, `${hoy} 03:00`);
      await foto(e, ayer, true);
      expect(Number((await deUnidad(e, ayer, antes))?.horas_perdidas)).toBe(0);
      expect(Number((await deUnidad(e, ayer, despues))?.horas_perdidas)).toBe(0);
    });
  });

  describe("4 · datos raros", () => {
    it("una empresa sin unidades no guarda nada y no falla", async () => {
      const e = await nueva(["mantenimiento"]);
      await expect(foto(e, ayer, false)).resolves.toEqual({ guardadas: 0 });
      expect(await filas(e, ayer)).toHaveLength(0);
    });

    it("un tipo con comillas, tildes y símbolos se guarda tal cual", async () => {
      const e = await nueva(["mantenimiento"]);
      const ag = await entrar(e);
      const tipo = `Cargador 'frontal' "Ñandú" ✓ <b>&amp;`.slice(0, 60);
      const id = await equipo(ag, { tipo });
      await foto(e, ayer, false);
      expect((await deUnidad(e, ayer, id))?.tipo).toBe(tipo);
    });

    it("una fecha que no existe se rechaza y no escribe nada", async () => {
      const e = await nueva(["mantenimiento"]);
      const ag = await entrar(e);
      await equipo(ag);
      for (const mala of ["2026-02-30", "no-es-fecha", ""]) {
        await expect(foto(e, mala, false), mala).rejects.toBeTruthy();
      }
      expect(await sql(e, "SELECT 1 FROM mantenimiento_historial_diario")).toHaveProperty(
        "rowCount",
        0
      );
    });
  });

  describe("5 · a la vez y en grande", () => {
    it("cuatro guardados del mismo día al mismo tiempo dejan una sola foto por unidad", async () => {
      const e = await nueva(["mantenimiento"]);
      const ag = await entrar(e);
      for (let i = 0; i < 6; i++) await equipo(ag);
      const r = await Promise.all([1, 2, 3, 4].map(() => foto(e, ayer, false)));
      expect(r.reduce((s, x) => s + x.guardadas, 0)).toBe(6);
      expect(await filas(e, ayer)).toHaveLength(6);
    });

    it("1900 unidades (casi el tope de 2000 por empresa) entran completas y rápido", async () => {
      const e = await nueva(["mantenimiento"]);
      const ag = await entrar(e);
      for (let lote = 0; lote < 2; lote++) {
        const n = lote < 1 ? 1000 : 900;
        const bulk = await ag
          .post(`${R}/equipos/bulk`)
          .send(
            Array.from({ length: n }, (_, i) => ({ placa_codigo: `G${lote}-${i}`, tipo: "Masivo" }))
          );
        expect(bulk.status, JSON.stringify(bulk.body).slice(0, 300)).toBeLessThan(300);
      }
      const t0 = Date.now();
      const r = await foto(e, ayer, false);
      const ms = Date.now() - t0;
      expect(r.guardadas).toBe(1900);
      expect(await filas(e, ayer)).toHaveLength(1900);
      expect(ms, `la foto de 1900 unidades tardó ${ms} ms`).toBeLessThan(8000);
    }, 120_000);
  });

  describe("6 · la tabla", () => {
    const insertar = (e: Empresa, campos: Record<string, unknown>) => {
      const fila = {
        tenant_id: e.tenant.id,
        fecha: ayer,
        equipo_id: 1,
        tipo: "X",
        propiedad: "propia",
        estado_unidad: "operativa",
        ...campos,
      };
      const cols = Object.keys(fila);
      return sql(
        e,
        `INSERT INTO mantenimiento_historial_diario (${cols.join(", ")})
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
        Object.values(fila)
      );
    };

    it("no acepta horas fuera de 0 a 24, estados inventados ni una unidad repetida el mismo día", async () => {
      const e = await nueva(["mantenimiento"]);
      for (const mala of [
        { horas_perdidas: 24.01 },
        { horas_perdidas: -1 },
        { estado_unidad: "roto" },
        { estado_preventivo: "casi" },
        { propiedad: "prestada" },
        { tipo: null },
      ]) {
        await expect(insertar(e, mala), JSON.stringify(mala)).rejects.toThrow();
      }
      await expect(insertar(e, { horas_perdidas: 24, equipo_id: 5 })).resolves.toBeTruthy();
      await expect(insertar(e, { horas_perdidas: 0, equipo_id: 6 })).resolves.toBeTruthy();
      await expect(insertar(e, { equipo_id: 5 })).rejects.toThrow(/duplicate|unique|única/i);
    });

    it("otra empresa no puede ver, cambiar ni borrar las fotos de esta", async () => {
      const id = await equipo(admin);
      await foto(a, ayer, true);
      expect(await filas(a, ayer)).not.toHaveLength(0);
      const otra = (tabla: string) => sql(b, tabla, [a.tenant.id]);
      expect(
        (await otra("SELECT 1 FROM mantenimiento_historial_diario WHERE tenant_id = $1")).rowCount
      ).toBe(0);
      expect(
        (await otra("UPDATE mantenimiento_historial_diario SET tipo = 'Hack' WHERE tenant_id = $1"))
          .rowCount
      ).toBe(0);
      expect(
        (await otra("DELETE FROM mantenimiento_historial_diario WHERE tenant_id = $1")).rowCount
      ).toBe(0);
      expect((await deUnidad(a, ayer, id))?.tipo).not.toBe("Hack");
      // La empresa B tampoco guardó nada por haber leído.
      expect(await filas(b, ayer)).toHaveLength(0);
      void adminB;
    });
  });
});
