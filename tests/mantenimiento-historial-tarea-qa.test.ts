/** tests/mantenimiento-historial-tarea-qa.test.ts
 *
 * QA del PR2 de M13 (la tarea nocturna): ataques sobre `correrHistorialDiario`. No corrige nada: lo que falle se
 * reporta. Cada test corre solo sobre SUS empresas (`soloEmpresas`).
 *
 * 1. El chequeo previo: con la foto ya guardada no se vuelve a sacar.
 * 2. Los bordes de la ventana (00:29, 00:30, 06:29 y 06:30 de Lima) y el calendario (bisiesto, medianoche exacta).
 * 3. Servidor caído: vuelve dentro del margen (guarda) o fuera de él (queda el hueco, sin inventar).
 * 4. Dos noches seguidas, empresa sin unidades, reintento tras una falla.
 * 5. Otra instancia con el lock de UNA empresa (las demás siguen), y cinco corridas a la vez sobre tres empresas.
 * 6. Fuentes por empresa: una unidad detenida por un checklist solo se ve detenida si la empresa tiene Checklists.
 * 7. El intervalo no mantiene vivo el proceso. */
import { readFileSync } from "node:fs";

import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, pool, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { LOCK_IDS } from "../src/server/shared/utils/advisoryLock";
import {
  correrHistorialDiario,
  diaAnterior,
  momentoEnLima,
} from "../src/server/services/mantenimientoHistorial.worker";

// Cuenta cuántas veces se sacó la foto de cada empresa y deja hacer caer a una.
const { caen, llamadas } = vi.hoisted(() => ({
  caen: new Set<string>(),
  llamadas: new Map<string, number>(),
}));
vi.mock("../src/modules/mantenimiento/mantenimiento.historial", async (original) => {
  const m = await original<typeof import("../src/modules/mantenimiento/mantenimiento.historial")>();
  return {
    ...m,
    guardarFotoDelDia: (...args: Parameters<typeof m.guardarFotoDelDia>) => {
      llamadas.set(args[1], (llamadas.get(args[1]) ?? 0) + 1);
      if (caen.has(args[1])) throw new Error("caída de prueba");
      return m.guardarFotoDelDia(...args);
    },
  };
});

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const R = "/api/erp/mantenimiento";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("QA · Tarea nocturna del historial de Mantenimiento (M13)", () => {
  const empresas: Empresa[] = [];
  let hoy: string;
  let ayer: string;
  /** La hora de Lima (UTC-5) de HOY a las hh:mm. */
  const limaHoy = (hh: number, mm: number) =>
    new Date(Date.parse(`${hoy}T00:00:00Z`) + (hh + 5) * 3_600_000 + mm * 60_000);
  const limaManana = (hh: number, mm: number) => new Date(limaHoy(hh, mm).getTime() + 86_400_000);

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
  const nueva = async (lista = ["mantenimiento"], conUnidad = true) => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    await modulos(e, lista);
    const ag: Agente = await entrar(e);
    if (conUnidad) await unidad(ag);
    return { e, ag };
  };
  const unidad = async (ag: Agente) => {
    const r = await ag
      .post(`${R}/equipos`)
      .send({ placa_codigo: `Q-${Math.random().toString(36).slice(2, 8)}`, tipo: "Volquete" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const filas = async (e: Empresa, fecha: string) =>
    (
      await withTenant(e.tenant.id, (c) =>
        c.query(
          `SELECT equipo_id, estado_unidad FROM mantenimiento_historial_diario WHERE fecha = $1::date`,
          [fecha]
        )
      )
    ).rows as { equipo_id: number; estado_unidad: string }[];
  const correr = (e: Empresa | Empresa[], ahora: Date) =>
    correrHistorialDiario({
      ahora,
      soloEmpresas: ([] as Empresa[]).concat(e).map((x) => x.tenant.id),
    });

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e);
    const d = await withTenant(e.tenant.id, (c) =>
      c.query(
        `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date, 'YYYY-MM-DD') AS hoy,
                to_char((now() AT TIME ZONE 'America/Lima')::date - 1, 'YYYY-MM-DD') AS ayer`
      )
    );
    ({ hoy, ayer } = d.rows[0]);
  }, 90_000);

  afterAll(async () => {
    caen.clear();
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  });

  describe("1 · el chequeo previo", () => {
    it("con la foto ya guardada, las siguientes revisiones no vuelven a sacarla", async () => {
      const { e } = await nueva();
      for (let i = 0; i < 4; i++) await correr(e, limaHoy(1, 0));
      expect(llamadas.get(e.tenant.id)).toBe(1);
      expect(await filas(e, ayer)).toHaveLength(1);
    });
  });

  describe("2 · bordes de la ventana y calendario", () => {
    it("00:29 no, 00:30 sí, 06:29 sí y 06:30 no (hora de Lima)", async () => {
      const desde = env.mantenimientoHistorialMinutoLima;
      expect(desde).toBe(30); // si cambia el valor por defecto, este test avisa
      const horas: [number, number, number][] = [
        [0, 29, 0],
        [0, 30, 1],
        [6, 29, 1],
        [6, 30, 0],
      ];
      for (const [hh, mm, esperadas] of horas) {
        const { e } = await nueva();
        expect(await correr(e, limaHoy(hh, mm)), `${hh}:${mm}`).toEqual({ empresas: esperadas });
        expect(await filas(e, ayer), `${hh}:${mm}`).toHaveLength(esperadas);
      }
    });

    it("la medianoche exacta es el minuto 0 (no 1440) y el día anterior respeta los años bisiestos", () => {
      expect(momentoEnLima(new Date("2026-12-10T05:00:00Z"))).toEqual({
        fecha: "2026-12-10",
        minutos: 0,
      });
      expect(momentoEnLima(new Date("2026-12-10T00:00:00Z"))).toEqual({
        fecha: "2026-12-09",
        minutos: 19 * 60,
      });
      expect(diaAnterior("2028-03-01")).toBe("2028-02-29");
      expect(diaAnterior("2100-03-01")).toBe("2100-02-28");
      expect(diaAnterior("2026-12-31")).toBe("2026-12-30");
    });
  });

  describe("3 · servidor caído", () => {
    it("si vuelve dentro del margen guarda ayer; si vuelve después queda el hueco y la noche siguiente guarda el suyo", async () => {
      const { e: dentro } = await nueva();
      expect(await correr(dentro, limaHoy(3, 0))).toEqual({ empresas: 1 });
      expect(await filas(dentro, ayer)).toHaveLength(1);

      const { e: tarde } = await nueva();
      expect(await correr(tarde, limaHoy(7, 0))).toEqual({ empresas: 0 });
      expect(await filas(tarde, ayer)).toHaveLength(0);
      // La noche siguiente guarda HOY (el día que acaba de terminar); ayer queda sin foto.
      expect(await correr(tarde, limaManana(1, 0))).toEqual({ empresas: 1 });
      expect(await filas(tarde, hoy)).toHaveLength(1);
      expect(await filas(tarde, ayer)).toHaveLength(0);
    });
  });

  describe("4 · casos de la empresa", () => {
    it("dos noches seguidas guardan cada una su día sin chocar", async () => {
      const { e } = await nueva();
      await correr(e, limaHoy(1, 0));
      await correr(e, limaManana(1, 0));
      expect(await filas(e, ayer)).toHaveLength(1);
      expect(await filas(e, hoy)).toHaveLength(1);
    });

    it("una empresa sin unidades no guarda nada ni falla, y si luego llega una unidad ese día sí se guarda", async () => {
      const { e, ag } = await nueva(["mantenimiento"], false);
      expect(await correr(e, limaHoy(1, 0))).toEqual({ empresas: 0 });
      expect(await filas(e, ayer)).toHaveLength(0);
      await unidad(ag);
      expect(await correr(e, limaHoy(1, 30))).toEqual({ empresas: 1 });
      expect(await filas(e, ayer)).toHaveLength(1);
    });

    it("si la foto falla, el día no queda marcado: el reintento la guarda", async () => {
      const { e } = await nueva();
      caen.add(e.tenant.id);
      try {
        expect(await correr(e, limaHoy(1, 0))).toEqual({ empresas: 0 });
        expect(await filas(e, ayer)).toHaveLength(0);
      } finally {
        caen.delete(e.tenant.id);
      }
      expect(await correr(e, limaHoy(1, 10))).toEqual({ empresas: 1 });
      expect(await filas(e, ayer)).toHaveLength(1);
    });
  });

  describe("5 · a la vez", () => {
    it("otra instancia con el lock de la empresa: no la guarda ni falla, las demás sí, y al soltarse guarda", async () => {
      const { e } = await nueva();
      const { e: libre } = await nueva();
      const otra = await pool.connect();
      try {
        await otra.query("SELECT pg_advisory_lock($1, hashtext($2))", [
          LOCK_IDS.mantenimientoHistorial,
          e.tenant.id,
        ]);
        // Con el lock de `e` tomado, `e` se salta pero `libre` se guarda en la misma pasada.
        expect(await correr([e, libre], limaHoy(1, 0))).toEqual({ empresas: 1 });
        expect(await filas(e, ayer)).toHaveLength(0);
        expect(await filas(libre, ayer)).toHaveLength(1);
      } finally {
        await otra.query("SELECT pg_advisory_unlock($1, hashtext($2))", [
          LOCK_IDS.mantenimientoHistorial,
          e.tenant.id,
        ]);
        otra.release();
      }
      expect(await correr(e, limaHoy(1, 5))).toEqual({ empresas: 1 });
    });

    it("cinco corridas a la vez sobre tres empresas dejan una foto por empresa", async () => {
      const tres = [(await nueva()).e, (await nueva()).e, (await nueva()).e];
      const r = await Promise.all([1, 2, 3, 4, 5].map(() => correr(tres, limaHoy(1, 0))));
      expect(r.reduce((s, x) => s + x.empresas, 0)).toBe(3);
      for (const e of tres) expect(await filas(e, ayer)).toHaveLength(1);
    });
  });

  describe("6 · fuentes por empresa", () => {
    /** Una unidad detenida por un checklist que dice «no sale» y no generó orden. */
    const detenidaPorChecklist = async (ag: Agente, equipoId: number) => {
      const plantilla = await ag
        .post("/api/erp/checklists/plantillas")
        .send({ nombre: "Pre-uso", items: [{ descripcion: "Frenos", critica: true }] });
      expect(plantilla.status, JSON.stringify(plantilla.body)).toBe(201);
      const c = await ag.post("/api/erp/checklists").send({
        plantilla_id: plantilla.body.id,
        equipo_id: equipoId,
        items: [{ descripcion: "Frenos", estado: "malo" }],
      });
      expect(c.status, JSON.stringify(c.body)).toBe(201);
    };

    it("una unidad detenida por un checklist sale detenida solo si la empresa tiene Checklists", async () => {
      const { e, ag } = await nueva(["mantenimiento", "checklists"], false);
      const id = await unidad(ag);
      await detenidaPorChecklist(ag, id);
      await correr(e, limaHoy(1, 0));
      expect((await filas(e, ayer))[0].estado_unidad).toBe("detenida");

      // La misma empresa, con el módulo apagado después: la foto de otro día ya no lo lee.
      await modulos(e, ["mantenimiento"]);
      await correr(e, limaManana(1, 0));
      expect((await filas(e, hoy))[0].estado_unidad).toBe("operativa");
    });
  });

  describe("7 · el proceso", () => {
    it("el intervalo no mantiene vivo el proceso (unref) y solo hay uno", () => {
      const codigo = readFileSync("src/server/services/mantenimientoHistorial.worker.ts", "utf8");
      expect(codigo.match(/setInterval\(/g)).toHaveLength(1);
      expect(codigo).toMatch(/\.unref\(\)/);
    });
  });
});
