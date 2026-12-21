/** tests/mantenimiento-lideres.test.ts
 *
 * Turnos del personal y alcance del líder (migración 0219, F2b-1a).
 *
 * Cada empresa reparte a sus conductores entre sus líderes de una forma distinta, así que el reparto es dato:
 * un líder tiene reglas (persona, turno, unidad o área) y lo que alcanza es la unión. Se prueba:
 * 1. Turnos: alta, nombre repetido (sin mirar mayúsculas), lista con cuántas personas tiene cada uno, quitar solo
 *    si nadie lo usa.
 * 2. Asignar turno: poner, cambiar y quitar; persona o turno que no existen.
 * 3. Reglas: solo un líder las tiene; reemplazan a las anteriores; todo o nada; el líder no se lidera a sí mismo.
 * 4. Alcance resuelto: por persona, por turno, por unidad, por área, la unión, y que sigue al dato (cambiar el
 *    turno de alguien cambia el alcance sin tocar las reglas).
 * 5. Los modos de las empresas reales: cada líder con su equipo, uno por turno, y cruzado.
 * 6. Aislamiento entre empresas y que solo el administrador lo configura.
 */
import { describe, it, expect, afterAll, beforeAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MODULOS } from "../src/modules/registry";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const M = "/api/erp/mantenimiento";

type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Agente = ReturnType<typeof request.agent>;

describe("Mantenimiento: turnos y alcance del líder", () => {
  const empresas: Empresa[] = [];
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;
  let lider1: string;
  let lider2: string;
  let c1: string;
  let c2: string;
  let c3: string;
  let operador: Agente;
  let equipoMina1: number;
  let equipoMina2: number;
  let equipoCantera: number;
  let equipoViejo: number;
  let areaMina: number;
  let areaCantera: number;

  const entrar = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  const soloMantenimiento = async (e: Empresa) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: m.id === "mantenimiento" ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const alta = async (ag: Agente, rol: string, nombre: string) => {
    const r = await ag
      .post("/api/erp/usuarios")
      .send({ nombre, dni: dniUnico(), password: PASSWORD, rol });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as string;
  };
  const crearTurno = async (ag: Agente, nombre: string) => {
    const r = await ag.post(`${M}/turnos`).send({ nombre });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const ponerTurno = (ag: Agente, persona: string, turnoId: number | null) =>
    ag.put(`${M}/personas/${persona}/turno`).send({ turno_id: turnoId });
  const guardar = (ag: Agente, lider: string, reglas: { tipo: string; id: string | number }[]) =>
    ag.put(`${M}/lideres/${lider}/alcance`).send({ reglas });
  const resuelto = async (ag: Agente, lider: string) => {
    const r = await ag.get(`${M}/lideres/${lider}/alcance/resuelto`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return {
      personas: [...(r.body.personas as string[])].sort(),
      equipos: r.body.equipos as number[],
    };
  };
  const ordenados = (...ids: string[]) => [...ids].sort();

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    empresas.push(a, b);
    await soloMantenimiento(a);
    await soloMantenimiento(b);
    admin = await entrar(a);
    adminB = await entrar(b);

    lider1 = await alta(admin, "leader_mina", "Líder Uno");
    lider2 = await alta(admin, "leader_mina2", "Líder Dos");
    c1 = await alta(admin, "conductor_mina", "Conductor Uno");
    c2 = await alta(admin, "conductor_mina", "Conductor Dos");
    c3 = await alta(admin, "conductor_mina", "Conductor Tres");
    const operadorId = await alta(admin, "operador", "Operador");
    expect(operadorId).toBeTruthy();

    await withTenant(a.tenant.id, async (cl) => {
      const area = async (nombre: string) =>
        (
          await cl.query<{ id: number }>(
            `INSERT INTO mantenimiento_areas (tenant_id, nombre) VALUES ($1,$2) RETURNING id::int AS id`,
            [a.tenant.id, nombre]
          )
        ).rows[0].id;
      areaMina = await area("Mina");
      areaCantera = await area("Cantera");
      const equipo = async (placa: string, areaId: number | null, activo = true) => {
        const r = await cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo, activo) VALUES ($1,$2,'Volquete',$3)
           RETURNING id::int AS id`,
          [a.tenant.id, placa, activo]
        );
        if (areaId) {
          await cl.query(
            `INSERT INTO mantenimiento_equipo_datos (tenant_id, equipo_id, area_id) VALUES ($1,$2,$3)`,
            [a.tenant.id, r.rows[0].id, areaId]
          );
        }
        return r.rows[0].id;
      };
      equipoMina1 = await equipo("MIN-001", areaMina);
      equipoMina2 = await equipo("MIN-002", areaMina);
      equipoCantera = await equipo("CAN-001", areaCantera);
      equipoViejo = await equipo("MIN-OLD", areaMina, false);
    });

    // Un operador de la misma empresa: tiene el módulo pero no es administrador.
    const op = request.agent(app);
    const dni = dniUnico();
    const altaOp = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "Operador 2", dni, password: PASSWORD, rol: "operador" });
    expect(altaOp.status).toBe(201);
    const login = await op
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    operador = op;
  }, 60_000);

  afterAll(async () => {
    for (const e of empresas) await borrarTenantDePrueba(e.tenant.id);
    await closeDatabase();
  }, 60_000);

  describe("turnos", () => {
    it("se crea, no se repite (sin mirar mayúsculas) y la lista cuenta las personas", async () => {
      const idA = await crearTurno(admin, "Turno A");
      const repetido = await admin.post(`${M}/turnos`).send({ nombre: "  turno a " });
      expect(repetido.status).toBe(409);
      expect((await ponerTurno(admin, c1, idA)).status).toBe(200);
      const lista = await admin.get(`${M}/turnos`);
      expect(lista.status).toBe(200);
      const turno = (lista.body as { id: number; nombre: string; personas: number }[]).find(
        (t) => t.id === idA
      );
      expect(turno).toMatchObject({ nombre: "Turno A", personas: 1 });
    });

    it("un turno con personas no se quita; vacío, sí; y uno que no existe da 404", async () => {
      const id = await crearTurno(admin, "Turno temporal");
      await ponerTurno(admin, c2, id);
      expect((await admin.delete(`${M}/turnos/${id}`)).status).toBe(409);
      await ponerTurno(admin, c2, null);
      expect((await admin.delete(`${M}/turnos/${id}`)).status).toBe(200);
      expect((await admin.delete(`${M}/turnos/${id}`)).status).toBe(404);
    });

    it("un turno que está en el alcance de un líder no se quita", async () => {
      const id = await crearTurno(admin, "Turno con regla");
      expect((await guardar(admin, lider2, [{ tipo: "turno", id }])).status).toBe(200);
      const quitar = await admin.delete(`${M}/turnos/${id}`);
      expect(quitar.status).toBe(409);
      expect(quitar.body.message).toMatch(/alcance de un líder/);
      await guardar(admin, lider2, []);
      expect((await admin.delete(`${M}/turnos/${id}`)).status).toBe(200);
    });
  });

  describe("asignar turno", () => {
    it("se pone, se cambia y se quita; guardar lo mismo no rompe nada", async () => {
      const t1 = await crearTurno(admin, "Mañana");
      const t2 = await crearTurno(admin, "Tarde");
      expect((await ponerTurno(admin, c3, t1)).body).toEqual({ usuario_id: c3, turno_id: t1 });
      expect((await ponerTurno(admin, c3, t1)).status).toBe(200);
      expect((await ponerTurno(admin, c3, t2)).body.turno_id).toBe(t2);
      expect((await ponerTurno(admin, c3, null)).body.turno_id).toBeNull();
      await ponerTurno(admin, c3, null);
    });

    it("la lista de personal trae el turno de cada persona, sin administradores ni bajas", async () => {
      const t = await crearTurno(admin, "Para la lista");
      await ponerTurno(admin, c1, t);
      const r = await admin.get(`${M}/personas`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const personal = r.body as {
        id: string;
        nombre: string;
        rol: string;
        turno_id: number | null;
      }[];
      expect(personal.find((p) => p.id === c1)).toMatchObject({
        nombre: "Conductor Uno",
        rol: "conductor_mina",
        turno_id: t,
      });
      expect(personal.find((p) => p.id === c2)?.turno_id).toBeNull();
      expect(personal.some((p) => p.rol === "admin")).toBe(false);
      expect((await adminB.get(`${M}/personas`)).body).toEqual([]);
      expect((await operador.get(`${M}/personas`)).status).toBe(403);
      await ponerTurno(admin, c1, null);
    });

    it("una persona o un turno que no existen dan 404; el id de turno debe ser un número", async () => {
      const t = await crearTurno(admin, "Noche");
      expect((await ponerTurno(admin, "00000000-0000-4000-8000-000000000000", t)).status).toBe(404);
      expect((await ponerTurno(admin, c1, 999_999_999)).status).toBe(404);
      const malo = await admin.put(`${M}/personas/${c1}/turno`).send({ turno_id: "A" });
      expect(malo.status).toBe(400);
      const noUuid = await admin.put(`${M}/personas/abc/turno`).send({ turno_id: t });
      expect(noUuid.status).toBe(400);
    });
  });

  describe("reglas de alcance", () => {
    it("solo un líder tiene alcance", async () => {
      const r = await guardar(admin, c1, []);
      expect(r.status).toBe(409);
      expect((await admin.get(`${M}/lideres/${c1}/alcance`)).status).toBe(409);
      expect((await admin.get(`${M}/lideres/${c1}/alcance/resuelto`)).status).toBe(409);
    });

    it("guardar reemplaza lo anterior, cuenta una vez las repetidas y devuelve las etiquetas", async () => {
      const primera = await guardar(admin, lider1, [
        { tipo: "persona", id: c1 },
        { tipo: "persona", id: c1 },
        { tipo: "area", id: areaMina },
      ]);
      expect(primera.status, JSON.stringify(primera.body)).toBe(200);
      expect(primera.body.reglas).toHaveLength(2);
      const segunda = await guardar(admin, lider1, [{ tipo: "unidad", id: equipoCantera }]);
      expect(segunda.body.reglas).toEqual([
        { tipo: "unidad", id: equipoCantera, etiqueta: "CAN-001" },
      ]);
      const leer = await admin.get(`${M}/lideres/${lider1}/alcance`);
      expect(leer.body.reglas).toHaveLength(1);
      expect((await guardar(admin, lider1, [])).body.reglas).toEqual([]);
    });

    it("es todo o nada: si un destino no existe no se guarda ninguna regla", async () => {
      await guardar(admin, lider1, [{ tipo: "persona", id: c1 }]);
      const r = await guardar(admin, lider1, [
        { tipo: "persona", id: c2 },
        { tipo: "area", id: 999_999_999 },
      ]);
      expect(r.status).toBe(404);
      const leer = await admin.get(`${M}/lideres/${lider1}/alcance`);
      expect(leer.body.reglas).toEqual([{ tipo: "persona", id: c1, etiqueta: "Conductor Uno" }]);
      await guardar(admin, lider1, []);
    });

    it("un líder no se lidera a sí mismo, y el tipo de id debe corresponder a la regla", async () => {
      expect((await guardar(admin, lider1, [{ tipo: "persona", id: lider1 }])).status).toBe(400);
      expect((await guardar(admin, lider1, [{ tipo: "persona", id: 5 }])).status).toBe(400);
      expect((await guardar(admin, lider1, [{ tipo: "turno", id: "no-es-numero" }])).status).toBe(
        400
      );
      expect((await guardar(admin, lider1, [{ tipo: "otra", id: 1 }])).status).toBe(400);
    });

    it("la lista de líderes trae cuántas reglas tiene cada uno, solo de su empresa y solo para el admin", async () => {
      await guardar(admin, lider1, [
        { tipo: "persona", id: c1 },
        { tipo: "area", id: areaMina },
      ]);
      await guardar(admin, lider2, []);
      const r = await admin.get(`${M}/lideres`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const lista = r.body as { id: string; nombre: string; reglas: number }[];
      expect(lista.find((l) => l.id === lider1)).toMatchObject({ nombre: "Líder Uno", reglas: 2 });
      expect(lista.find((l) => l.id === lider2)?.reglas).toBe(0);
      expect(lista.some((l) => l.id === c1)).toBe(false);
      expect((await adminB.get(`${M}/lideres`)).body).toEqual([]);
      expect((await operador.get(`${M}/lideres`)).status).toBe(403);
      await guardar(admin, lider1, []);
    });

    it("una unidad quitada (inactiva) no se puede poner como regla", async () => {
      const r = await guardar(admin, lider1, [{ tipo: "unidad", id: equipoViejo }]);
      expect(r.status).toBe(404);
    });
  });

  describe("alcance resuelto", () => {
    it("sin reglas no alcanza a nadie", async () => {
      await guardar(admin, lider1, []);
      expect(await resuelto(admin, lider1)).toEqual({ personas: [], equipos: [] });
    });

    it("por persona y por unidad", async () => {
      await guardar(admin, lider1, [
        { tipo: "persona", id: c1 },
        { tipo: "persona", id: c3 },
        { tipo: "unidad", id: equipoCantera },
      ]);
      expect(await resuelto(admin, lider1)).toEqual({
        personas: ordenados(c1, c3),
        equipos: [equipoCantera],
      });
    });

    it("por área: trae las unidades activas del área y no las de otra ni las quitadas", async () => {
      await guardar(admin, lider1, [{ tipo: "area", id: areaMina }]);
      const r = await resuelto(admin, lider1);
      expect(r.equipos).toEqual([equipoMina1, equipoMina2].sort((x, y) => x - y));
      expect(r.equipos).not.toContain(equipoCantera);
      expect(r.equipos).not.toContain(equipoViejo);
    });

    it("por turno: sigue al dato, sin tocar las reglas", async () => {
      const turno = await crearTurno(admin, "Turno del líder 1");
      await guardar(admin, lider1, [{ tipo: "turno", id: turno }]);
      expect((await resuelto(admin, lider1)).personas).toEqual([]);
      await ponerTurno(admin, c1, turno);
      await ponerTurno(admin, c2, turno);
      expect((await resuelto(admin, lider1)).personas).toEqual(ordenados(c1, c2));
      await ponerTurno(admin, c2, null);
      expect((await resuelto(admin, lider1)).personas).toEqual([c1]);
      await ponerTurno(admin, c1, null);
    });

    it("es la unión de las reglas y el líder nunca se alcanza a sí mismo", async () => {
      const turno = await crearTurno(admin, "Turno unión");
      await ponerTurno(admin, lider1, turno);
      await ponerTurno(admin, c3, turno);
      await guardar(admin, lider1, [
        { tipo: "turno", id: turno },
        { tipo: "persona", id: c1 },
        { tipo: "persona", id: c3 },
      ]);
      // c3 entra por dos reglas y cuenta una vez; lider1 tiene el turno pero no se alcanza.
      expect((await resuelto(admin, lider1)).personas).toEqual(ordenados(c1, c3));
      await ponerTurno(admin, lider1, null);
      await ponerTurno(admin, c3, null);
    });

    it("una persona dada de baja deja de estar en el alcance", async () => {
      const baja = await alta(admin, "conductor_mina", "Conductor de baja");
      await guardar(admin, lider1, [{ tipo: "persona", id: baja }]);
      expect((await resuelto(admin, lider1)).personas).toEqual([baja]);
      const r = await admin
        .patch(`/api/erp/usuarios/${baja}/estado`)
        .send({ estado: "inactivo", motivo: "Prueba automatizada" });
      expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
      expect((await resuelto(admin, lider1)).personas).toEqual([]);
    });
  });

  describe("los modos de trabajo de distintas empresas", () => {
    it("cada líder con su equipo de conductores", async () => {
      await guardar(admin, lider1, [{ tipo: "persona", id: c1 }]);
      await guardar(admin, lider2, [
        { tipo: "persona", id: c2 },
        { tipo: "persona", id: c3 },
      ]);
      expect((await resuelto(admin, lider1)).personas).toEqual([c1]);
      expect((await resuelto(admin, lider2)).personas).toEqual(ordenados(c2, c3));
    });

    it("un líder por turno: los conductores del bloque, cada líder en su turno", async () => {
      const turnoA = await crearTurno(admin, "Primer turno");
      const turnoB = await crearTurno(admin, "Segundo turno");
      await ponerTurno(admin, c1, turnoA);
      await ponerTurno(admin, c2, turnoA);
      await ponerTurno(admin, c3, turnoB);
      await guardar(admin, lider1, [
        { tipo: "turno", id: turnoA },
        { tipo: "area", id: areaMina },
      ]);
      await guardar(admin, lider2, [
        { tipo: "turno", id: turnoB },
        { tipo: "area", id: areaMina },
      ]);
      expect(await resuelto(admin, lider1)).toEqual({
        personas: ordenados(c1, c2),
        equipos: [equipoMina1, equipoMina2].sort((x, y) => x - y),
      });
      expect((await resuelto(admin, lider2)).personas).toEqual([c3]);
      for (const c of [c1, c2, c3]) await ponerTurno(admin, c, null);
    });

    it("cruzado: cada líder con conductores de los dos grupos", async () => {
      await guardar(admin, lider1, [
        { tipo: "persona", id: c1 },
        { tipo: "persona", id: c3 },
      ]);
      await guardar(admin, lider2, [
        { tipo: "persona", id: c2 },
        { tipo: "persona", id: c3 },
      ]);
      expect((await resuelto(admin, lider1)).personas).toEqual(ordenados(c1, c3));
      expect((await resuelto(admin, lider2)).personas).toEqual(ordenados(c2, c3));
    });
  });

  describe("empresas y permisos", () => {
    it("otra empresa no ve nada de la primera ni puede tocarla", async () => {
      const turno = await crearTurno(admin, "Solo de A");
      expect(((await adminB.get(`${M}/turnos`)).body as unknown[]).length).toBe(0);
      expect((await adminB.delete(`${M}/turnos/${turno}`)).status).toBe(404);
      expect((await ponerTurno(adminB, c1, turno)).status).toBe(404);
      expect((await adminB.get(`${M}/lideres/${lider1}/alcance`)).status).toBe(404);
      expect((await guardar(adminB, lider1, [])).status).toBe(404);
    });

    it("una regla de otra empresa se rechaza", async () => {
      const turnoB = await crearTurno(adminB, "Turno de B");
      const r = await guardar(admin, lider1, [{ tipo: "turno", id: turnoB }]);
      expect(r.status).toBe(404);
    });

    it("quien no es administrador no configura nada, pero ve la lista de turnos", async () => {
      expect((await operador.post(`${M}/turnos`).send({ nombre: "X" })).status).toBe(403);
      expect((await ponerTurno(operador, c1, null)).status).toBe(403);
      expect((await guardar(operador, lider1, [])).status).toBe(403);
      expect((await operador.get(`${M}/lideres/${lider1}/alcance`)).status).toBe(403);
      expect((await operador.get(`${M}/turnos`)).status).toBe(200);
    });
  });
});
