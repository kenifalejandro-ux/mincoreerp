/** tests/mantenimiento-traspasos-regreso.test.ts
 *
 * «Unidades y líderes» (#740, PR 2): un traspaso «hasta el…» devuelve la unidad al líder anterior al día siguiente.
 *  · La fecha no puede ser pasada ni inválida; sin fecha el traspaso es definitivo.
 *  · Mientras no llegue el día, la unidad sigue con el líder temporal y la tabla dice cuándo vuelve.
 *  · Al vencer, vuelve sola (una sola vez) y el historial lo anota como «Regreso programado».
 *  · Una unidad que no tenía líder no tiene a quién volver.
 *  · Mover la unidad a mano (o por otro lado) cancela el regreso: manda lo último que se hizo.
 *  · Si el líder anterior ya no está disponible, no se mueve nada y queda marcado.
 *  · Quitar el regreso a mano; solo el administrador; otra empresa no toca nada.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { correrRegresoDeUnidades } from "../src/server/services/mantenimientoTraspasos.worker";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const MANT = "/api/erp/mantenimiento/lideres";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Traspaso = {
  id: number;
  equipo_id: number;
  motivo: string;
  cambiado_por_nombre: string | null;
  hasta: string | null;
  regreso_estado: string | null;
};

describe("Unidades y líderes: regreso por fecha", () => {
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;
  let operador: Agente;
  let l1: string;
  let l2: string;
  let l3: string;
  let n = 0;

  const habilitar = async (e: Empresa) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["mantenimiento", "checklists", "ordenes_trabajo"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const entrarAdmin = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  const persona = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const sesion = request.agent(app);
    const login = await sesion
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { id: alta.body.id as string, sesion };
  };
  const unidad = async () => {
    n += 1;
    return (
      await withTenant(a.tenant.id, (cl) =>
        cl.query<{ id: number }>(
          `INSERT INTO equipos (tenant_id, placa_codigo, tipo) VALUES ($1,$2,'Volquete') RETURNING id::int AS id`,
          [a.tenant.id, `RGR-${n}`]
        )
      )
    ).rows[0].id;
  };
  const sql = (texto: string, params: unknown[] = []) =>
    withTenant(a.tenant.id, (cl) => cl.query(texto, params));
  const dias = async (delta: number) =>
    (
      await sql(
        `SELECT to_char((now() AT TIME ZONE 'America/Lima')::date + $1::int, 'YYYY-MM-DD') AS d`,
        [delta]
      )
    ).rows[0].d as string;
  const fila = async (equipoId: number) =>
    (await admin.get(`${MANT}/unidades`)).body.unidades.find(
      (x: { id: number }) => x.id === equipoId
    ) as {
      lider_id: string | null;
      regreso: {
        traspaso_id: number;
        hasta: string;
        estado: string;
        a_nombre: string | null;
      } | null;
    };
  const historial = async (equipoId: number) =>
    (await admin.get(`${MANT}/traspasos?equipo_id=${equipoId}&limite=50`)).body as Traspaso[];
  const pasar = (
    unidades: number[],
    a_leader_id: string | null,
    hasta: string | null,
    motivo = "Descanso"
  ) => admin.post(`${MANT}/traspasos`).send({ unidades, a_leader_id, motivo, hasta });
  /** Hace que el traspaso temporal de la unidad ya haya vencido (ayer fue su último día). */
  const vencer = async (equipoId: number) =>
    sql(
      `UPDATE mantenimiento_traspasos_unidad
          SET hasta = (now() AT TIME ZONE 'America/Lima')::date - 1
        WHERE equipo_id = $1 AND regreso_estado = 'pendiente'`,
      [equipoId]
    );
  const correr = () => correrRegresoDeUnidades({ soloEmpresas: [a.tenant.id] });

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    await habilitar(a);
    await habilitar(b);
    admin = await entrarAdmin(a);
    adminB = await entrarAdmin(b);
    l1 = (await persona("leader_mina", "Líder Uno")).id;
    l2 = (await persona("leader_mina2", "Líder Dos")).id;
    l3 = (await persona("leader_mina", "Líder Tres")).id;
    operador = (await persona("operador", "Operador")).sesion;
  }, 120_000);

  afterAll(async () => {
    await borrarTenantDePrueba(a.tenant.id);
    await borrarTenantDePrueba(b.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("rechaza una fecha pasada o inválida; sin fecha el traspaso es definitivo", async () => {
    const u = await unidad();
    expect((await pasar([u], l1, null)).status).toBe(200);
    expect((await pasar([u], l2, await dias(-1))).status).toBe(400);
    expect((await pasar([u], l2, "30-12-2030")).status).toBe(400);
    expect((await pasar([u], l2, "2030-02-31")).status).toBe(400);
    expect((await fila(u)).lider_id).toBe(l1);
    expect((await pasar([u], l2, null)).status).toBe(200);
    expect((await fila(u)).regreso).toBeNull();
    // La fecha de hoy sí vale: se queda hasta hoy y vuelve mañana.
    expect((await pasar([u], l1, await dias(0))).status).toBe(200);
  });

  it("temporal: se queda con el líder temporal hasta que vence y entonces vuelve sola, una sola vez", async () => {
    const u = await unidad();
    await pasar([u], l1, null);
    const hasta = await dias(3);
    const r = await pasar([u], l2, hasta, "Vacaciones");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.sinRegreso).toEqual([]);

    let f = await fila(u);
    expect(f.lider_id).toBe(l2);
    expect(f.regreso).toMatchObject({ hasta, estado: "pendiente", a_nombre: "Líder Uno" });
    // Todavía no vence: el proceso no la toca.
    expect((await correr()).devueltas).toBe(0);
    expect((await fila(u)).lider_id).toBe(l2);

    await vencer(u);
    expect(await correr()).toMatchObject({ devueltas: 1, canceladas: 0, noDevueltas: 0 });
    f = await fila(u);
    expect(f.lider_id).toBe(l1);
    expect(f.regreso).toBeNull();

    const h = await historial(u);
    expect(h[0]).toMatchObject({
      motivo: "Regreso programado",
      cambiado_por_nombre: null,
      hasta: null,
    });
    expect(h.find((x) => x.motivo === "Vacaciones")).toMatchObject({ regreso_estado: "devuelto" });
    // Repetir el proceso no vuelve a mover nada ni deja más registros.
    expect(await correr()).toMatchObject({ devueltas: 0, canceladas: 0, noDevueltas: 0 });
    expect((await historial(u)).length).toBe(h.length);
  });

  it("una unidad que no tenía líder no tiene a quién volver", async () => {
    const u = await unidad();
    const r = await pasar([u], l2, await dias(2));
    expect(r.status).toBe(200);
    expect(r.body.movidas).toEqual([u]);
    expect(r.body.sinRegreso).toEqual([u]);
    expect((await fila(u)).regreso).toBeNull();
    expect((await historial(u))[0].regreso_estado).toBeNull();
  });

  it("pasar todo el equipo también puede ser temporal", async () => {
    const x = await unidad();
    const y = await unidad();
    await pasar([x, y], l3, null);
    const r = await admin
      .post(`${MANT}/traspasos/equipo`)
      .send({ de_leader_id: l3, a_leader_id: l2, motivo: "Descanso", hasta: await dias(5) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await fila(x)).regreso?.estado).toBe("pendiente");
    await vencer(x);
    await vencer(y);
    expect((await correr()).devueltas).toBe(2);
    expect((await fila(x)).lider_id).toBe(l3);
    expect((await fila(y)).lider_id).toBe(l3);
  });

  it("mover la unidad a mano cancela el regreso", async () => {
    const u = await unidad();
    await pasar([u], l1, null);
    await pasar([u], l2, await dias(4));
    // El administrador la pasa a otro líder antes de la fecha.
    expect((await pasar([u], l3, null, "Rotación de personal")).status).toBe(200);
    expect((await fila(u)).regreso).toBeNull();
    const h = await historial(u);
    expect(h.find((x) => x.motivo === "Descanso")).toMatchObject({ regreso_estado: "cancelado" });
    // Aunque pase la fecha, no se devuelve nada.
    await sql(
      `UPDATE mantenimiento_traspasos_unidad
          SET hasta = (now() AT TIME ZONE 'America/Lima')::date - 1
        WHERE equipo_id = $1 AND regreso_estado = 'cancelado'`,
      [u]
    );
    expect((await correr()).devueltas).toBe(0);
    expect((await fila(u)).lider_id).toBe(l3);
  });

  it("si la unidad se movió por otro lado, al vencer el regreso se cancela", async () => {
    const u = await unidad();
    await pasar([u], l1, null);
    await pasar([u], l2, await dias(4));
    // Cambio de reglas hecho fuera de este panel.
    await sql(`DELETE FROM mantenimiento_leader_alcance WHERE tipo = 'unidad' AND equipo_id = $1`, [
      u,
    ]);
    await sql(
      `INSERT INTO mantenimiento_leader_alcance (tenant_id, leader_id, tipo, equipo_id)
       VALUES ($1, $2, 'unidad', $3)`,
      [a.tenant.id, l3, u]
    );
    await vencer(u);
    expect(await correr()).toMatchObject({ devueltas: 0, canceladas: 1 });
    expect((await fila(u)).lider_id).toBe(l3);
  });

  it("si el líder anterior ya no está disponible, no se mueve y queda marcado", async () => {
    const lider = await persona("leader_mina", "Líder Saliente");
    const u = await unidad();
    await pasar([u], lider.id, null);
    await pasar([u], l2, await dias(2));
    await sql(`UPDATE usuarios SET activo = false WHERE id = $1`, [lider.id]);
    await vencer(u);

    expect(await correr()).toMatchObject({ devueltas: 0, canceladas: 0, noDevueltas: 1 });
    const f = await fila(u);
    expect(f.lider_id).toBe(l2);
    expect(f.regreso).toMatchObject({ estado: "no_devuelto", a_nombre: "Líder Saliente" });
    expect((await historial(u)).find((x) => x.motivo === "Descanso")).toMatchObject({
      regreso_estado: "no_devuelto",
    });
    // No se reintenta cada vez.
    expect(await correr()).toMatchObject({ noDevueltas: 0 });

    // Cuando el administrador la vuelve a asignar, la marca desaparece.
    expect((await pasar([u], l3, null)).status).toBe(200);
    expect((await fila(u)).regreso).toBeNull();
  });

  it("el administrador puede quitar el regreso; los demás no, y otra empresa tampoco", async () => {
    const u = await unidad();
    await pasar([u], l1, null);
    await pasar([u], l2, await dias(6));
    const id = (await fila(u)).regreso!.traspaso_id;

    expect((await operador.post(`${MANT}/traspasos/${id}/cancelar-regreso`)).status).toBe(403);
    expect((await adminB.post(`${MANT}/traspasos/${id}/cancelar-regreso`)).status).toBe(404);
    expect((await admin.post(`${MANT}/traspasos/${id}/cancelar-regreso`)).status).toBe(200);
    expect((await fila(u)).lider_id).toBe(l2);
    expect((await fila(u)).regreso).toBeNull();
    // Ya no está pendiente.
    expect((await admin.post(`${MANT}/traspasos/${id}/cancelar-regreso`)).status).toBe(404);
    await vencer(u);
    expect((await correr()).devueltas).toBe(0);
  });

  it("otra empresa no ve ni toca los regresos de esta", async () => {
    const u = await unidad();
    await pasar([u], l1, null);
    await pasar([u], l2, await dias(2));
    const ve = (await adminB.get(`${MANT}/unidades`)).body.unidades as { id: number }[];
    expect(ve.find((x) => x.id === u)).toBeUndefined();
    const r = await adminB
      .post(`${MANT}/traspasos`)
      .send({ unidades: [u], a_leader_id: null, motivo: "x", hasta: null });
    expect(r.status).toBe(404);
    expect((await fila(u)).regreso?.estado).toBe("pendiente");
  });
});
